/**
 * Signatures by a key the account has replaced (P-12, P-20). Who renews the keys because the kit was
 * stolen expects the old ones to sign nothing any more. An honest server takes nothing by them from
 * the renewal on, so in its log every such line stands before the first one by a later key and
 * before the confirmation of that key. Elsewhere it is forged with the old key.
 */
import { constantTimeEqual } from "@kennwort/crypto";
import { CLOCK_SKEW_SECONDS } from "../membership/verify-log.ts";
import { type AuditEvent, type AuditPartCheck, signerOf } from "./chain.ts";

const SKEW_MS = CLOCK_SKEW_SECONDS * 1000;

/** How many of an account's keys were confirmed in these lines: the server writes one line for each */
const confirmations = (events: readonly AuditEvent[]) => {
  const count = new Map<string, number>();
  for (const { action, subject } of events)
    if (action === "member-certified") count.set(subject, (count.get(subject) ?? 0) + 1);
  return count;
};

/**
 * The number of the first line, besides those by an unknown key, signed with a replaced key where
 * that key no longer counts:
 * - a later key of the account signed a line before it; or
 * - the log had already passed the time of the next key's certificate. An admin's slow clock puts
 *   that time too early, and the server's may have been ahead once: then the confirmations of all
 *   later keys still follow the line, and it is no proof
 */
export const replacedLine = (
  events: readonly AuditEvent[],
  unknown: readonly number[],
  check: AuditPartCheck,
) => {
  const { historyOf } = check;
  if (!historyOf) return undefined;
  const doubtful = new Set(unknown);
  const following = confirmations(events);
  const newestBy = new Map<string, number>();
  const reached = { time: Number.NEGATIVE_INFINITY };
  return events.find((event) => {
    reached.time = Math.max(reached.time, event.time);
    if (event.action === "member-certified")
      following.set(event.subject, (following.get(event.subject) as number) - 1);
    const signer = doubtful.has(event.seq) ? undefined : signerOf(event, check);
    if (!signer) return false;
    const history = historyOf(event.actor);
    const place = history.findIndex(({ key }) => constantTimeEqual(key, signer));
    if (place === -1) return false;
    const newest = Math.max(place, newestBy.get(event.actor) ?? place);
    newestBy.set(event.actor, newest);
    if (place < newest) return true;
    const later = history.slice(place + 1);
    const [next] = later;
    if (!next || reached.time < next.since + SKEW_MS) return false;
    return (following.get(event.actor) ?? 0) < later.length;
  })?.seq;
};

/**
 * The lines signed with a known key other than the current one behind a line of the same account by
 * an unknown key. That one may be a later key whose certificate the server leaves out, and then the
 * known one no longer counts here: nobody can tell, so such a line does not pass as checked. Every
 * certificate of a key is older than the key after it, so an unknown key from before the known one
 * was confirmed came before that one and says nothing against it. How late it was at the unknown
 * line only the lines down to the first event say
 */
export const doubtfulLines = (
  events: readonly AuditEvent[],
  unknown: readonly number[],
  check: AuditPartCheck,
) => {
  // No certificates that order the keys: none is known to be replaced
  const { historyOf: history } = check;
  if (!history) return [];
  const byUnknown = new Set(unknown);
  // When the last unknown line of each account was written, at the earliest
  const unknownAt = new Map<string, number>();
  const start = events[0]?.seq === 0 ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  const reached = { time: start };
  const isDoubtful = (event: AuditEvent) => {
    reached.time = Math.max(reached.time, event.time);
    if (byUnknown.has(event.seq)) unknownAt.set(event.actor, reached.time);
    const at = unknownAt.get(event.actor);
    if (at === undefined) return false;
    const signer = signerOf(event, check);
    if (!signer) return false;
    const own = history(event.actor).find(({ key }) => constantTimeEqual(key, signer));
    if (own && at + SKEW_MS < own.since) return false;
    const current = check.currentOf?.(event.actor);
    return !current || !constantTimeEqual(current.key, signer);
  };
  return events.filter(isDoubtful).map((event) => event.seq);
};
