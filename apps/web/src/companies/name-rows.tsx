/**
 * Einstellungen: the company's name and the own one (#178). The company's stands in the policy, so
 * only an owner with the root key changes it (F-07 v2, P-07); the own one stands in the certificate,
 * so an owner or admin changes it and a member reads who can (#190). Both rows show only what the
 * root signed, or say that it did not.
 */
import { type CompanyNameError, saveCompanyName } from "@kennwort/client/policy/policy.ts";
import { MEMBER_NAME_LENGTH, type MemberView } from "@kennwort/core";
import { Button, Dialog, DialogFooter, Input, m } from "@kennwort/ui";
import { useQueryClient } from "@tanstack/solid-query";
import { createSignal, Show, untrack } from "solid-js";
import { alertClass } from "../blocks/blocks.tsx";
import type { NameRows } from "../frame/settings-page.tsx";
import { Row } from "../frame/settings-row.tsx";
import type { MemberExits } from "../members/member-exit.tsx";
import { type MembersDeps, mayChangeRoles } from "../members/members.ts";
import { createNaming, Naming } from "../members/name-dialog.tsx";
import { mayName } from "../members/naming.ts";
import type { createOwnStatus } from "../members/own-status.ts";
import { queryKeys } from "../queries.ts";
import type { Session } from "../session/session.ts";
import { companyName } from "./company-name.ts";

type RowProps = {
  session: Session;
  api: MembersDeps;
  own: Pick<ReturnType<typeof createOwnStatus>, "me" | "name" | "people">;
  exits: MemberExits;
};

/** A name and, for whoever may sign another one, the button for it */
const NameRow = (props: {
  label: string;
  help: string;
  name: string;
  change: string;
  onChange: (() => void) | undefined;
}) => (
  <Row label={props.label} help={props.help}>
    {/* One item of the row: on a phone the name and its button wrap together */}
    <div class="flex min-w-0 items-center gap-3 max-md:w-full max-md:justify-between">
      <span class="min-w-0 wrap-anywhere">{props.name}</span>
      <Show when={props.onChange}>
        <Button class="h-11 md:h-8" aria-label={props.change} onClick={() => props.onChange?.()}>
          {m.settings_name_change_button()}
        </Button>
      </Show>
    </div>
  </Row>
);

const CompanyNameDialog = (props: {
  name: string;
  save: (typed: string) => Promise<CompanyNameError | undefined>;
  onClose: () => void;
}) => {
  // The start is read once: the dialog is made anew each time it opens
  const [typed, setTyped] = createSignal(untrack(() => props.name));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<CompanyNameError>();
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    const failed = await props.save(typed());
    setBusy(false);
    if (failed) setError(failed);
    else props.onClose();
  };
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={m.settings_company_name_change()}
      description={m.settings_company_name_text()}
    >
      <form class="grid gap-4" onSubmit={submit}>
        <Input
          label={m.setup_company()}
          value={typed()}
          maxlength={MEMBER_NAME_LENGTH}
          required
          autocomplete="organization"
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
        <Show when={error()}>
          <p role="alert" class={alertClass}>
            {error() === "bad-name" ? m.members_name_invalid() : m.settings_company_name_failed()}
          </p>
        </Show>
        <DialogFooter>
          <Button onClick={() => props.onClose()}>{m.ui_cancel()}</Button>
          <Button type="submit" variant="primary" disabled={busy() || typed().trim() === ""}>
            {busy() ? m.working() : m.policy_save()}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};

const CompanyNameRow = (props: RowProps) => {
  const client = useQueryClient();
  const [open, setOpen] = createSignal(false);
  const mayChange = () => {
    const opened = props.session.opened();
    return opened !== undefined && mayChangeRoles(opened, props.own.me());
  };
  const save = async (typed: string) => {
    const done = await saveCompanyName(props.api, props.session, typed);
    // The members page shows the same policy
    await client.invalidateQueries({ queryKey: queryKeys.policy });
    return done.ok ? undefined : done.error;
  };
  return (
    <>
      <NameRow
        label={m.setup_company()}
        help={
          // Who may change it is known once the members loaded; until then the row claims nothing
          props.own.me() === undefined
            ? m.setup_company_hint()
            : mayChange()
              ? m.settings_company_name_help()
              : m.settings_company_name_help_member()
        }
        name={companyName(props.session)}
        change={m.settings_company_name_change()}
        onChange={mayChange() ? () => setOpen(true) : undefined}
      />
      <Show when={open()}>
        <CompanyNameDialog
          name={props.session.opened()?.state.companyName ?? ""}
          save={save}
          onClose={() => setOpen(false)}
        />
      </Show>
    </>
  );
};

const OwnNameRow = (props: RowProps) => {
  const client = useQueryClient();
  const naming = createNaming(props, () =>
    client.invalidateQueries({ queryKey: queryKeys.members }),
  );
  /** The own row of the list, once this account may sign a name into it */
  const changeable = (): MemberView | undefined => {
    const [opened, me] = [props.session.opened(), props.own.me()];
    return opened && me && mayName(opened, me, me) ? me : undefined;
  };
  return (
    <>
      <NameRow
        label={m.setup_name()}
        help={
          props.own.me() === undefined
            ? m.setup_name_hint()
            : changeable()
              ? m.settings_own_name_help()
              : m.settings_own_name_help_member()
        }
        name={props.own.me() ? (props.own.name() ?? m.vault_members_unnamed()) : ""}
        change={m.settings_own_name_change()}
        onChange={changeable() ? () => naming.ask(changeable()) : undefined}
      />
      <Naming naming={naming} views={props.own.people() ?? []} session={props.session} />
    </>
  );
};

export const nameRows = (
  props: Omit<RowProps, "own" | "exits">,
  own: RowProps["own"],
  exits: MemberExits,
): NameRows => ({
  company: () => <CompanyNameRow session={props.session} api={props.api} own={own} exits={exits} />,
  own: () => <OwnNameRow session={props.session} api={props.api} own={own} exits={exits} />,
});
