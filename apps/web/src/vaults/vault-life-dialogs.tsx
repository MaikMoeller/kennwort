/**
 * Dialogs to rename and to delete a vault (issue #177, Team → Vaults). Deleting is for good and for
 * everyone: an alertdialog that names how many entries and people it concerns, with the focus on
 * Cancel and the delete button dead until the vault's name is typed.
 */
import { cleanName, confirmsName, type LifeError } from "@kennwort/client/vaults/vault-life.ts";
import { Button, Dialog, DialogFooter, Input, m, verbatim } from "@kennwort/ui";
import { createEffect, createSignal, Show, untrack } from "solid-js";

const alertClass = "rounded-lg border border-danger px-3 py-2 text-[13px] text-danger";

const errorText = (error: LifeError) => {
  if (error === "bad-name") return m.vault_rename_bad_name();
  if (error === "rotation-due") return m.vault_rename_rotation_due();
  if (error === "stale") return m.vault_members_stale();
  if (error === "personal") return m.vault_delete_personal_hint();
  return m.vault_members_failed();
};

export const RenameVaultDialog = (props: {
  open: boolean;
  name: string;
  busy: boolean;
  error: LifeError | undefined;
  onClose: () => void;
  onRename: (name: string) => void;
}) => {
  const [name, setName] = createSignal("");
  createEffect(
    () => props.open,
    (open) => {
      // Only as it opens: a reload, or a rename elsewhere, leaves what was typed
      if (open) setName(untrack(() => props.name));
    },
  );
  const changed = () => {
    const text = cleanName(name());
    return text !== undefined && text !== props.name;
  };
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (changed()) props.onRename(name());
  };
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      size="sm"
      title={m.vault_rename_title()}
      description={m.vault_rename_desc()}
    >
      <form class="grid gap-3" onSubmit={submit}>
        <Input
          label={m.vaults_create_name()}
          value={name()}
          maxlength={100}
          required
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <Show when={props.error}>
          {(error) => (
            <p class={alertClass} role="alert">
              {errorText(error())}
            </p>
          )}
        </Show>
        <DialogFooter>
          <Button disabled={props.busy} onClick={() => props.onClose()}>
            {m.ui_cancel()}
          </Button>
          <Button type="submit" variant="primary" disabled={props.busy || !changed()}>
            {m.vault_rename_confirm()}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};

/** What goes with the vault: its entries, everyone's access, and where the deletion is recorded */
const DeletionFacts = (props: { entryCount: number; peopleCount: number }) => (
  <ul class="flex list-disc flex-col gap-1.5 pl-4.5 text-[13px] text-muted-foreground">
    <li>
      {props.entryCount === 1
        ? m.vault_delete_entries_one()
        : m.vault_delete_entries_many({ count: String(props.entryCount) })}
    </li>
    <li>
      {props.peopleCount === 1
        ? m.vault_delete_people_one()
        : m.vault_delete_people_many({ count: String(props.peopleCount) })}
    </li>
    <li>{m.vault_delete_audit()}</li>
  </ul>
);

export const DeleteVaultDialog = (props: {
  open: boolean;
  name: string;
  entryCount: number;
  peopleCount: number;
  busy: boolean;
  error: LifeError | undefined;
  onClose: () => void;
  onDelete: (typed: string) => void;
}) => {
  const [typed, setTyped] = createSignal("");
  const refs: { cancel?: HTMLButtonElement } = {};
  createEffect(
    () => props.open,
    (open) => {
      setTyped("");
      if (open) queueMicrotask(() => refs.cancel?.focus());
    },
  );
  const confirmed = () => confirmsName(typed(), props.name);
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (confirmed()) props.onDelete(typed());
  };
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      role="alertdialog"
      variant="destructive"
      size="sm"
      title={m.vault_delete_title({ vault: props.name })}
      description={m.vault_delete_desc()}
    >
      <form class="grid gap-3" onSubmit={submit}>
        <DeletionFacts entryCount={props.entryCount} peopleCount={props.peopleCount} />
        <Input
          label={m.vault_delete_type_label({ vault: props.name })}
          value={typed()}
          autocomplete="off"
          {...verbatim}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
        <Show when={props.error}>
          {(error) => (
            <p class={alertClass} role="alert">
              {errorText(error())}
            </p>
          )}
        </Show>
        <DialogFooter>
          <Button
            ref={(el) => {
              refs.cancel = el;
            }}
            disabled={props.busy}
            onClick={() => props.onClose()}
          >
            {m.ui_cancel()}
          </Button>
          <Button type="submit" variant="danger" disabled={props.busy || !confirmed()}>
            {m.vault_delete_confirm()}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
