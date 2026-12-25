/**
 * Pulling a vault anew while the app is open (P-21): the account's live channel names a vault that
 * has a new version, and the device pulls and checks it as at every load. Changes that come in a
 * burst (an import or a rotation writes every entry) are a few pulls, not one for each: every pull
 * brings and checks the whole vault (issue #339).
 */
import { encodeBytes, type Pulled } from "@kennwort/core";
import type { ServerFor, VaultState } from "./entry-store.ts";

type Deps = {
  states: () => readonly VaultState[];
  current: (vaultIdText: string) => VaultState | undefined;
  pullNow: (state: VaultState) => Promise<Pulled | undefined>;
};

export const entryLive = ({ states, current, pullNow }: Deps) => {
  const running = new Map<string, Promise<void>>();
  /** The vaults a change came in for while their pull ran: one more pull follows */
  const again = new Set<string>();
  const pullOne = (vaultIdText: string): Promise<void> => {
    const now = running.get(vaultIdText);
    if (now) {
      again.add(vaultIdText);
      return now;
    }
    const pulls = async () => {
      do {
        again.delete(vaultIdText);
        const state = current(vaultIdText);
        if (state) await pullNow(state);
      } while (again.has(vaultIdText));
      running.delete(vaultIdText);
    };
    // Started a tick later, so it is in the map before it can take itself out again
    const done = Promise.resolve().then(pulls);
    running.set(vaultIdText, done);
    return done;
  };
  return {
    /** Pulls one vault anew, or every vault without an ID; a vault this device has not, not at all */
    pullVault: async (vaultIdText?: string): Promise<void> => {
      const ids = vaultIdText === undefined ? states().map((s) => s.vault.idText) : [vaultIdText];
      await Promise.all(ids.map(pullOne));
    },
  };
};

/** A change this long after the vault's last one comes alone */
const ALONE_MS = 5_000;
/** A burst is over after a pause this long; an import pauses to pull between its batches (run.ts) */
const QUIET_MS = 2_000;
/** In a burst that goes on and on, the device is never further behind than this */
const LONGEST_MS = 10_000;

/**
 * What the live channel names, handed on to `pullVault`: a change that comes alone at once, those
 * that follow it closely together once they pause. The last one is always followed by a pull, so
 * none is missed. Without an ID (the channel came back) every vault, at once.
 */
export const gatherChanges = (pullVault: (vaultIdText?: string) => Promise<void>) => {
  const last = new Map<string, number>();
  const waiting = new Map<string, { since: number; timer: ReturnType<typeof setTimeout> }>();
  return (vaultIdText?: string): void => {
    if (vaultIdText === undefined) return void pullVault();
    const now = Date.now();
    const alone = now - (last.get(vaultIdText) ?? Number.NEGATIVE_INFINITY) >= ALONE_MS;
    last.set(vaultIdText, now);
    const held = waiting.get(vaultIdText);
    if (alone && !held) return void pullVault(vaultIdText);
    clearTimeout(held?.timer);
    const since = held?.since ?? now;
    const timer = setTimeout(
      () => {
        waiting.delete(vaultIdText);
        void pullVault(vaultIdText);
      },
      Math.min(QUIET_MS, since + LONGEST_MS - now),
    );
    waiting.set(vaultIdText, { since, timer });
  };
};

/**
 * The server, naming a vault as changed after a write to it that got no answer: the server may have
 * stored it all the same, and its live channel tells every session but the one that wrote.
 */
export const namingLost =
  (serverFor: ServerFor, changed: (vaultIdText: string) => void): ServerFor =>
  (token, vaultId, signal) => {
    const server = serverFor(token, vaultId, signal);
    return {
      ...server,
      push: async (record, attachments) => {
        try {
          return await server.push(record, attachments);
        } catch (error) {
          changed(encodeBytes(vaultId));
          throw error;
        }
      },
    };
  };
