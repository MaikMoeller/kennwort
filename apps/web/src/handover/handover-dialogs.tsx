/**
 * The two halves of a handover (K-605, handover.ts): in the own company the vault and the
 * customer's company are chosen, in the customer's company the person who takes it over and the
 * role the installer keeps. In between the device switches companies; the contents stay in memory.
 */
import type { Vault } from "@kennwort/client/vaults/vaults.ts";
import { type Certificate, idKey, type MemberView } from "@kennwort/core";
import { Button, Dialog, DialogFooter, Icon, m } from "@kennwort/ui";
import { Building2, User } from "@kennwort/ui/icons";
import { createSignal, For, Show } from "solid-js";
import { alertClass, choiceCardClass } from "../blocks/blocks.tsx";
import { personLabel } from "../members/person-name.ts";
import { customers, type HandoverStep } from "./handover.ts";

const stepText = (step: HandoverStep) =>
  ({
    gone: m.handover_failed_gone(),
    create: m.handover_failed_create(),
    entries: m.handover_failed_entries(),
    left: m.handover_failed_left(),
    customer: m.handover_failed_customer(),
    role: m.handover_failed_role(),
  })[step];

/** In the own company: which company of the account takes the vault */
export const HandoverStart = (props: {
  vault: Vault;
  count: number;
  /** Whether files are attached to its entries: they stay (#195) */
  files: boolean;
  companies: { id: string; name: string }[];
  busy: boolean;
  onStart: (target: string) => void;
  onClose: () => void;
}) => {
  const [chosen, setChosen] = createSignal<string>();
  // Looked up as the list is now: a company that is gone is no longer the choice
  const target = () => props.companies.find((company) => company.id === chosen())?.id;
  const name = () => props.vault.name ?? m.vaults_unnamed();
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={m.handover_title({ name: name() })}
      description={m.handover_intro()}
    >
      <div class="grid gap-3">
        <fieldset class="grid gap-2">
          <legend class="mb-2 text-xs font-medium">{m.handover_target()}</legend>
          <For each={props.companies} keyed={(company) => company.id}>
            {(company) => (
              <label class={choiceCardClass}>
                <input
                  type="radio"
                  name="handover-target"
                  value={company().id}
                  checked={chosen() === company().id}
                  onChange={() => setChosen(company().id)}
                />
                <Icon icon={Building2} class="text-muted-foreground" />
                {company().name}
              </label>
            )}
          </For>
        </fieldset>
        <div class="grid gap-1 rounded-lg bg-accent p-3">
          <p class="text-[13px] font-medium">{m.handover_count({ count: props.count })}</p>
          <p class="text-xs text-muted-foreground">{m.handover_stays()}</p>
          <Show when={props.files}>
            <p class="text-xs">{m.handover_files()}</p>
          </Show>
        </div>
        <DialogFooter>
          <Button onClick={() => props.onClose()}>{m.handover_cancel()}</Button>
          <Button
            variant="primary"
            disabled={!target() || props.busy}
            onClick={() => {
              const chosen = target();
              if (chosen) props.onStart(chosen);
            }}
          >
            {props.busy ? m.companies_switching() : m.handover_next()}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
};

/** In the customer's company: who takes the vault over, and what the installer keeps */
export const HandoverFinish = (props: {
  vaultName: string;
  count: number;
  people: MemberView[] | undefined;
  me: Uint8Array;
  onHandOver: (customer: Certificate) => Promise<HandoverStep | undefined>;
  onCancel: () => void;
}) => {
  const [chosen, setChosen] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal<HandoverStep>();
  const possible = () => customers(props.people ?? [], props.me);
  // Looked up as the list is now: nobody who left takes the vault over, and no replaced certificate
  const customer = () =>
    possible().find((person) => idKey(person.accountId) === chosen())?.certificate;
  const submit = async () => {
    const taker = customer();
    if (!taker) return;
    setBusy(true);
    setFailed(await props.onHandOver(taker));
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={props.onCancel}
      title={m.handover_finish_title({ name: props.vaultName })}
      description={m.handover_finish_intro({ count: props.count })}
    >
      <div class="grid gap-3">
        <Show
          when={possible().length > 0}
          fallback={
            <p class="text-[13px] text-muted-foreground">
              {props.people ? m.handover_no_customer() : m.vaults_loading()}
            </p>
          }
        >
          <fieldset class="grid gap-2">
            <legend class="mb-2 text-xs font-medium">{m.handover_customer()}</legend>
            <For each={possible()} keyed={(person) => idKey(person.accountId)}>
              {(person) => (
                <label class={choiceCardClass}>
                  <input
                    type="radio"
                    name="handover-customer"
                    checked={chosen() === idKey(person().accountId)}
                    onChange={() => setChosen(idKey(person().accountId))}
                  />
                  <Icon icon={User} class="text-muted-foreground" />
                  {personLabel(person()) ?? m.members_unnamed()}
                </label>
              )}
            </For>
          </fieldset>
          <div class="grid gap-1 rounded-lg bg-accent p-3">
            <p class="text-[13px] font-medium">{m.handover_keep()}</p>
            <p class="text-xs text-muted-foreground">{m.handover_customer_decides()}</p>
          </div>
        </Show>
        <Show when={failed()}>
          {(step) => (
            <p role="alert" class={alertClass}>
              {stepText(step())}
            </p>
          )}
        </Show>
        <DialogFooter>
          <Button disabled={busy()} onClick={() => props.onCancel()}>
            {m.handover_cancel()}
          </Button>
          <Button variant="primary" disabled={!customer() || busy()} onClick={() => void submit()}>
            {busy() ? m.working() : m.handover_submit()}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
};
