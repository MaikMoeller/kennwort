/** What the entry store shows of its vaults, and whether something is missing from it */
import { type EntryContent, encodeBytes, idKey } from "@kennwort/core";
import type { StoredEntry } from "./entries.ts";
import type { VaultState } from "./entry-store.ts";

/** The vaults' entries that are not gone and that `keep` takes, as the app shows them */
export const storedIn = (
  states: readonly VaultState[],
  keep: (content: EntryContent) => boolean,
): StoredEntry[] =>
  states.flatMap((state) =>
    [...state.device.known.values()]
      .filter((known) => !known.gone && keep(known.content))
      .map((known) => ({
        idText: encodeBytes(known.entryId),
        vaultIdText: state.vault.idText,
        role: state.vault.role,
        rotationDue: state.vault.log.rotationDue,
        version: known.version,
        content: known.content,
      })),
  );

/**
 * Whether a vault holds entries this device does not know: it never answered, or the device refused
 * one (P-09) without knowing an older version of it
 */
export const holdsUnknown = (state: VaultState) =>
  !state.answered || state.refused.some((r) => !state.device.known.has(idKey(r.entryId)));
