/**
 * Signing a member's name (#190): the owner or admin types the name of the person whose account it
 * is, starting from the signed one or from what the server says, and signs it with the company
 * key (naming.ts). The dialog says which of the two it starts from: the server's word is no name.
 */
import { MEMBER_NAME_LENGTH, type MemberView } from "@kennwort/core";
import { Button, Dialog, DialogFooter, Input, m } from "@kennwort/ui";
import { createSignal, Show, untrack } from "solid-js";
import type { Session } from "../session/session.ts";
import type { MemberExits } from "./member-exit.tsx";
import type { MembersDeps } from "./members.ts";
import { isOwn, type NameError, nameCode, ownNameCode, signName } from "./naming.ts";
import { hasSignedName } from "./person-name.ts";

const alertClass = "rounded-lg border border-danger px-3 py-2 text-[13px] text-danger";

const errorText = (error: NameError) =>
  error === "bad-name"
    ? m.members_name_invalid()
    : error === "taken"
      ? m.members_name_taken()
      : m.members_name_failed();

const codeClass = "rounded-lg bg-muted px-3 py-2 font-mono text-[15px] tracking-wide";

/**
 * Three cases: a signed name is changed (it starts from the signed one); the own account gets its
 * first name (this device holds the keys); another account gets its first name, after the code of
 * its keys was compared with the person. The server's word for it is shown as such, never filled in
 */
export const NameDialog = (props: {
  view: MemberView;
  /** The open account's own row */
  mine: boolean;
  busy: boolean;
  error: NameError | undefined;
  onSave: (name: string) => void;
  onClose: () => void;
}) => {
  const signed = () => hasSignedName(props.view);
  const compare = () => !signed() && !props.mine;
  // The start is read once: the dialog is made anew for each member it opens for
  const [name, setName] = createSignal(untrack(() => props.view.name ?? ""));
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    props.onSave(name());
  };
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={signed() ? m.members_name_change() : m.members_name_confirm()}
      description={
        signed()
          ? m.members_name_text_change()
          : props.mine
            ? m.members_name_text_own()
            : m.members_name_text_confirm()
      }
    >
      <form class="grid gap-4" onSubmit={submit}>
        <Show when={compare()}>
          <p class={codeClass} data-testid="name-code">
            {nameCode(props.view)}
          </p>
          <Show when={props.view.unconfirmedName}>
            {(said) => (
              <p class="text-[13px] text-muted-foreground">
                {m.members_name_server_says({ name: said() })}
              </p>
            )}
          </Show>
        </Show>
        <Input
          label={m.members_invite_name()}
          value={name()}
          maxlength={MEMBER_NAME_LENGTH}
          required
          autocomplete="off"
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <Show when={props.error}>
          {(error) => (
            <p role="alert" class={alertClass}>
              {errorText(error())}
            </p>
          )}
        </Show>
        <DialogFooter>
          <Button onClick={() => props.onClose()}>{m.ui_cancel()}</Button>
          <Button type="submit" variant="primary" disabled={props.busy || name().trim() === ""}>
            {props.busy
              ? m.working()
              : signed()
                ? m.members_name_change()
                : m.members_name_confirm()}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};

/** The own code, for whoever waits for an owner or admin to sign their name */
export const OwnCodeDialog = (props: { session: Session; onClose: () => void }) => (
  <Dialog
    open
    onClose={props.onClose}
    title={m.members_own_code_title()}
    description={m.members_own_code_text()}
    footer={<Button onClick={() => props.onClose()}>{m.ui_close()}</Button>}
  >
    <Show when={props.session.opened()}>
      {(opened) => (
        <p class={codeClass} data-testid="own-name-code">
          {ownNameCode(opened())}
        </p>
      )}
    </Show>
  </Dialog>
);

/**
 * Whose name the owner or admin signs now, and the signing: the list loads anew after it, and the
 * vaults too, so every page shows the signed name
 */
export const createNaming = (
  deps: { api: MembersDeps; session: Session; exits?: MemberExits | undefined },
  refresh: () => Promise<unknown>,
) => {
  const [naming, setNaming] = createSignal<MemberView>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<NameError>();
  const [ownCode, showOwnCode] = createSignal(false);
  const ask = (view: MemberView | undefined) => {
    setError(undefined);
    setNaming(view);
  };
  const save = async (views: readonly MemberView[], view: MemberView, name: string) => {
    setBusy(true);
    const done = await signName(deps.api, deps.session, views, view, name);
    setBusy(false);
    if (!done.ok) return setError(done.error);
    ask(undefined);
    await refresh();
    await deps.exits?.onLeft();
  };
  return { naming, ask, busy, error, save, ownCode, showOwnCode };
};

export const Naming = (props: {
  naming: ReturnType<typeof createNaming>;
  views: readonly MemberView[];
  session: Session;
}) => (
  <>
    <Show when={props.naming.naming()} keyed>
      {(view) => (
        <NameDialog
          view={view}
          mine={isOwn(props.session.opened(), view)}
          busy={props.naming.busy()}
          error={props.naming.error()}
          onSave={(name) => void props.naming.save(props.views, view, name)}
          onClose={() => props.naming.ask(undefined)}
        />
      )}
    </Show>
    <Show when={props.naming.ownCode()}>
      <OwnCodeDialog session={props.session} onClose={() => props.naming.showOwnCode(false)} />
    </Show>
  </>
);
