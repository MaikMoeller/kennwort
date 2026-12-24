/**
 * What changes the open account's state without opening it anew: the state written back
 * (state-sync.ts) and the account after a new passphrase (issue #185).
 */
import type { PassphraseDone } from "@kennwort/client/account/passphrase.ts";
import type { AccountApi } from "@kennwort/client/session/api.ts";
import type { Opened, UpdateState } from "@kennwort/client/session/open-account.ts";
import { encodeBytes, mergeStates } from "@kennwort/core";
import { type AccountCopy, keepAccount, keepFromServer } from "./offline-unlock.ts";

/**
 * The state written back, and the offline copy after it. A state that names a box of AK this
 * device did not know as replaced means the passphrase changed on another device while this one
 * was open (issue #185): the copy still holds that box, which the state kept beside it now
 * refuses, so no passphrase would open the copy. The account's ciphertexts are fetched and kept
 * anew; from then on the copy opens with the new passphrase only.
 */
export const followingPassphrase =
  (
    api: Pick<AccountApi, "keys">,
    copy: AccountCopy | undefined,
    opened: () => Opened | undefined,
    updateState: UpdateState,
  ): UpdateState =>
  async (stateApi, change, options) => {
    const known = opened()?.state.retiredUnlock.length ?? 0;
    const saved = await updateState(stateApi, change, options);
    const latest = opened();
    if (saved.ok && latest && saved.value.retiredUnlock.length > known)
      await keepFromServer(api, copy, latest);
    return saved;
  };

/**
 * The account after its passphrase changed (issue #185), with the same AK and session: its state
 * names the replaced box, and the offline copy gets the new box, so the old passphrase opens it no
 * more. Locked or another account on screen meanwhile: the next unlock fetches both.
 */
const openChanged =
  (
    copy: AccountCopy | undefined,
    opened: () => Opened | undefined,
    setOpened: (value: Opened) => void,
  ) =>
  async ({ opened: next, stored }: PassphraseDone) => {
    const latest = opened();
    if (!latest || encodeBytes(latest.accountId) !== encodeBytes(next.accountId)) return;
    const merged = mergeStates(latest.state, next.state);
    const value = { ...latest, state: merged.ok ? merged.value : next.state };
    setOpened(value);
    await keepAccount(copy, stored, value);
  };

export const stateChanges = (
  copy: AccountCopy | undefined,
  opened: () => Opened | undefined,
  setOpened: (value: Opened) => void,
  updateState: UpdateState,
) => ({
  /** Changes the account state and writes it back merged with the server's (state-sync.ts) */
  updateState,
  /** After a new passphrase (issue #185) */
  passphraseChanged: openChanged(copy, opened, setOpened),
});
