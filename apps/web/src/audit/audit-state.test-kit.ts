// The sealed state of an account on the server, and devices that read and write it with the real
// saveState (#184, P-20); only session and server are stand-ins
import { saveState } from "@kennwort/client/session/state-sync.ts";
import { type AccountState, type AuditSeen, emptyState, sealState } from "@kennwort/core";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { auditDeps } from "./audit-wiring.tsx";

const ROOT = new Uint8Array(32).fill(1);
export const stateWith = (auditSeen?: AuditSeen): AccountState => ({
  ...emptyState(ROOT),
  ...(auditSeen ? { auditSeen } : {}),
});

export const settle = (ms = 60) => new Promise((done) => setTimeout(done, ms));

export type Device = ReturnType<ReturnType<typeof account>["device"]>;

/** Account number `n` with `state` on the server */
export const account = (n = 1, state = stateWith()) => {
  const accountId = new Uint8Array(16).fill(n);
  const key = () => new Uint8Array(32).fill(n);
  const stored = { stateCounter: 1, state: sealState(key(), accountId, 1, state) };
  const api = {
    keys: async (): Promise<typeof stored | undefined> => ({ ...stored }),
    writeState: async (_: string, sealed: Uint8Array, counter: number) => {
      if (counter !== stored.stateCounter + 1) return { ok: false, stale: true };
      stored.state = sealed;
      stored.stateCounter = counter;
      return { ok: true };
    },
  };
  return {
    api,
    /** The server serves an older state again */
    replay: (older: AccountState) => {
      stored.stateCounter = 1;
      stored.state = sealState(key(), accountId, 1, older);
    },
    /** A device unlocked with `known`, by default what the server has */
    device: (known = state) => ({
      api,
      h: { accountKey: key(), accountId, token: "t", state: known },
    }),
  };
};

/** What the page gets from the account of the device open now */
export const wired = (box: { now: Device }) => {
  const session = {
    opened: () => box.now.h,
    updateState: async (_: unknown, change: (s: AccountState) => AccountState | undefined) => {
      const { api, h } = box.now;
      const saved = await saveState(api as never, h, change);
      if (saved.ok) h.state = saved.value;
      return saved;
    },
  } as unknown as Session;
  const api = {} as never;
  const { seen, remember, reportMismatch, accept } = auditDeps(
    { api, session },
    {} as VaultStore,
    () => true,
  );
  return { seen, remember, reportMismatch, accept };
};
