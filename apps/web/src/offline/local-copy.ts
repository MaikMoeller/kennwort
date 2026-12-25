/**
 * The device's offline copy (K-308 part b, docs/sicherheitsdesign.md P-22): what the app needs to
 * unlock and read without the server, and only what is ciphertext or the server holds anyway.
 *
 * - The account (`keys`): wrapped AK, key block and account state as the server serves them, and
 *   the account state this device saw last (`state`, sealed under AK). The session writes both
 *   once it has opened them (session/offline-unlock.ts).
 * - The server's answers the vaults are read from (`read:<path>`, copy-fetch.ts).
 * - Per vault the records of its entries (`records:<vault>`): only those that passed the checks of
 *   P-09, the highest version per entry, which the next pull checks the server against (E-13, E-15).
 *   An empty list is a vault that answered without entries; no key, one that never answered.
 *
 * Nothing unlocked goes in: no AK, no key, no passphrase, no plaintext of an entry.
 */

import { keptExclusively } from "@kennwort/client/session/kept-state.ts";
import type { KeptState } from "@kennwort/client/session/state-sync.ts";
import {
  bytes,
  type EntryRecord,
  encodeBytes,
  idKey,
  inTurns,
  inVersionOrder,
  isTombstone,
  parsedRecords,
  recordToWire,
  type Stored,
  StoredWire,
} from "@kennwort/core";
import { createCopyFetch, isObject, parseJson } from "./copy-fetch.ts";
import { createCopyScope } from "./copy-scope.ts";
import type { KeyValue } from "./key-value.ts";

/** The account state as this device kept it (state-sync.ts in packages/client, shared) */
export type { KeptState };

const storedToWire = (stored: Stored) => ({
  accountId: encodeBytes(stored.accountId),
  accountSalt: encodeBytes(stored.accountSalt),
  keyBlock: encodeBytes(stored.keyBlock),
  state: encodeBytes(stored.state),
  stateCounter: stored.stateCounter,
  unlock: {
    passphrase: encodeBytes(stored.unlock.passphrase),
    recovery: encodeBytes(stored.unlock.recovery),
  },
});

const parseKept = (text: string | undefined): KeptState | undefined => {
  const parsed = parseJson(text);
  if (!isObject(parsed)) return undefined;
  const { counter } = parsed;
  const sealed = bytes().safeParse(parsed.sealed);
  return typeof counter === "number" && Number.isInteger(counter) && counter >= 0 && sealed.success
    ? { counter, sealed: sealed.data }
    : undefined;
};

/**
 * The kept records with every offered one that replaces what is kept and passes the check, or
 * undefined when none does. In turns, as every load of a large vault (#293)
 */
const withOffered = async (
  kept: EntryRecord[],
  offered: EntryRecord[],
  check: (record: EntryRecord) => boolean,
) => {
  const records = new Map(kept.map((r) => [idKey(r.entryId), r]));
  const taken: EntryRecord[] = [];
  // By version, as in pull: an older epoch's newer version comes after the newer epoch's
  await inTurns(inVersionOrder(offered), (record) => {
    const known = records.get(idKey(record.entryId));
    // An entry's epoch never goes back, as in pull (P-11): a newer version of an older epoch
    // was written by someone the server kept from the rotation
    const replaces = !known || (known.version < record.version && known.epoch <= record.epoch);
    // Nor does an entry follow a tombstone, as in pull (P-09): the copy would forget the
    // deletion and the next start take the entry a server plays back above it
    const revives = known !== undefined && isTombstone(known) && !isTombstone(record);
    if (!replaces || revives || !check(record)) return;
    records.set(idKey(record.entryId), record);
    taken.push(record);
  });
  return taken.length > 0 ? [...records.values()] : undefined;
};

const recordsText = async (records: EntryRecord[]) => {
  const wire: unknown[] = [];
  await inTurns(records, (record) => wire.push(recordToWire(record)));
  return JSON.stringify(wire);
};

/** The account's ciphertexts, for the session to unlock with when the server does not answer */
const accountPart = (store: KeyValue, scope: ReturnType<typeof createCopyScope>) => {
  const keptState = async () => parseKept(await store.get("state"));
  return {
    /** The ciphertexts to unlock with, with the account state this device kept last */
    keys: (id: string) =>
      scope.forAccount(
        id,
        async (): Promise<Stored | undefined> => {
          const parsed = StoredWire.safeParse(parseJson(await store.get("keys")));
          if (!parsed.success) return undefined;
          const state = await keptState();
          return state
            ? { ...parsed.data, state: state.sealed, stateCounter: state.counter }
            : parsed.data;
        },
        undefined,
      ),
    keepKeys: (id: string, stored: Stored) =>
      scope.forAccount<void>(
        id,
        async () => void (await scope.write("keys", JSON.stringify(storedToWire(stored)))),
        undefined,
      ),
    state: (id: string) => scope.forAccount(id, keptState, undefined),
    /**
     * Keeps what `merged` makes of the kept state (packages/client, keptWith: the higher of each,
     * under the higher counter), one tab at a time: an unlock whose keeping ends after a newer
     * write, a server that serves an older state, or another tab that kept meanwhile cannot take
     * back what this device saw (E-07)
     */
    keepState: (id: string, merged: (known: KeptState | undefined) => KeptState | undefined) =>
      scope.forAccount(
        id,
        () =>
          keptExclusively(async () => {
            const kept = merged(await keptState());
            if (!kept) return;
            await scope.write(
              "state",
              JSON.stringify({ counter: kept.counter, sealed: encodeBytes(kept.sealed) }),
            );
          }),
        undefined,
      ),
  };
};

/** The checked records of each vault's entries */
const recordsPart = (store: KeyValue, scope: ReturnType<typeof createCopyScope>) => {
  /** Deleted for good: a load that began before may still bring their records (#293) */
  const deleted = new Set<string>();
  return {
    /** The records kept for a vault, to be checked like any the server sends */
    records: (vaultIdText: string) =>
      scope.forCurrent(
        async () => parsedRecords(parseJson(await store.get(`records:${vaultIdText}`))),
        [] as EntryRecord[],
      ),
    /** Whether anything was kept of the vault, if only that it has no entries */
    answered: (vaultIdText: string) =>
      scope.forCurrent(
        async () => Array.isArray(parseJson(await store.get(`records:${vaultIdText}`))),
        false,
      ),
    /**
     * Keeps each record that is newer than the kept one of its entry, in no older epoch, no entry
     * above a tombstone, and passes the check: the check is P-09's, so a record the device refused
     * never becomes what it checks against. An answer without records is kept as an empty list. Only
     * for the account whose records they are: it may have locked and another one opened meanwhile
     */
    keepRecords: (
      accountIdText: string,
      vaultIdText: string,
      records: EntryRecord[],
      check: (r: EntryRecord) => boolean,
    ) =>
      scope.forAccount(
        accountIdText,
        async () => {
          const key = `records:${vaultIdText}`;
          for (;;) {
            const text = await store.get(key);
            const kept = await withOffered(await parsedRecords(parseJson(text)), records, check);
            if (!kept && (text !== undefined || records.length > 0)) return;
            const next = await recordsText(kept ?? []);
            if (deleted.has(vaultIdText)) return;
            if (await scope.write(key, next, { [key]: text })) return;
            // Another tab kept newer records meanwhile: then on top of those. Otherwise the copy
            // is another account's by now, or the device keeps nothing more
            if (!(await scope.holds(accountIdText)) || (await store.get(key)) === text) return;
          }
        },
        undefined,
      ),
    /**
     * A vault a manager deleted (issue #177), by the checked log that ends with the deletion: its
     * records and the kept answer with its wrapped keys go from this device too. The log stays, as
     * the server serves it: the proof of the deletion
     */
    forgetVault: (accountIdText: string, vaultIdText: string) =>
      scope.forAccount(
        accountIdText,
        async () => {
          deleted.add(vaultIdText);
          await scope.write(`records:${vaultIdText}`, "[]");
          await scope.write(`read:/api/vaults/${vaultIdText}/keys`, JSON.stringify({ keys: [] }));
        },
        undefined,
      ),
  };
};

export const createLocalCopy = (store: KeyValue, now: () => number = Date.now) => {
  const scope = createCopyScope(store, now);
  const { reachable, fetch } = createCopyFetch(store, scope);
  return {
    reachable,
    /** When this device last had the vault list from the server, in milliseconds */
    syncedAt: scope.syncedAt,
    fetch,
    useAccount: scope.useAccount,
    forget: scope.forget,
    settled: scope.settled,
    suspend: scope.suspend,
    ...accountPart(store, scope),
    ...recordsPart(store, scope),
  };
};

export type LocalCopy = ReturnType<typeof createLocalCopy>;
