/**
 * Comparing codes with someone who enrolled through the identity provider (K-604, P-25): the
 * person's bundle code and the company's code, side by side on both devices. The owner or admin
 * confirms only after both match; the person sees the same dialog without the confirmation.
 */
import { cleanMemberName, MEMBER_NAME_LENGTH, type MemberView } from "@kennwort/core";
import { Button, Dialog, DialogFooter, Input, m } from "@kennwort/ui";
import { createSignal, Show, untrack } from "solid-js";
import type { Session } from "../session/session.ts";
import { companyCode, enrolledCode, ownCodes } from "./enrolled.ts";

const codeClass = "rounded-lg bg-muted px-3 py-2 font-mono text-[15px] tracking-wide";

export const EnrolledDialog = (props: {
  view: MemberView;
  name: string;
  /** The person's own row: their codes, nothing to confirm */
  mine: boolean;
  session: Session;
  busy: boolean;
  /** With the name the owner or admin gives the person: the certificate signs it (#190) */
  onConfirm: (name: string) => void;
  /** Whether another member already has this name signed */
  taken: (name: string) => boolean;
  onClose: () => void;
}) => {
  // The provider's name is only a start; read once, the dialog is made anew each time it opens
  const [name, setName] = createSignal(untrack(() => props.view.unconfirmedName ?? ""));
  const clean = () => cleanMemberName(name());
  const taken = () => {
    const typed = clean();
    return typed !== undefined && props.taken(typed);
  };
  const valid = () => clean() !== undefined && !taken();
  const hint = () =>
    taken()
      ? m.members_name_taken()
      : valid() || name() === ""
        ? m.members_enrolled_name_hint()
        : m.members_name_invalid();
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={props.mine ? m.oidc_waiting_title() : m.members_enrolled_of({ name: props.name })}
    >
      <div class="grid gap-4">
        <p class="text-[13px]">
          {props.mine ? m.oidc_waiting_text() : m.members_enrolled_text({ name: props.name })}
        </p>
        <p class={codeClass} data-testid="enrolled-code">
          {props.mine ? ownCodes(props.session)?.own : enrolledCode(props.view)}
        </p>
        <p class="text-[13px]">
          {props.mine ? m.oidc_waiting_company() : m.members_enrolled_company({ name: props.name })}
        </p>
        <p class={codeClass} data-testid="company-code">
          {companyCode(props.session)}
        </p>
        <Show when={!props.mine}>
          <Input
            label={m.members_invite_name()}
            hint={hint()}
            value={name()}
            maxlength={MEMBER_NAME_LENGTH}
            required
            autocomplete="off"
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <DialogFooter>
            <Button onClick={() => props.onClose()}>{m.ui_cancel()}</Button>
            <Button
              variant="primary"
              disabled={props.busy || !valid()}
              onClick={() => props.onConfirm(name())}
            >
              {props.busy ? m.working() : m.members_renewed_confirm()}
            </Button>
          </DialogFooter>
        </Show>
      </div>
    </Dialog>
  );
};
