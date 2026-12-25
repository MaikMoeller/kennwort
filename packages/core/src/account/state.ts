/**
 * The account state (docs/sicherheitsdesign.md, Key hierarchy): what a client remembers to
 * check the server, sealed under AK with the account ID and a counter (purpose account-state).
 * Every device merges it with its own: the higher state wins, another root key is an attack.
 */
import { assertNotOverwritten, constantTimeEqual, open, overwritten, seal } from "@kennwort/crypto";
import { z } from "zod";
import { capAtRootChange, type RetiredRoot, successorOf } from "../membership/root-change.ts";
import { err, ok, type Result } from "../result.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { parseJson } from "../sync/record.ts";
import { AuditSeen, auditSeenToJson, mergeAuditSeen } from "./audit-seen.ts";
import { EmergencySeen, mergeEmergency } from "./emergency-seen.ts";
import { LinkedCompanies, linkedToJson, mergeLinked } from "./linked.ts";
import { mergePasskeys, passkeysToJson, UnlockPasskeys } from "./passkeys.ts";
import { mergeRetiredUnlock, RetiredUnlock } from "./retired-unlock.ts";
import { LeakCheckChoice, mergeSecurityPrefs, ReportMonth } from "./security-prefs.ts";

const Remembered = z.object({ seq: z.number().int().nonnegative(), hash: bytes(32) });
const Retired = z.object({
  publicKey: bytes(32),
  next: bytes(32),
  until: z.number().int().nonnegative(),
});

export const AccountState = z.object({
  rootFingerprint: bytes(32),
  /** The company root's private key, only in an owner's state (P-07; further owners: K-304) */
  rootSecretKey: bytes(32).optional(),
  /**
   * Bundle fingerprints of accounts the client has seen, by account ID: the newest certificate's.
   * Beside them, by invitation ID, the bundle this account certified for it, which no certificate
   * replaces (#247, P-08)
   */
  bundles: z.record(z.string(), bytes(32)),
  /** The newest state of each membership log, by vault ID */
  logs: z.record(z.string(), Remembered),
  /** The highest version of each entry, by entry ID */
  versions: z.record(z.string(), z.number().int().positive()),
  /**
   * Invitations this account's admin client has certified, by invitation ID, with the account it
   * certified: one invitation makes one member, whatever the server shows later (K-304)
   */
  invitations: z.record(z.string(), z.string()).default({}),
  /**
   * The name this account typed for each invitation it made, by invitation ID (#190): the
   * certificate of whoever accepts signs this name, not the label the server keeps
   */
  invitationNames: z.record(z.string(), z.string()).default({}),
  /**
   * The newest certificate seen per account, as its issue time: an older one is a role the server
   * plays back after an owner changed it (review of K-304)
   */
  certificates: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /** The newest company policy version seen (K-304): an older one is a rollback */
  policy: z.number().int().nonnegative().default(0),
  /**
   * That policy's lock time, kept for when the server later serves none or a bad one: the client
   * stays with the last valid policy instead of falling back to the standard (review of K-304)
   */
  policyLock: z.number().int().min(1).max(60).default(10),
  /**
   * The company's name in that policy (#178), shown before the policy loads, offline and on the
   * recovery kit; none while the company has signed none
   */
  companyName: z.string().optional(),
  /**
   * The sites the extension never offers to save a login for ("Nie für diese Seite", K-404), by
   * exact host: kept here so every device of the account knows them and no store on the disk holds
   * them in plain text
   */
  neverSave: z.array(z.string()).default([]),
  /**
   * Emergency access granted to this account, by grantor ID (K-307 part d, P-14): the newest grant
   * seen, whether it was revoked, and the newest request objected to
   */
  emergency: z.record(z.string(), EmergencySeen).default({}),
  /**
   * The personal vault's ID (K-307 part e): derived from AK when the vault was made; once AK is
   * renewed (P-12) the derivation gives another one, so the state keeps the first
   */
  personalVault: z.string().optional(),
  /**
   * Roots this account replaced after a person confirmed the change (K-307 part f, P-07): each
   * with its successor's fingerprint and the change's time. A second change from one of them is
   * a fork, and their certificates count only for what was signed before the change
   */
  retiredRoots: z.array(Retired).default([]),
  /** The leak check of the security overview, off until this person switches it on (K-603) */
  leakCheck: LeakCheckChoice.optional(),
  /** The month whose security report this account has seen (K-603) */
  reportSeen: ReportMonth.optional(),
  /**
   * The further companies of this account (K-605, P-27): the way into each one's own account, by
   * its account ID; a removed one keeps a tombstone without a way in (linked.ts)
   */
  linked: LinkedCompanies.default({}),
  /**
   * The passkeys that may unlock this account (K-707, P-03), with their PRF salts; a removed one
   * keeps a tombstone (passkeys.ts)
   */
  passkeys: UnlockPasskeys.default({}),
  /**
   * The boxes of AK a new passphrase replaced (issue #185, P-03), by name: a server that serves
   * one again plays it back (retired-unlock.ts)
   */
  retiredUnlock: RetiredUnlock.default([]),
  /** Where the company's audit log stood when this account last checked it (#184, P-20) */
  auditSeen: AuditSeen.optional(),
});
export type AccountState = z.infer<typeof AccountState>;

const place = (accountId: Uint8Array, counter: number) => ({
  purpose: "account-state",
  context: [accountId, counter],
});

const toJson = (state: AccountState) =>
  JSON.stringify({
    ...state,
    rootFingerprint: encodeBytes(state.rootFingerprint),
    ...(state.rootSecretKey ? { rootSecretKey: encodeBytes(state.rootSecretKey) } : {}),
    bundles: Object.fromEntries(
      Object.entries(state.bundles).map(([id, fp]) => [id, encodeBytes(fp)]),
    ),
    logs: Object.fromEntries(
      Object.entries(state.logs).map(([id, log]) => [
        id,
        { seq: log.seq, hash: encodeBytes(log.hash) },
      ]),
    ),
    retiredRoots: state.retiredRoots.map((r) => ({
      publicKey: encodeBytes(r.publicKey),
      next: encodeBytes(r.next),
      until: r.until,
    })),
    linked: linkedToJson(state.linked),
    passkeys: passkeysToJson(state.passkeys),
    ...auditSeenToJson(state.auditSeen),
  });

export const sealState = (
  accountKey: Uint8Array,
  accountId: Uint8Array,
  counter: number,
  state: AccountState,
) => {
  assertNotOverwritten(accountKey);
  return seal(accountKey, new TextEncoder().encode(toJson(state)), place(accountId, counter));
};

export type StateError = "not-authentic" | "malformed";

/** The counter is part of the AAD: a state played back under another counter does not open */
export const openState = (
  accountKey: Uint8Array,
  accountId: Uint8Array,
  counter: number,
  sealed: Uint8Array,
): Result<AccountState, StateError> => {
  // A state that opens under an overwritten AK is the server's, sealed under zeros (P-03)
  if (overwritten(accountKey)) return err("not-authentic");
  const opened = open(accountKey, sealed, place(accountId, counter));
  if (!opened.ok) return err("not-authentic");
  const parsed = z
    .object({ ok: z.literal(true), value: AccountState })
    .safeParse(parseJson(new TextDecoder().decode(opened.value)));
  return parsed.success ? ok(parsed.data.value) : err("malformed");
};

/**
 * Each log's state from the side that has seen more of it. The same place with another hash means
 * the server showed the two devices different logs (E-08): an attack, not an update (P-06).
 */
const newerLogs = (mine: AccountState["logs"], theirs: AccountState["logs"]) => {
  const merged = { ...mine };
  for (const [key, value] of Object.entries(theirs)) {
    const own = merged[key];
    if (own === undefined || value.seq > own.seq) merged[key] = value;
    else if (value.seq === own.seq && !constantTimeEqual(own.hash, value.hash)) return undefined;
  }
  return merged;
};

/** The later issue time of each account's certificate from either side */
export const newest = (mine: Record<string, number>, theirs: Record<string, number>) =>
  Object.fromEntries(
    [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].map((id) => [
      id,
      Math.max(mine[id] ?? 0, theirs[id] ?? 0),
    ]),
  );

/**
 * The policy version, its lock time and the company's name from the side that saw the newer one. An
 * app from before #178 writes the state back without the name: at the same version the side that
 * has one keeps it
 */
const newerPolicy = (mine: AccountState, theirs: AccountState) => {
  const newer = theirs.policy > mine.policy ? theirs : mine;
  const companyName =
    mine.policy === theirs.policy ? (mine.companyName ?? theirs.companyName) : newer.companyName;
  return {
    policy: newer.policy,
    policyLock: newer.policyLock,
    ...(companyName === undefined ? {} : { companyName }),
  };
};

export type MergeError = "other-root" | "other-bundle" | "other-log" | "other-invitation";

/**
 * Each account's bundle from either side. Another bundle for a known account counts only from the
 * side that saw a newer certificate for it: the account renewed its keys (P-12); with none newer
 * it is an attack (P-07)
 */
const mergeBundles = (mine: AccountState, theirs: AccountState) => {
  const merged = { ...theirs.bundles, ...mine.bundles };
  for (const [id, fingerprint] of Object.entries(theirs.bundles)) {
    const known = mine.bundles[id];
    if (!known || constantTimeEqual(known, fingerprint)) continue;
    const mineAt = mine.certificates[id] ?? 0;
    const theirsAt = theirs.certificates[id] ?? 0;
    if (theirsAt > mineAt) merged[id] = fingerprint;
    else if (theirsAt === mineAt) return undefined;
  }
  return merged;
};

/**
 * The confirmed root changes of both sides; the same old root with another successor or time is a
 * fork, never merged (P-07)
 */
const mergeRetired = (mine: RetiredRoot[], theirs: RetiredRoot[]) => {
  const merged = [...mine];
  for (const root of theirs) {
    const known = merged.find((r) => constantTimeEqual(r.publicKey, root.publicKey));
    if (!known) merged.push(root);
    else if (!constantTimeEqual(known.next, root.next) || known.until !== root.until)
      return undefined;
  }
  return merged;
};

/**
 * The pinned root of the side that confirmed more changes: both sides' roots must lead to it by
 * the confirmed changes, otherwise one side pinned a root the other never confirmed (P-07)
 */
const newerRoot = (mine: AccountState, theirs: AccountState, retired: RetiredRoot[]) => {
  const latest = successorOf(retired, mine.rootFingerprint);
  const agree = constantTimeEqual(latest, successorOf(retired, theirs.rootFingerprint));
  const pinned = [mine.rootFingerprint, theirs.rootFingerprint].some((fp) =>
    constantTimeEqual(fp, latest),
  );
  return agree && pinned ? latest : undefined;
};

/**
 * A side's private root key, only if that side pinned the merged root: a side that has not seen a
 * confirmed change still holds the old root's key, which counts no more (P-07)
 */
const rootSecretOf = (state: AccountState, root: Uint8Array) =>
  constantTimeEqual(state.rootFingerprint, root) ? state.rootSecretKey : undefined;

/** Both devices' knowledge, the higher of each; a different root or bundle for one account is refused */
export const mergeStates = (
  mine: AccountState,
  theirs: AccountState,
): Result<AccountState, MergeError> => {
  const retiredRoots = mergeRetired(mine.retiredRoots, theirs.retiredRoots);
  const root = retiredRoots && newerRoot(mine, theirs, retiredRoots);
  if (!retiredRoots || !root) return err("other-root");
  const seenHere = capAtRootChange(mine, retiredRoots);
  const seenThere = capAtRootChange(theirs, retiredRoots);
  const bundles = mergeBundles(seenHere, seenThere);
  if (!bundles) return err("other-bundle");
  const logs = newerLogs(mine.logs, theirs.logs);
  if (!logs) return err("other-log");
  for (const [id, account] of Object.entries(theirs.invitations)) {
    const known = mine.invitations[id];
    if (known !== undefined && known !== account) return err("other-invitation");
  }
  const rootSecretKey = rootSecretOf(mine, root) ?? rootSecretOf(theirs, root);
  return ok({
    rootFingerprint: root,
    ...(rootSecretKey ? { rootSecretKey } : {}),
    bundles,
    logs,
    versions: Object.fromEntries(
      [...new Set([...Object.keys(mine.versions), ...Object.keys(theirs.versions)])].map((id) => [
        id,
        Math.max(mine.versions[id] ?? 0, theirs.versions[id] ?? 0),
      ]),
    ),
    invitations: { ...theirs.invitations, ...mine.invitations },
    invitationNames: { ...theirs.invitationNames, ...mine.invitationNames },
    certificates: newest(seenHere.certificates, seenThere.certificates),
    ...newerPolicy(mine, theirs),
    neverSave: [...new Set([...mine.neverSave, ...theirs.neverSave])].sort(),
    emergency: mergeEmergency(mine.emergency, theirs.emergency),
    ...personalOf(mine, theirs),
    retiredRoots,
    ...mergeSecurityPrefs(mine, theirs),
    linked: mergeLinked(mine.linked, theirs.linked),
    passkeys: mergePasskeys(mine.passkeys, theirs.passkeys),
    retiredUnlock: mergeRetiredUnlock(mine.retiredUnlock, theirs.retiredUnlock),
    ...mergeAuditSeen(mine, theirs),
  });
};

const personalOf = (mine: AccountState, theirs: AccountState) => {
  const personalVault = mine.personalVault ?? theirs.personalVault;
  return personalVault ? { personalVault } : {};
};

export const emptyState = (
  rootFingerprint: Uint8Array,
  rootSecretKey?: Uint8Array,
): AccountState => ({
  rootFingerprint,
  ...(rootSecretKey ? { rootSecretKey } : {}),
  bundles: {},
  logs: {},
  versions: {},
  invitations: {},
  invitationNames: {},
  certificates: {},
  policy: 0,
  policyLock: 10,
  neverSave: [],
  emergency: {},
  retiredRoots: [],
  linked: {},
  passkeys: {},
  retiredUnlock: [],
});
