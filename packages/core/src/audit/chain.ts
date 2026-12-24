/**
 * The audit log as a hash chain (docs/sicherheitsdesign.md, P-20; E-23): every event is bound to
 * the one before it, so a check finds every changed, missing or inserted line. Events a client
 * triggers (export, recovery, key rotation) carry the client's signature; the server cannot make
 * them up. A client remembers the head it saw, so a shortened log stands out as well.
 *
 *   hash = SHA-512/256(enc("kennwort/audit/v1", prevHash, eventBytes))
 */
import { constantTimeEqual, DIGEST_LENGTH, digest, encode, sign, verify } from "@kennwort/crypto";
import { z } from "zod";
import { ok } from "../result.ts";
import { bytes } from "../sync/bytes.ts";

/** What the server records itself, and what only a client may sign */
export const SERVER_ACTIONS = [
  "invitation-created",
  "invitation-accepted",
  // An owner or admin took an open invitation back (P-08): its link no longer works
  "invitation-revoked",
  "member-certified",
  "role-changed",
  // An owner or admin signed a member's name into its certificate (#190, F-06 v2)
  "member-renamed",
  "member-left",
  "policy-changed",
  // A new company root (K-307 part f, P-07): the change is signed by both roots, not by the server
  "root-changed",
  "signed-in",
  "vault-created",
  // A manager's signed log entry deleted the vault (issue #177); the subject is the vault's ID
  "vault-deleted",
  // Emergency access (K-307 part d, P-14): the server records each step it takes
  "emergency-granted",
  "emergency-revoked",
  "emergency-requested",
  "emergency-objected",
  "emergency-released",
  // One-time links (K-601, P-18): made, fetched and revoked; the subject is the link's public ID
  "link-created",
  "link-opened",
  "link-revoked",
  // OpenID Connect (K-604, P-25): someone of the identity provider enrolled or linked an account
  "oidc-enrolled",
  "oidc-linked",
  // A new passphrase (issue #185, P-03): recorded in the transaction that swaps the box of AK
  "passphrase-changed",
  // A series of failed sign-ins locked the account (P-02); the subject is the way that was tried
  "sign-in-locked",
] as const;
export const CLIENT_ACTIONS = [
  "export",
  "recovery",
  "key-rotation",
  "emergency-access",
  // The account renewed its keys (K-307 part e, P-12), signed with the new ones
  "account-rekey",
  // The audit log itself left as a file (issue #184); the subject names format and rows
  "audit-export",
] as const;
export const AuditAction = z.enum([...SERVER_ACTIONS, ...CLIENT_ACTIONS]);
export type AuditAction = z.infer<typeof AuditAction>;
export type ClientAction = (typeof CLIENT_ACTIONS)[number];

/**
 * Text as encode signs and hashes it: well-formed and already in NFC, so the same words have one
 * form only and two lines cannot differ in bytes but not in meaning (review of K-205)
 */
export const isCanonical = (text: string) => text.isWellFormed() && text === text.normalize("NFC");
export const AuditText = z.string().refine(isCanonical);

export const AuditEvent = z.object({
  companyId: AuditText,
  seq: z.number().int().nonnegative(),
  time: z.number().int().nonnegative(),
  actor: AuditText,
  action: AuditAction,
  /** What the event is about: an invitation, a vault, or an ID the signing client chose */
  subject: AuditText,
  /** Empty for events the server records; the actor's signature for client actions */
  signature: bytes(),
  prevHash: bytes(DIGEST_LENGTH),
  hash: bytes(DIGEST_LENGTH),
});
export type AuditEvent = z.infer<typeof AuditEvent>;
/** The export for auditors, as GET /api/audit returns it; parsed before verifyAudit */
export const AuditExport = z.object({ companyId: z.string(), events: z.array(AuditEvent) });
export type AuditExport = z.infer<typeof AuditExport>;
const place = z.number().int().positive().nullable();
/**
 * GET /api/audit, page by page: where the next page starts (#181), or for a page read backwards
 * the end of the one before it (#184); null where no more follows
 */
export const AuditPageWire = z.union([
  AuditExport.extend({ next: place }),
  AuditExport.extend({ previous: place }),
]);

/** POST /api/audit: an action the client signs itself (P-20) */
export const ClientEventRequest = z.object({
  action: z.enum(CLIENT_ACTIONS),
  subject: AuditText.pipe(z.string().min(1).max(200)),
  signature: bytes(65),
});

export type AuditFields = Omit<AuditEvent, "prevHash" | "hash">;

export const AUDIT_GENESIS = new Uint8Array(DIGEST_LENGTH);

const eventBytes = (f: AuditFields) =>
  encode(
    "kennwort/audit-event/v1",
    f.companyId,
    f.seq,
    f.time,
    f.actor,
    f.action,
    f.subject,
    f.signature,
  );

export const auditHash = (prevHash: Uint8Array, fields: AuditFields) =>
  digest(encode("kennwort/audit/v1", prevHash, eventBytes(fields)));

/** The next link of the chain; the server calls this inside the transaction that stores it */
export const chainAudit = (prevHash: Uint8Array, fields: AuditFields): AuditEvent => ({
  ...fields,
  prevHash,
  hash: auditHash(prevHash, fields),
});

/** A client's signature over a client action; the subject is an ID the client chose, once */
export type ClientEvent = {
  companyId: string;
  actor: string;
  action: ClientAction;
  subject: string;
};
const signedFields = (e: ClientEvent) => [e.companyId, e.actor, e.action, e.subject] as const;
export const signAudit = (edSecretKey: Uint8Array, event: ClientEvent) =>
  sign(edSecretKey, "audit", ...signedFields(event));

export const isClientAction = (action: AuditAction): action is ClientAction =>
  (CLIENT_ACTIONS as readonly string[]).includes(action);

/** Where the chain stood: the number of events and the hash of the last one */
export type AuditHead = { length: number; hash: Uint8Array };
export type AuditProblem =
  | "malformed"
  | "wrong-company"
  | "gap"
  | "broken-chain"
  | "changed"
  | "bad-signature"
  | "replayed"
  | "truncated"
  | "forked";
export type AuditCheck = {
  companyId: string;
  /**
   * The actor's Ed25519 public keys from its certificates, for client actions: the current one,
   * and after the account renewed its keys (P-12) its earlier ones, which signed the events before;
   * none for an unknown actor
   */
  publicKeysOf: (actor: string) => readonly Uint8Array[];
  remembered?: AuditHead;
};
/** The check of a part of the log (stretch.ts) */
export type AuditPartCheck = Omit<AuditCheck, "remembered"> & {
  /**
   * The key an actor signs with now and since when (ms), by its confirmed certificates. A signature
   * that fits no known key is then reported as unchecked, not as forged: evidence.ts tells which of
   * them are forged. Left out, every such signature counts as forged
   */
  currentOf?: (actor: string) => AuditKey | undefined;
  /**
   * The keys of an actor in the order they replaced each other (P-12), oldest first. With it a
   * replaced key counts only for what stands before its successor (replaced-key.ts)
   */
  historyOf?: (actor: string) => readonly AuditKey[];
};
/** A key and since when its certificate names it (ms) */
export type AuditKey = { key: Uint8Array; since: number };

type SignedEvent = Pick<AuditEvent, "companyId" | "actor" | "action" | "subject" | "signature">;

/** Every page asks again who signed the lines before it: each signature is verified once */
const verified = new WeakMap<SignedEvent, Uint8Array>();

/** The known key that signed an actor's own action; none for a server's event or a wrong signature */
export const signerOf = (event: SignedEvent, check: Pick<AuditCheck, "publicKeysOf">) => {
  const { action } = event;
  if (!isClientAction(action)) return undefined;
  const fields = signedFields({ ...event, action });
  const before = verified.get(event);
  // An unknown actor has no key, and no key verifies nothing
  const signer = check
    .publicKeysOf(event.actor)
    .find((key) =>
      before ? constantTimeEqual(key, before) : verify(key, event.signature, "audit", ...fields),
    );
  if (signer) verified.set(event, signer);
  return signer;
};

const checkEvent = (
  event: AuditEvent,
  index: number,
  prevHash: Uint8Array,
  check: AuditPartCheck,
): AuditProblem | "unchecked" | undefined => {
  if (![event.companyId, event.actor, event.subject].every(isCanonical)) return "malformed";
  if (event.companyId !== check.companyId) return "wrong-company";
  if (event.seq !== index) return "gap";
  if (!constantTimeEqual(event.prevHash, prevHash)) return "broken-chain";
  if (!constantTimeEqual(event.hash, auditHash(prevHash, event))) return "changed";
  if (!isClientAction(event.action) || signerOf(event, check)) return undefined;
  return check.currentOf ? "unchecked" : "bad-signature";
};

export type AuditFailure = { problem: AuditProblem; seq: number };
const failed = (problem: AuditProblem, seq: number) => ({
  ok: false as const,
  error: { problem, seq },
});

/** What a check of some lines found: the first problem, and the signed lines nobody can check */
export type AuditPartResult = { unchecked: number[]; problem?: AuditFailure };

const checkLines = (
  events: readonly AuditEvent[],
  check: AuditPartCheck,
  start: { seq: number; prevHash: Uint8Array },
): AuditPartResult => {
  const unchecked: number[] = [];
  for (const [index, event] of events.entries()) {
    const seq = start.seq + index;
    const problem = checkEvent(event, seq, events[index - 1]?.hash ?? start.prevHash, check);
    if (problem === "unchecked") unchecked.push(seq);
    else if (problem) return { unchecked, problem: { problem, seq } };
  }
  return { unchecked };
};

/**
 * Checks lines from the middle of the log: gapless, chained and signed from the first one given on.
 * What came before them only the lines before can say, unless they start at the first event
 */
export const verifyAuditPart = (
  events: readonly AuditEvent[],
  check: AuditPartCheck,
): AuditPartResult => {
  const [first] = events;
  if (!first) return { unchecked: [] };
  const prevHash = first.seq === 0 ? AUDIT_GENESIS : first.prevHash;
  return checkLines(events, check, { seq: first.seq, prevHash });
};

/** A client signs each action once, for a subject it chose: where the same one stands again */
export const firstReplay = (events: readonly AuditEvent[]): number | undefined => {
  const signed = new Set<string>();
  return events.find((event) => {
    if (!isClientAction(event.action)) return false;
    const key = `${event.action}:${event.subject}`;
    const again = signed.has(key);
    signed.add(key);
    return again;
  })?.seq;
};

/** Checks the whole chain; the head it returns is what the client remembers next time */
export const verifyAudit = (
  events: readonly AuditEvent[],
  check: AuditCheck,
): { ok: true; value: AuditHead } | { ok: false; error: AuditFailure } => {
  const { problem } = checkLines(events, check, { seq: 0, prevHash: AUDIT_GENESIS });
  const replay = firstReplay(problem ? events.slice(0, problem.seq) : events);
  if (replay !== undefined) return failed("replayed", replay);
  if (problem) return { ok: false, error: problem };
  const { remembered } = check;
  if (remembered && events.length < remembered.length) return failed("truncated", events.length);
  if (remembered && remembered.length > 0) {
    const seen = events[remembered.length - 1] as AuditEvent;
    if (!constantTimeEqual(seen.hash, remembered.hash)) return failed("forked", seen.seq);
  }
  return ok({ length: events.length, hash: events.at(-1)?.hash ?? AUDIT_GENESIS });
};
