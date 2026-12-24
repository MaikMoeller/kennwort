/**
 * The audit log as a client loads it for the page „Protokoll“ (#184, P-20): in pages, newest
 * first, each checked and joined to what is there already. The filter runs on the device, over
 * lines that are checked: a server that leaves out a line, inside a page or between two, breaks
 * the numbers or the chain. After the first problem nothing more counts as checked, but every line
 * the server gave stays visible.
 */
import { constantTimeEqual } from "@kennwort/crypto";
import {
  type AuditEvent,
  type AuditFailure,
  type AuditHead,
  type AuditPartCheck,
  firstReplay,
  isClientAction,
  signerOf,
  verifyAuditPart,
} from "./chain.ts";
import { forgedLine } from "./evidence.ts";
import { doubtfulLines, replacedLine } from "./replaced-key.ts";

export type AuditStretch = {
  /** Every line loaded, oldest first */
  events: readonly AuditEvent[];
  /**
   * Signed lines nobody can check and nothing shows forged: those by a key this client does not
   * know, and those of the same account by a replaced key behind them
   */
  unchecked: readonly number[];
  /** The first and last line of what holds: gapless, chained and signed */
  checked?: { from: number; to: number };
  /** The chain's first problem; the head seen before is compared on its own (compareSeen) */
  problem?: AuditFailure;
};

export const emptyStretch: AuditStretch = { events: [], unchecked: [] };

/** `events` with new lines; `part` is what of them is checked now: the new lines and their joint */
const joined = (
  stretch: AuditStretch,
  events: readonly AuditEvent[],
  part: readonly AuditEvent[],
  check: AuditPartCheck,
): AuditStretch => {
  const [first] = events;
  if (stretch.problem || !first) return { ...stretch, events };
  const found = verifyAuditPart(part, check);
  if (found.problem) return { ...stretch, events, problem: found.problem };
  // Of all lines, not only the new ones: the people may be loaded anew since, and a key known now, or
  // one left out that signed a line here
  const unknown = events
    .filter((event) => isClientAction(event.action) && !signerOf(event, check))
    .map((event) => event.seq);
  const forged = [forgedLine(events, unknown, check), replacedLine(events, unknown, check)].filter(
    (seq) => seq !== undefined,
  );
  if (forged.length > 0)
    return { ...stretch, events, problem: { problem: "bad-signature", seq: Math.min(...forged) } };
  const replay = firstReplay(events);
  if (replay !== undefined)
    return { ...stretch, events, problem: { problem: "replayed", seq: replay } };
  const doubtful = doubtfulLines(events, unknown, check);
  return {
    events,
    unchecked: [...unknown, ...doubtful].toSorted((a, b) => a - b),
    checked: { from: first.seq, to: first.seq + events.length - 1 },
  };
};

/**
 * The lines before those loaded; the newest page if there are none yet. An empty page says the log
 * starts here, which is a gap unless the first event is loaded
 */
export const addOlder = (
  stretch: AuditStretch,
  page: readonly AuditEvent[],
  check: AuditPartCheck,
): AuditStretch => {
  const [oldest] = stretch.events;
  if (!oldest) return joined(stretch, page, page, check);
  const older = page.filter((event) => event.seq < oldest.seq);
  if (older.length > 0)
    return joined(stretch, [...older, ...stretch.events], [...older, oldest], check);
  if (stretch.problem || oldest.seq === 0) return stretch;
  return { ...stretch, problem: { problem: "gap", seq: oldest.seq - 1 } };
};

/** The lines after those loaded */
export const addNewer = (
  stretch: AuditStretch,
  page: readonly AuditEvent[],
  check: AuditPartCheck,
): AuditStretch => {
  const newest = stretch.events.at(-1);
  if (!newest) return joined(stretch, page, page, check);
  const newer = page.filter((event) => event.seq > newest.seq);
  return joined(stretch, [...stretch.events, ...newer], [newest, ...newer], check);
};

/** Whether every line down to the first event is loaded and holds */
export const isWhole = (stretch: AuditStretch) =>
  stretch.problem === undefined && stretch.checked?.from === 0;

/** What the account remembers of this log; nothing of an empty or a broken one */
export const headOf = ({ events, problem }: AuditStretch): AuditHead | undefined => {
  const last = events.at(-1);
  return last && !problem ? { length: last.seq + 1, hash: last.hash } : undefined;
};

/**
 * Compares a stretch that reaches the log's end with the head the account saw before: a shorter
 * log was cut, another hash at that place means it was computed anew. It says nothing about the
 * chain and never stops its check, so a server restored from a backup hides no changed line.
 * `reached` is false while the event the head names is not loaded yet
 */
export const compareSeen = (
  { events }: AuditStretch,
  seen: AuditHead | undefined,
): { reached: boolean; problem?: AuditFailure } => {
  if (!seen) return { reached: true };
  const length = (events.at(-1)?.seq ?? -1) + 1;
  if (length < seen.length)
    return { reached: true, problem: { problem: "truncated", seq: length } };
  const seq = seen.length - 1;
  const place = events.findLast((event) => event.seq <= seq);
  if (!place) return { reached: false };
  // Loaded beyond it and not there: a gap, which the check of the chain reports
  return place.seq !== seq || constantTimeEqual(place.hash, seen.hash)
    ? { reached: true }
    : { reached: true, problem: { problem: "forked", seq } };
};
