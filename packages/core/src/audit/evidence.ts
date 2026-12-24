/**
 * Which signatures that fit no known key are forged (#184, P-20). A client knows only keys with a
 * certificate under a root it confirmed, and an honest log also holds others: an account that
 * renewed its keys twice before anyone confirmed them, or one certified by a root replaced before
 * this account joined. Such a line stays unchecked. It is forged where the key of its place is
 * known: keys only ever move on, never back.
 */
import { constantTimeEqual } from "@kennwort/crypto";
import { CLOCK_SKEW_SECONDS } from "../membership/verify-log.ts";
import { type AuditEvent, type AuditPartCheck, isClientAction, signerOf } from "./chain.ts";

const SKEW_MS = CLOCK_SKEW_SECONDS * 1000;

const same = (a: Uint8Array, b: Uint8Array | undefined) =>
  b !== undefined && constantTimeEqual(a, b);

/**
 * Whether the key at this place is known, and so another one is wrong there:
 * - the log had already passed the certificate of the current key, by the latest time up to the
 *   line, so an early time on the line itself does not help;
 * - the account's checked line before it was signed with the current key;
 * - its checked lines before and after it were signed with one and the same key
 */
const isKnownPlace = (
  events: readonly AuditEvent[],
  line: AuditEvent,
  unchecked: ReadonlySet<number>,
  check: AuditPartCheck,
) => {
  const current = check.currentOf?.(line.actor);
  const until = events.findIndex((event) => event.seq === line.seq) + 1;
  const before = events.slice(0, until);
  if (current && before.some((event) => event.time >= current.since + SKEW_MS)) return true;
  // Every signed line but the unchecked ones was checked, so only the nearest has to say its key
  const isChecked = (event: AuditEvent) =>
    event.actor === line.actor && isClientAction(event.action) && !unchecked.has(event.seq);
  const signer = (event: AuditEvent | undefined) => event && signerOf(event, check);
  const last = signer(before.findLast(isChecked));
  return (
    last !== undefined &&
    (same(last, current?.key) || same(last, signer(events.slice(until).find(isChecked))))
  );
};

/** The number of the first unchecked line that is forged */
export const forgedLine = (
  events: readonly AuditEvent[],
  unchecked: readonly number[],
  check: AuditPartCheck,
) => {
  const doubtful = new Set(unchecked);
  return events.find(
    (event) => doubtful.has(event.seq) && isKnownPlace(events, event, doubtful, check),
  )?.seq;
};
