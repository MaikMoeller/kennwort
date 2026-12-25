/**
 * The vaults someone may open, asked right after an owner or admin confirmed them (#326): one role
 * for each vault, nothing chosen beforehand, and it can be skipped. It gives access the same way as
 * Team → Tresore (addToVault, P-06), to the certificate the newest checked list has, so nobody gets
 * a key whose certificate this device did not check.
 */
import { personalVaultId, type Vault, type VaultDeps } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, idKey, type VaultRole } from "@kennwort/core";
import { Button, Dialog, getLocale, m } from "@kennwort/ui";
import { createSignal, For, flush, Show } from "solid-js";
import { Choice } from "../entries/choice.tsx";
import type { Session } from "../session/session.ts";
import { addToVault, certificateNow, mayManage } from "../vaults/vault-members.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { roleText } from "../vaults/vault-text.ts";
import { personLabel } from "./person-name.ts";

/** What the members page needs of the vaults to offer them */
export type OfferedVaults = { api: VaultDeps; store: VaultStore };

/**
 * The vaults this account can give the person now: it manages them, the person is not in yet, no
 * key waits for its rotation, and never the account's own personal vault
 */
export const givable = (
  vaults: readonly Vault[],
  personal: string | undefined,
  accountId: Uint8Array,
) =>
  vaults.filter(
    (vault) =>
      mayManage(vault) &&
      vault.idText !== personal &&
      !vault.log.rotationDue &&
      !vault.log.members.has(idKey(accountId)),
  );

type Offer = { accountId: Uint8Array; name: string; vaults: Vault[] };
type Chosen = Record<string, VaultRole>;

export const createVaultOffer = (deps: {
  session: Session;
  vaults?: OfferedVaults | undefined;
}) => {
  const [offer, setOffer] = createSignal<Offer>();
  const [chosen, setChosen] = createSignal<Chosen>({});
  const [failed, setFailed] = createSignal<Vault[]>([]);
  const [busy, setBusy] = createSignal(false);
  const ready = () => {
    const shown = deps.vaults?.store.shown();
    return shown?.state === "ready" ? shown : undefined;
  };
  const givableNow = (accountId: Uint8Array) => {
    const opened = deps.session.opened();
    const personal = opened ? encodeBytes(personalVaultId(opened)) : undefined;
    return givable(ready()?.vaults ?? [], personal, accountId);
  };
  const close = () => setOffer(undefined);
  /** Loads the people anew first: only then the certificate just signed is among them */
  const ask = async (accountId: Uint8Array) => {
    await deps.vaults?.store.reload();
    const people = ready()?.people ?? [];
    const person = people.find((view) => idKey(view.accountId) === idKey(accountId));
    const vaults = givableNow(accountId);
    if (!person || !certificateNow(people, accountId).ok || vaults.length === 0) return;
    setChosen({});
    setFailed([]);
    setOffer({ accountId, name: personLabel(person) ?? m.members_unnamed(), vaults });
  };
  const choose = (idText: string, role: VaultRole | undefined) =>
    setChosen(({ [idText]: _, ...rest }) => (role ? { ...rest, [idText]: role } : rest));
  /** One vault, as Team → Tresore gives it; whether it worked */
  const giveOne = async (
    api: VaultDeps,
    accountId: Uint8Array,
    idText: string,
    role: VaultRole,
  ) => {
    const person = certificateNow(ready()?.people ?? [], accountId);
    const vault = givableNow(accountId).find((v) => v.idText === idText);
    return (
      person.ok &&
      vault !== undefined &&
      (await addToVault(api, deps.session, vault, person.value, role)).ok
    );
  };
  /** Gives what is chosen; the vaults that failed stay in the dialog, with their role */
  const give = async () => {
    const current = offer();
    if (!current || !deps.vaults) return;
    setBusy(true);
    const missing = new Set<string>();
    for (const [idText, role] of Object.entries(chosen()))
      if (!(await giveOne(deps.vaults.api, current.accountId, idText, role))) missing.add(idText);
    await deps.vaults.store.reload();
    setBusy(false);
    // An answer that got lost on the way: the vault's log says the person is in after all
    for (const vault of ready()?.vaults ?? [])
      if (vault.log.members.has(idKey(current.accountId))) missing.delete(vault.idText);
    if (missing.size === 0) return close();
    const left = current.vaults.filter((vault) => missing.has(vault.idText));
    setFailed(left);
    setChosen((all) => Object.fromEntries(Object.entries(all).filter(([id]) => missing.has(id))));
    setOffer({ ...current, vaults: left });
  };
  return { offer, chosen, choose, failed, busy, ask, give, close };
};

const vaultName = (vault: Vault) => vault.name ?? m.vaults_unnamed();

const roles = (): { value: VaultRole | "none"; label: string }[] => [
  { value: "none", label: m.vault_offer_none() },
  ...(["read", "edit", "manage"] as const).map((role) => ({ value: role, label: roleText(role) })),
];

export const VaultOffer = (props: { offering: ReturnType<typeof createVaultOffer> }) => {
  const [shown, setShown] = createSignal(true);
  const coming = { back: false };
  /** Esc has closed the dialog already: while it gives it comes back, to say what became of it */
  const closed = () => {
    if (coming.back) return;
    if (!props.offering.busy()) return props.offering.close();
    coming.back = true;
    setShown(false);
    flush();
    coming.back = false;
    setShown(true);
  };
  return (
    <Show when={props.offering.offer()}>
      {(offer) => (
        <Dialog
          open={shown()}
          onClose={closed}
          title={m.vault_offer_title({ name: offer().name })}
          description={m.vault_offer_text({ name: offer().name })}
          footer={
            <>
              <Button disabled={props.offering.busy()} onClick={() => props.offering.close()}>
                {m.vault_offer_skip()}
              </Button>
              <Button
                variant="primary"
                disabled={
                  props.offering.busy() || Object.keys(props.offering.chosen()).length === 0
                }
                onClick={() => void props.offering.give()}
              >
                {props.offering.busy() ? m.working() : m.vault_offer_submit()}
              </Button>
            </>
          }
        >
          <Show when={props.offering.failed().length > 0}>
            <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-danger">
              {m.vault_offer_failed({
                vaults: new Intl.ListFormat(getLocale()).format(
                  props.offering.failed().map(vaultName),
                ),
              })}
            </p>
          </Show>
          <For each={offer().vaults} keyed={(vault) => vault.idText}>
            {(vault) => (
              <Choice
                label={vaultName(vault())}
                value={props.offering.chosen()[vault().idText] ?? "none"}
                options={roles()}
                disabled={props.offering.busy()}
                onChange={(value) =>
                  props.offering.choose(
                    vault().idText,
                    value === "none" ? undefined : (value as VaultRole),
                  )
                }
              />
            )}
          </For>
        </Dialog>
      )}
    </Show>
  );
};
