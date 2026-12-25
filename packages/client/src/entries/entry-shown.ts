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

/**
 * Whether a vault holds entries this device does not know: it never answered, or the device refused
 * one (P-09) without knowing an older version of it
 */
export const holdsUnknown = (state: VaultState) =>
  !state.answered || state.refused.some((r) => !state.device.known.has(idKey(r.entryId)));

/** The vaults, by ID, whose entries are not all here: they still load, or never answered (#293) */
export const unreadyIn = (states: readonly VaultState[]) =>
  states.flatMap((state) => (state.loading || !state.answered ? [state.vault.idText] : []));
