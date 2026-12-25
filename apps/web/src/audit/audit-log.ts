/**
 * The log of the page „Protokoll“ (#184, P-20) without its interface: it loads backwards from the
 * newest event, page by page, and checks every page and its joint to the one after it. It loads
 * only as far as something needs: the head this account saw before, enough rows for the filter,
 * the whole log for a full check or an export. Everything lives as long as the page does.
 */
import type { AuditPlace } from "@kennwort/client/session/audit-api.ts";
import {
  type AuditEvent,
  type AuditExportFormat,
  type AuditHead,
  type AuditSeen,
  type AuditStretch,
  auditExportSubject,
  headOf,
  isWhole,
} from "@kennwort/core";
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { ExportFile } from "../export/export-download.ts";
import { auditFile } from "./audit-download.ts";
import { type AuditFilter, isFiltered, matching, noFilter } from "./audit-filter.ts";
import { compared, type Log, loadAnew, loadOlder, unloaded, withNewest } from "./audit-load.ts";
import { recheck, rememberHeads } from "./audit-remember.ts";
import { type AuditNames, fileRow } from "./audit-text.ts";

/** Rows shown at first, and more with each „Weitere anzeigen“ */
export const ROWS = 50;

export type AuditLogDeps = AuditNames & {
  /** The people and vaults anew, so a newcomer has a name and keys */
  open: () => Promise<unknown>;
  /** The company as this account's certificate names it, never the server's word */
  companyId: () => string | undefined;
  page: (place: AuditPlace) => Promise<AuditEvent[] | undefined>;
  /** Where the log stood when this account last checked it */
  seen: () => AuditSeen | undefined;
  /**
   * Keeps where this log stands, compared with `seen`. Gives the head the account holds instead if
   * this log does not continue it
   */
  remember: (stretch: AuditStretch, seen: AuditSeen | undefined) => Promise<AuditSeen | undefined>;
  /**
   * Keeps the head a log contradicts in the account, a fork as one for good; gives what the account
   * holds then, which may be a log a person accepted on another device
   */
  reportMismatch: (seen: AuditSeen, forked: boolean) => Promise<AuditSeen | undefined>;
  /** Saves the head instead of the one seen, if that is still what the account holds */
  accept: (seen: AuditSeen | undefined, head: AuditHead) => Promise<Accepted>;
  /** From now on: whether the account was locked meanwhile */
  watchLock: () => () => boolean;
  /** Signs the export into the log; true once the server took it */
  sign: (subject: string) => Promise<boolean>;
  save: (file: ExportFile) => void;
  now: () => number;
  /** 16 random bytes, the export's ID in the log */
  newId: () => string;
};

export type ExportError = "empty" | "refused" | "missing" | "unloaded";
export type ExportState =
  | { state: "none" }
  /** Waits for the rest of the log */
  | { state: "loading"; format: AuditExportFormat }
  | { state: "writing" }
  | { state: "done"; count: number; name: string }
  | { state: "failed"; error: ExportError };

/** How taking the server's log over the one seen went; `changed` names what another device saved */
export type Accepted =
  | { state: "accepted"; seen: AuditSeen }
  | { state: "changed"; seen: AuditSeen | undefined }
  | { state: "failed" };
export type AcceptState = "none" | "saving" | "failed" | "changed";

type Export = { format: AuditExportFormat; events: readonly AuditEvent[]; filter: AuditFilter };

/**
 * First the signed event, then the look whether the log holds it, then the file: no file leaves
 * that the log does not name
 */
const runExport = async (deps: AuditLogDeps, log: Log, wanted: Export, left: () => boolean) => {
  const { format, events, filter } = wanted;
  const locked = deps.watchLock();
  const failed = (error: ExportError) => ({ state: "failed" as const, error });
  if (events.length === 0) return { state: failed("empty"), checked: log };
  const subject = auditExportSubject({ format, rows: events.length, id: deps.newId() });
  if (!(await deps.sign(subject))) return { state: failed("refused"), checked: log };
  const newest = await withNewest(deps, log.stretch);
  // A lock takes everything off the screen; no file comes after it. Nor is anything compared or
  // saved: another company's account may be open by now
  const gone = { state: { state: "none" as const }, checked: log };
  if (locked() || left()) return gone;
  const checked = newest && (await recheck(deps, log, newest));
  if (!checked) return { state: failed("unloaded"), checked: log };
  const logged = checked.stretch.events
    .slice(log.stretch.events.length)
    .some((e) => e.action === "audit-export" && e.subject === subject);
  if (!logged) return { state: failed("missing"), checked };
  const companyId = deps.companyId();
  if (locked() || left() || companyId === undefined) return gone;
  // The rows are those of the view; a line that broke the chain since, or that nobody can check,
  // makes the file no whole log
  const { problem, unchecked } = checked.stretch;
  const stretch = problem || unchecked.length > 0 ? checked.stretch : log.stretch;
  const file = auditFile(format, {
    companyId,
    now: deps.now(),
    filter,
    stretch,
    mismatch: checked.mismatch,
    rows: events.map((event) => fileRow(deps, event, stretch)),
  });
  // The download overwrites the bytes, so nothing reads the file after it
  const { name } = file;
  deps.save(file);
  return { state: { state: "done" as const, count: events.length, name }, checked };
};

type ExportParts = {
  log: () => Log;
  change: (from: Log, next: Log) => void;
  matches: () => readonly AuditEvent[];
  filter: () => AuditFilter;
  exporting: () => ExportState;
  setExporting: (state: ExportState) => void;
};

/** Runs a wanted export as soon as the log is loaded to its first event */
const exportOnceLoaded = (deps: AuditLogDeps, parts: ExportParts) => {
  const { log, change, matches, filter, exporting, setExporting } = parts;
  const page = { left: false };
  onCleanup(() => {
    page.left = true;
  });
  const write = async (from: Log, wanted: Export) => {
    setExporting({ state: "writing" });
    const done = await runExport(deps, from, wanted, () => page.left).catch(() => ({
      state: { state: "failed" as const, error: "unloaded" as const },
      checked: from,
    }));
    if (page.left) return;
    const { stretch, seen } = done.checked;
    change(from, compared({ ...from, stretch, seen }));
    setExporting(done.state);
  };
  // An export waits until the log is loaded to its first event, or to where the server ends it
  createEffect(
    () => {
      const wanted = exporting();
      if (wanted.state !== "loading" || !log().ended) return undefined;
      return {
        from: log(),
        wanted: { format: wanted.format, events: matches(), filter: filter() },
      };
    },
    (ready) => {
      if (ready) void write(ready.from, ready.wanted);
    },
  );
};

/** „Neuen Stand annehmen“: what may be accepted, and saving it */
const createAccepting = (
  deps: AuditLogDeps,
  log: () => Log,
  setLog: (next: (now: Log) => Log) => void,
) => {
  const [accepting, setAccepting] = createSignal<AcceptState>("none");
  /** What a person may accept: a chain that holds down to the first event, only not the one seen */
  const acceptable = createMemo(() => {
    const { mismatch, stretch, seen } = log();
    const head = isWhole(stretch) ? headOf(stretch) : undefined;
    return mismatch && head ? { mismatch, head, seen } : undefined;
  });
  const accept = async () => {
    const wanted = acceptable();
    if (!wanted || accepting() === "saving") return;
    setAccepting("saving");
    const done = await deps
      .accept(wanted.seen, wanted.head)
      .catch(() => ({ state: "failed" as const }));
    if (done.state === "failed") return setAccepting("failed");
    if (done.state === "accepted") {
      setLog((now) => compared({ ...now, seen: done.seen, before: undefined }));
      return setAccepting("none");
    }
    // The other device may have seen newer events than the ones loaded here
    const anew = await loadAnew(deps, done.seen).catch(() => undefined);
    if (!anew) return setAccepting("failed");
    setLog(() => anew);
    setAccepting("changed");
  };

  return {
    acceptable,
    accepting,
    accept,
    /** The question is asked anew, or was cancelled: what went wrong before is over */
    askAccept: () => setAccepting("none"),
  };
};

export const createAuditLog = (deps: AuditLogDeps) => {
  const [log, setLog] = createSignal<Log>(unloaded);
  const [filter, setFilter] = createSignal<AuditFilter>(noFilter);
  const [shown, setShown] = createSignal(ROWS);
  const [everything, setEverything] = createSignal(false);
  const [exporting, setExporting] = createSignal<ExportState>({ state: "none" });
  /** What the filter lets through, oldest first */
  const matches = createMemo(() => log().stretch.events.filter(matching(filter())));

  const enough = () =>
    log().reached &&
    // Where something does not fit, the whole chain says what else does not
    !log().mismatch &&
    !everything() &&
    exporting().state !== "loading" &&
    matches().length >= shown();
  const loading = createMemo(() => {
    const { ended, failed } = log();
    return !failed && !ended && !enough();
  });

  /** The change counts only on the log it was made from: a slower double load changes nothing */
  const change = (from: Log, next: Log) => setLog((now) => (now === from ? next : now));
  const load = async (from: Log) => change(from, await loadOlder(deps, from));
  // Every page loaded is a new log; while something still needs more, that loads the next one
  createEffect(
    () => (loading() ? log() : undefined),
    (from) => {
      if (from) void load(from);
    },
  );

  rememberHeads(deps, log, setLog);
  const accepting = createAccepting(deps, log, setLog);
  exportOnceLoaded(deps, { log, change, matches, filter, exporting, setExporting });

  return {
    log,
    filter,
    loading,
    exporting,
    matches,
    filtered: () => isFiltered(filter()),
    /** The rows on the page, newest first */
    rows: createMemo(() => matches().slice(-shown()).toReversed()),
    choose: (chosen: Partial<AuditFilter>) => {
      setFilter((now) => ({ ...now, ...chosen }));
      setShown(ROWS);
    },
    more: () => setShown((now) => now + ROWS),
    checkAll: () => setEverything(true),
    retry: () => setLog((now) => ({ ...now, failed: false })),
    ...accepting,
    exportAs: (format: AuditExportFormat) => setExporting({ state: "loading", format }),
  };
};

export type AuditLog = ReturnType<typeof createAuditLog>;
