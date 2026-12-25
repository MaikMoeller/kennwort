/** What the entry store shows of its vaults, and whether something is missing from it */
import { type EntryContent, encodeBytes, idKey, type Known } from "@kennwort/core";
import type { Vault } from "../vaults/vaults.ts";
import type { StoredEntry } from "./entries.ts";
import type { VaultState } from "./entry-store.ts";

/**
 * Every version of an entry as the app shows it, made once per load of its vault: each vault that
 * loads and each change gives all entries again, and with thousands of them that holds up the page
 * (#293). The same version is the same object, so what is worked out from it can be kept as well.
 * Nothing here outlives the vault and the version themselves.
 */
const made = new WeakMap<Vault, WeakMap<Known, StoredEntry>>();

const storedOf = (vault: Vault) => {
  const ofVault = made.get(vault) ?? new WeakMap<Known, StoredEntry>();
  made.set(vault, ofVault);
  return (known: Known): StoredEntry => {
    const entry = ofVault.get(known) ?? {
      idText: encodeBytes(known.entryId),
      vaultIdText: vault.idText,
      role: vault.role,
      rotationDue: vault.log.rotationDue,
      version: known.version,
      content: known.content,
    };
    ofVault.set(known, entry);
    return entry;
  };
};

/** The vaults' entries that are not gone and that `keep` takes, as the app shows them */
export const storedIn = (
  states: readonly VaultState[],
  keep: (content: EntryContent) => boolean,
): StoredEntry[] =>
  states.flatMap((state) =>
    [...state.device.known.values()]
      .filter((known) => !known.gone && keep(known.content))
      .map(storedOf(state.vault)),
  );

/** Entries the device refused (P-09) without knowing an older version: none of the lists has them */
const unknownIn = (state: VaultState) =>
  new Set(state.refused.map((r) => idKey(r.entryId)).filter((key) => !state.device.known.has(key)))
    .size;

/** Entries whose newest version the device refused while it holds an older one that is not gone */
const olderIn = (state: VaultState) => {
  const newer = state.refused.flatMap((r) => {
    const known = state.device.known.get(idKey(r.entryId));
    return known && !known.gone && r.version > known.version ? [known] : [];
  });
  return [...new Set(newer)];
};
const inTrash = ({ content }: Known) => content.trashedAt !== undefined;

/**
 * How many entries of each vault an export lacks because this device cannot read them: at all, or
 * since they left the trash, the last it knows of them
 */
const unreadIn = (states: readonly VaultState[]): ReadonlyMap<string, number> =>
  new Map(
    states.map((state) => [
      state.vault.idText,
      unknownIn(state) + olderIn(state).filter(inTrash).length,
    ]),
  );

/** How many entries of each vault an export holds in an older version than the server's (#323) */
const outdatedIn = (states: readonly VaultState[]): ReadonlyMap<string, number> =>
  new Map(
    states.map((state) => [
      state.vault.idText,
      olderIn(state).filter((known) => !inTrash(known)).length,
    ]),
  );

/**
 * Whether a vault holds entries this device does not know: it never answered, or the device refused
 * one (P-09) without knowing an older version of it
 */
export const holdsUnknown = (state: VaultState) => !state.answered || unknownIn(state) > 0;

/** The vaults, by ID, whose entries are not all here: they still load, or never answered (#293) */
const unreadyIn = (states: readonly VaultState[]) =>
  states.flatMap((state) => (state.loading || !state.answered ? [state.vault.idText] : []));

/** What an export has to wait for or to name, as the store knows it at the moment */
export const gapsOf = (states: () => readonly VaultState[]) => ({
  unready: () => unreadyIn(states()),
  unread: () => unreadIn(states()),
  outdated: () => outdatedIn(states()),
});
