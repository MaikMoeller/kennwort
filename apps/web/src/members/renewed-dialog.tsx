/**
 * Confirming a member's renewed keys (K-307 part e, P-12): the owner or admin compares the code of
 * the new bundle with the one the person sees on their own device and certifies it only then. The
 * old keys cannot vouch for the new ones: whoever has the kit has them too.
 */
import { encodeBytes, isNameTaken, type MemberView } from "@kennwort/core";
import { Button, Dialog, m } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import { confirmRenewed, renewedCode } from "../account/renew.ts";
import type { Session } from "../session/session.ts";
import { confirmEnrolled } from "./enrolled.ts";
import { EnrolledDialog } from "./enrolled-dialog.tsx";
import type { MemberExits } from "./member-exit.tsx";
import type { MembersDeps } from "./members.ts";
import { personLabel } from "./person-name.ts";

export const RenewedDialog = (props: {
  view: MemberView;
  name: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) => (
  <Dialog
    open
    onClose={props.onClose}
    title={m.members_renewed_of({ name: props.name })}
    description={m.members_renewed_text({ name: props.name })}
    footer={
      <>
        <Button onClick={() => props.onClose()}>{m.ui_cancel()}</Button>
        <Button variant="primary" disabled={props.busy} onClick={() => props.onConfirm()}>
          {props.busy ? m.working() : m.members_renewed_confirm()}
        </Button>
      </>
    }
  >
    <p
      class="rounded-lg bg-muted px-3 py-2 font-mono text-[15px] tracking-wide"
      data-testid="renewed-code"
    >
      {renewedCode(props.view)}
    </p>
  </Dialog>
);

/**
 * Whose renewed keys, or whose keys after an enrolment through the identity provider (K-604), the
 * owner or admin compares now, and the confirmation: a change to the list like any other (`act`),
 * then the vaults load anew, so this client signs the rekey and rotation of the vaults it manages
 */
export const createRenewedCheck = (
  deps: { api: MembersDeps; session: Session; exits?: MemberExits | undefined },
  act: (work: () => Promise<string | undefined>) => Promise<boolean>,
  /** After someone new was confirmed (K-604), not after renewed keys: what they may open (#326) */
  onEnrolled: (accountId: Uint8Array) => Promise<void>,
) => {
  const [checking, ask] = createSignal<MemberView>();
  const [busy, setBusy] = createSignal(false);
  const confirm = async (
    view: MemberView,
    me: MemberView | undefined,
    name?: string,
    views: readonly MemberView[] = [],
  ) => {
    const enrolled = view.status === "enrolled";
    const confirmed = await act(async () => {
      setBusy(true);
      const company = me?.certificate?.companyId;
      const done = enrolled
        ? await confirmEnrolled(deps.api, deps.session, view, company, name, views)
        : await confirmRenewed(deps.api, deps.session, view, company);
      setBusy(false);
      ask(undefined);
      if (!done) return enrolled ? m.members_enrolled_failed() : m.members_renewed_failed();
      await deps.exits?.onLeft();
      return undefined;
    });
    if (confirmed && enrolled) await onEnrolled(view.accountId);
  };
  return { checking, ask, busy, confirm };
};

export const RenewedCheck = (props: {
  check: ReturnType<typeof createRenewedCheck>;
  me: MemberView | undefined;
  views: readonly MemberView[];
  session: Session;
}) => (
  <Show when={props.check.checking()}>
    {(view) => (
      <Show
        when={view().status === "enrolled"}
        fallback={
          <RenewedDialog
            view={view()}
            name={personLabel(view()) ?? m.members_unnamed()}
            busy={props.check.busy()}
            onConfirm={() => void props.check.confirm(view(), props.me)}
            onClose={() => props.check.ask(undefined)}
          />
        }
      >
        <EnrolledDialog
          view={view()}
          name={personLabel(view()) ?? m.members_unnamed()}
          mine={
            encodeBytes(view().accountId) === encodeBytes(props.me?.accountId ?? new Uint8Array())
          }
          session={props.session}
          busy={props.check.busy()}
          taken={(name) => isNameTaken(props.views, view().accountId, name)}
          onConfirm={(name) => void props.check.confirm(view(), props.me, name, props.views)}
          onClose={() => props.check.ask(undefined)}
        />
      </Show>
    )}
  </Show>
);
