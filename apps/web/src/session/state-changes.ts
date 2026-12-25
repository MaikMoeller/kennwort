/**
 * What changes the open account's state without opening it anew: the state written back
 * (state-sync.ts) and the account after a new passphrase (issue #185).
 */
import type { PassphraseDone } from "@kennwort/client/account/passphrase.ts";
import type { AccountApi } from "@kennwort/client/session/api.ts";
import type { MembersApi } from "@kennwort/client/session/members-api.ts";
import type { Opened, UpdateState } from "@kennwort/client/session/open-account.ts";
import { type AccountState, encodeBytes, mergeStates } from "@kennwort/core";
import { type AccountCopy, keepAccount, keepFromServer } from "./offline-unlock.ts";

/** Whether the state names a newer certificate of some account than this device knew */
const hasNewerCertificate = (state: AccountState, known: AccountState | undefined) =>
  Object.entries(state.certificates).some(([id, at]) => at > (known?.certificates[id] ?? 0));

/**
 * The state written back, and the offline copy after what another device of the account did while
 * this one was open:
 *
 * - A state that names a box of AK this device did not know as replaced means the passphrase changed
 *   there (issue #185): the copy still holds that box, which the state kept beside it now refuses, so
 *   no passphrase would open the copy. The account's ciphertexts are fetched and kept anew; from then
 *   on the copy opens with the new passphrase only.
 * - A state that names a newer certificate than this device knew (P-07, #247): the member list in the
 *   copy still holds the earlier one, which the state now refuses, so no vault with that member would
 *   open offline. The list is fetched anew; the copy keeps it on its way (copy-fetch.ts).
 */
export const followingOtherDevices =
  (
    api: Pick<AccountApi, "keys"> & Pick<MembersApi, "members">,
    copy: AccountCopy | undefined,
    opened: () => Opened | undefined,
    updateState: UpdateState,
  ): UpdateState =>
  async (stateApi, change, options) => {
    const known = opened()?.state;
    const saved = await updateState(stateApi, change, options);
    const latest = opened();
    if (!saved.ok || !latest || !copy) return saved;
    if (saved.value.retiredUnlock.length > (known?.retiredUnlock.length ?? 0))
      await keepFromServer(api, copy, latest);
    if (hasNewerCertificate(saved.value, known)) await api.members(latest.token);
    return saved;
  };

/**
 * The account after its passphrase changed (issue #185), with the same AK and session: its state
 * names the replaced box, and the offline copy gets the new box, so the old passphrase opens it no
 * more. That state was merged with the server's too, so the member list follows it as above. Locked
 * or another account on screen meanwhile: the next unlock fetches both.
 */
const openChanged =
  (
    api: Pick<MembersApi, "members">,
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
    if (copy && hasNewerCertificate(value.state, latest.state)) await api.members(value.token);
  };

export const stateChanges = (
  api: Pick<MembersApi, "members">,
  copy: AccountCopy | undefined,
  opened: () => Opened | undefined,
  setOpened: (value: Opened) => void,
  updateState: UpdateState,
) => ({
  /** Changes the account state and writes it back merged with the server's (state-sync.ts) */
  updateState,
  /** After a new passphrase (issue #185) */
  passphraseChanged: openChanged(api, copy, opened, setOpened),
});
