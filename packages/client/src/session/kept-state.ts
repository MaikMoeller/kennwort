/**
 * The account state a device kept, merged into whatever the server serves (E-07, E-13): a server
 * that plays back an older state cannot throw the device back behind what it has checked. The web
 * app keeps it in its offline copy (apps/web/src/session/offline-unlock.ts), the extension in
 * chrome.storage.local (apps/extension/src/disk-state.ts), the CLI in its config folder
 * (apps/cli/src/state-file.ts); all three merge it the same way.
 */
import { type AccountState, mergeStates, openState, sealState } from "@kennwort/core";
import { overwritten } from "@kennwort/crypto";
import type { KeptState } from "./state-sync.ts";

/**
 * Both states merged, the higher of each. A conflict (another root, bundle or log hash) means the
 * server showed something else than this device checked: the device keeps its own, and the vault
 * checks then refuse what does not fit it (P-06).
 */
export const mergedState = (mine: AccountState, served: AccountState) => {
  const both = mergeStates(mine, served);
  return both.ok ? both.value : mine;
};

type Holder = { accountKey: Uint8Array; accountId: Uint8Array; state: AccountState };

/**
 * The served state with the kept one merged in, sealed again under the higher counter to be kept;
 * a kept state of another account or a damaged one does not open and is replaced. Once the account
 * is locked there is nothing to keep.
 */
export const withKeptState = (
  opened: Holder,
  kept: KeptState | undefined,
  servedCounter: number,
): { state: AccountState; kept: KeptState | undefined } => {
  if (overwritten(opened.accountKey)) return { state: opened.state, kept: undefined };
  const mine = kept && openState(opened.accountKey, opened.accountId, kept.counter, kept.sealed);
  const state = mine?.ok ? mergedState(mine.value, opened.state) : opened.state;
  const counter = Math.max(kept?.counter ?? 0, servedCounter);
  const sealed = sealState(opened.accountKey, opened.accountId, counter, state);
  return { state, kept: { counter, sealed } };
};

/**
 * A state just written, merged with the one kept meanwhile (by another tab, or by the popup and the
 * inline menu), as withKeptState merges: the higher of each, under the higher counter. Keeping it
 * replaced nothing another page saw first. Once the account is locked (AK overwritten) nothing can
 * be merged: the kept one stays as it is, which may hold what this write never saw, and without one
 * nothing is kept (undefined); the server has the written one, and the next unlock merges it.
 */
export const keptWith = (
  holder: Omit<Holder, "state">,
  known: KeptState | undefined,
  written: KeptState,
): KeptState | undefined => {
  if (overwritten(holder.accountKey)) return known;
  if (!known) return written;
  const state = openState(holder.accountKey, holder.accountId, written.counter, written.sealed);
  if (!state.ok) return known;
  return withKeptState({ ...holder, state: state.value }, known, written.counter).kept;
};

type Locks = { request: <T>(name: string, run: () => Promise<T>) => Promise<T> };

/**
 * Runs one page at a time across the tabs or the extension's pages of one origin (Web Locks). Where
 * there are no Web Locks (a test, the CLI), as it comes. A name is not reentrant: never ask for it
 * again inside `run`.
 */
export const exclusively = <T>(name: string, run: () => Promise<T>): Promise<T> => {
  const locks = (globalThis as { navigator?: { locks?: Locks } }).navigator?.locks;
  return locks ? locks.request(name, run) : run();
};

/**
 * Reading, merging and writing the kept state, exclusively: two pages that both read first would
 * each write over the other.
 */
export const keptExclusively = <T>(run: () => Promise<T>): Promise<T> =>
  exclusively("kennwort-kept-state", run);
