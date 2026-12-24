/**
 * Keeping where the log stands in the account (#184, P-20): only a log that continues what the
 * account holds by now replaces it. Another device may have seen more since this one was unlocked,
 * and only this comparison notices a server that shows the two of them different logs.
 */
import {
  type AuditSeen,
  type AuditStretch,
  compareSeen,
  headOf,
  sameAuditSeen,
} from "@kennwort/core";
import { createEffect, createMemo, onCleanup } from "solid-js";
import { besides, compared, type Log, loadAnew, unloaded, withNewest } from "./audit-load.ts";
import type { AuditLogDeps } from "./audit-log.ts";

/** Whether the log, compared with `seen`, also continues what the account holds */
const continues = (
  stretch: AuditStretch,
  seen: AuditSeen | undefined,
  held: AuditSeen | undefined,
) => {
  if (!held) return true;
  // Accepted on another device since: this log may still be the one from before
  if (held.accepted !== (seen?.accepted ?? 0)) return false;
  const { reached, problem } = compareSeen(stretch, held);
  return reached && !problem;
};

/** What the account holds after this log: its head if it continues the one held and is longer */
export const headToKeep = (
  stretch: AuditStretch,
  seen: AuditSeen | undefined,
  held: AuditSeen | undefined,
): { keep?: AuditSeen; other?: AuditSeen } => {
  if (held && !continues(stretch, seen, held)) return { other: held };
  const head = headOf(stretch);
  return head && head.length > (held?.length ?? 0)
    ? { keep: { ...head, accepted: held?.accepted ?? 0 } }
    : {};
};

type Kept = { stretch: AuditStretch; seen: AuditSeen | undefined };
const sameHash = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.every((byte, i) => byte === b[i]));
/** Older pages change neither the head nor what it was compared with: nothing to save again */
const sameKept = (a: Kept | undefined, b: Kept | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    sameHash(headOf(a.stretch)?.hash, headOf(b.stretch)?.hash) &&
    a.seen?.accepted === b.seen?.accepted &&
    sameHash(a.seen?.hash, b.seen?.hash));

/**
 * Keeps the head of every log that holds. Where the account holds another one, the log is loaded
 * anew against that: the other device may have seen events newer than the ones loaded here
 */
export const rememberHeads = (
  deps: AuditLogDeps,
  log: () => Log,
  setLog: (next: (now: Log) => Log) => void,
) => {
  const page: { left: boolean; told?: AuditSeen } = { left: false };
  onCleanup(() => {
    page.left = true;
  });
  const holds = createMemo(
    (): Kept | undefined => {
      const { reached, mismatch, stretch, seen } = log();
      return reached && !mismatch && headOf(stretch) ? { stretch, seen } : undefined;
    },
    { equals: sameKept },
  );
  const keep = async ({ stretch, seen }: Kept) => {
    const other = await deps.remember(stretch, seen).catch(() => undefined);
    if (!other || page.left) return;
    // The server may show another log by then: it must continue the one just checked, too
    const head = headOf(stretch);
    await anew(other, besides(head && { ...head, accepted: seen?.accepted ?? 0 }, other));
  };
  const anew = async (seen: AuditSeen, before?: AuditSeen) => {
    const loaded = await loadAnew(deps, seen, before).catch(() => ({
      ...unloaded,
      seen,
      before,
      failed: true,
    }));
    if (!page.left) setLog(() => loaded);
  };
  createEffect(holds, (kept) => {
    if (kept) void keep(kept);
  });

  /** The head this log contradicts, and whether as a fork */
  const against = createMemo(
    () => {
      const { mismatch, seen } = log();
      return mismatch && seen ? { seen, forked: mismatch.problem === "forked" } : undefined;
    },
    { equals: (a, b) => a?.forked === b?.forked && sameAuditSeen(a?.seen, b?.seen) },
  );
  const report = async (seen: AuditSeen, forked: boolean) => {
    const held = await deps.reportMismatch(seen, forked).catch(() => undefined);
    if (!held || page.left) return;
    // A person accepted a log on another device meanwhile: this one may be that
    if (held.accepted !== seen.accepted) return anew(held);
    page.told = held;
    setLog((now) =>
      sameAuditSeen(now.seen, seen) ? compared({ ...now, seen: held, before: undefined }) : now,
    );
  };
  // Also for a fork the account knew when the page opened: it may have been accepted since
  createEffect(against, (it) => {
    if (it && !sameAuditSeen(it.seen, page.told)) void report(it.seen, it.forked);
  });
};

/**
 * The log of an export once more against the account, right before the file: what another device
 * saw meanwhile, and with that whether the file may call the log whole. Undefined if the log does
 * not load up to what the other device saw: that is no missing end
 */
export const recheck = async (deps: AuditLogDeps, log: Log, stretch: AuditStretch) => {
  const same = { stretch, seen: log.seen, mismatch: log.mismatch };
  if (log.mismatch) return same;
  const other = await deps.remember(stretch, log.seen);
  if (!other) return same;
  const newest = await withNewest(deps, stretch);
  return newest && { stretch: newest, seen: other, mismatch: compareSeen(newest, other).problem };
};
