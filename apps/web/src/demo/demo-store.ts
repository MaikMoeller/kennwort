/**
 * The demo's server stand-in (K-706, docs/plan.md, Demo without a server): what the real server keeps
 * for one company, held in this tab's memory only and gone with a reload. Like the real server it
 * holds IDs, public keys and ciphertexts; it decides nothing the client relies on, because the
 * client checks every signature and every binding itself (packages/client, P-09).
 */

import type { AuditEvent } from "@kennwort/core";

/** An account as the server knows it: sign-in keys and, once uploaded, the sealed key material */
export type DemoAccount = {
  id: string;
  role: "owner" | "admin" | "member";
  name: string | null;
  accountSalt: string;
  loginPublicKey: string;
  recoveryPublicKey: string | null;
  keys: DemoKeys | undefined;
};

export type DemoKeys = {
  xwingPublicKey: string;
  edPublicKey: string;
  keyBlock: string;
  unlock: { passphrase: string; recovery: string };
  state: string;
  stateCounter: number;
  certificate: Record<string, unknown> | null;
};

/** A wire log entry as the client sent it; only the fields the stand-in reads are named */
export type WireLogEntry = Record<string, unknown> & {
  seq: number;
  epoch: number;
  action: string;
  accountId: string;
};

export type DemoVault = {
  id: string;
  log: WireLogEntry[];
  /** Wrapped vault keys: account → epoch → wrapped key */
  keys: Map<string, Map<number, string>>;
  name: string | null;
  nameEpoch: number | null;
  /** Records as the client sent them, the newest version of each entry */
  records: Map<string, Record<string, unknown> & { version: number }>;
};

export type DemoStore = {
  /** The company's audit log, oldest first */
  audit: AuditEvent[];
  /** `policy` as the client signed it at setup, with the company's name (#178) */
  company: { id: string; rootPublicKey: string; policy: unknown } | undefined;
  accounts: Map<string, DemoAccount>;
  sessions: Map<string, string>;
  challenges: Map<string, { accountId: string; way: "passphrase" | "recovery"; challenge: string }>;
  vaults: Map<string, DemoVault>;
  /** Sealed chunks of attached files, by the file's ID (#195) */
  files: Map<string, Uint8Array<ArrayBuffer>[]>;
  /** Open access requests: vault → account → when */
  requests: Map<string, Map<string, DemoRequest>>;
};

export type VaultRole = "read" | "edit" | "manage";
export type DemoRequest = { requestedAt: number };

export const emptyStore = (): DemoStore => ({
  audit: [],
  company: undefined,
  accounts: new Map(),
  sessions: new Map(),
  challenges: new Map(),
  vaults: new Map(),
  files: new Map(),
  requests: new Map(),
});

/**
 * The accounts the log names as members now: added or created, and not removed since; nobody in a
 * vault a manager deleted
 */
export const membersOfLog = (log: readonly WireLogEntry[]) => {
  const members = new Set<string>();
  for (const entry of log) {
    if (entry.action === "delete") return new Set<string>();
    if (entry.action === "create" || entry.action === "add") members.add(entry.accountId);
    if (entry.action === "remove") members.delete(entry.accountId);
  }
  return members;
};

/** Who was a member when the vault was deleted: they still read its log, the proof of it */
export const membersAtDeletion = (log: readonly WireLogEntry[]) =>
  log.at(-1)?.action === "delete" ? membersOfLog(log.slice(0, -1)) : new Set<string>();
