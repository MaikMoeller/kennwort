/**
 * What the account remembers of its company's audit log (#184, docs/sicherheitsdesign.md, P-20):
 * how many events it held and the hash of the last one, sealed in the account state. The hash
 * stands for every event before it, so a log cut at its end or computed anew stands out on every
 * device of the account.
 */
import { constantTimeEqual, DIGEST_LENGTH } from "@kennwort/crypto";
import { z } from "zod";
import type { AuditHead } from "../audit/chain.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";

export const AuditSeen = z.object({
  length: z.number().int().positive(),
  hash: bytes(DIGEST_LENGTH),
  /**
   * How often a person accepted a log that did not continue the one seen (a server restored from a
   * backup). It only grows, so no device that still knows the longer log brings that head back
   */
  accepted: z.number().int().nonnegative().default(0),
});
export type AuditSeen = z.infer<typeof AuditSeen>;

/** The hash of a head after a fork: no log has it */
const FORK = new Uint8Array(DIGEST_LENGTH);
const isFork = (seen: AuditSeen) => constantTimeEqual(seen.hash, FORK);

/**
 * The head accepted later, and between two of one acceptance the longer. Two of one length with other hashes: the server showed two devices two
 * logs. A head of zeros, which no log has, keeps that visible: every later check reports the fork,
 * without holding up the rest of the account state, until a person accepts a log. No longer head
 * of one of the two replaces it
 */
export const laterAuditSeen = (
  mine: AuditSeen | undefined,
  theirs: AuditSeen | undefined,
): AuditSeen | undefined => {
  if (!mine || !theirs) return mine ?? theirs;
  if (mine.accepted > theirs.accepted) return mine;
  if (theirs.accepted > mine.accepted) return theirs;
  if (isFork(mine) !== isFork(theirs)) return isFork(mine) ? mine : theirs;
  if (mine.length > theirs.length) return mine;
  if (theirs.length > mine.length) return theirs;
  return constantTimeEqual(mine.hash, theirs.hash) ? mine : { ...mine, hash: FORK };
};

export const sameAuditSeen = (a: AuditSeen | undefined, b: AuditSeen | undefined) =>
  a && b
    ? a.length === b.length && a.accepted === b.accepted && constantTimeEqual(a.hash, b.hash)
    : a === b;

/**
 * What replaces a head the server's log contradicts: it outlives every longer head, so no later merge
 * loses what one device noticed
 */
export const forkedAuditHead = (seen: AuditSeen): AuditSeen => ({ ...seen, hash: FORK });

/** The head a person takes instead of the one seen, on every device of the account */
export const acceptAuditHead = (seen: AuditSeen | undefined, head: AuditHead): AuditSeen => ({
  length: head.length,
  hash: head.hash,
  accepted: (seen?.accepted ?? 0) + 1,
});

type Holder = { auditSeen?: AuditSeen | undefined };

/** The later head of two account states, only if either has one */
export const mergeAuditSeen = (mine: Holder, theirs: Holder) => {
  const auditSeen = laterAuditSeen(mine.auditSeen, theirs.auditSeen);
  return auditSeen ? { auditSeen } : {};
};

/** The head as the sealed state's JSON holds it */
export const auditSeenToJson = (seen: AuditSeen | undefined) =>
  seen ? { auditSeen: { ...seen, hash: encodeBytes(seen.hash) } } : {};
