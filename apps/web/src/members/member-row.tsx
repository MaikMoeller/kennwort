/**
 * One member on the members page (K-304): the name, what the client could check, the role and what
 * an owner or admin may do with the account. A name shows as the person's only when the root
 * signed it; anything else carries "Name unbestätigt", and an owner or admin signs it here (#190).
 * „Inhaber“ is given only after a question (OwnerDialog): an owner can do everything, also remove
 * whoever made them one.
 */
import type { MemberView } from "@kennwort/core";
import { Badge, Button, cn, Dialog, Icon, m, selectClass, TooltipIconButton } from "@kennwort/ui";
import { Pencil, ShieldCheck, UserMinus } from "@kennwort/ui/icons";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { hasSignedName, personLabel } from "./person-name.ts";

const roleText = (role: MemberView["role"]) =>
  ({ owner: m.role_owner(), admin: m.role_admin(), member: m.role_member() })[role];

const Status = (props: {
  view: MemberView;
  isMe: boolean;
  canConfirm: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCheck: () => void;
}) => (
  <Switch>
    <Match when={props.view.status === "certified"}>
      <Badge tone="success">
        <Icon icon={ShieldCheck} /> {m.members_certified()}
      </Badge>
    </Match>
    <Match when={props.view.status === "pending" && props.canConfirm}>
      <Button size="sm" class="h-11 md:h-7" disabled={props.busy} onClick={() => props.onConfirm()}>
        {m.members_confirm()}
      </Button>
    </Match>
    <Match when={props.view.status === "renewed" && props.canConfirm}>
      <Button size="sm" class="h-11 md:h-7" disabled={props.busy} onClick={() => props.onCheck()}>
        {m.members_renewed_check()}
      </Button>
    </Match>
    <Match when={props.view.status === "renewed"}>
      <Badge>{m.members_renewed()}</Badge>
    </Match>
    <Match when={props.view.status === "enrolled" && (props.canConfirm || props.isMe)}>
      <Button size="sm" class="h-11 md:h-7" disabled={props.busy} onClick={() => props.onCheck()}>
        {props.isMe ? m.oidc_waiting_own() : m.members_enrolled_check()}
      </Button>
    </Match>
    <Match when={props.view.status === "enrolled"}>
      <Badge>{m.members_enrolled()}</Badge>
    </Match>
    <Match when={props.view.status === "former"}>
      <Badge>{m.members_former()}</Badge>
    </Match>
    <Match when={props.view.status === "invalid"}>
      <Badge tone="danger">{m.members_invalid()}</Badge>
    </Match>
    <Match when={true}>
      <Badge>{m.members_waiting()}</Badge>
    </Match>
  </Switch>
);

const ROLES = ["owner", "admin", "member"] as const;

/** An owner picks another confirmed member's role; everyone else reads it */
const Role = (props: {
  view: MemberView;
  name: string;
  editable: boolean;
  busy: boolean;
  onRole: (role: MemberView["role"]) => void;
}) => (
  <Show
    when={props.editable}
    fallback={
      <p class="text-[13px] text-muted-foreground md:px-2.5">{roleText(props.view.role)}</p>
    }
  >
    <select
      aria-label={m.members_role_of({ name: props.name })}
      class={cn(selectClass, "w-full")}
      disabled={props.busy}
      value={props.view.role}
      onChange={(event) => {
        const role = event.currentTarget.value as MemberView["role"];
        // „Inhaber“ is asked about first: until then the selection shows the role the person has
        if (role === "owner") event.currentTarget.value = props.view.role;
        props.onRole(role);
      }}
    >
      <For each={ROLES}>
        {(role) => (
          <option value={role} selected={role === props.view.role}>
            {roleText(role)}
          </option>
        )}
      </For>
    </select>
  </Show>
);

/**
 * No signed name: the mark, and for an owner or admin the way to sign one. Shown for an account the
 * root confirms and for a name only the server gives; an invalid account has no name at all
 */
const NameState = (props: {
  view: MemberView;
  /** The person as a label names them, if anything names them at all */
  label: string | undefined;
  canName: boolean;
  isMe: boolean;
  busy: boolean;
  onName: () => void;
  onOwnCode: () => void;
}) => (
  <Show
    when={
      !hasSignedName(props.view) &&
      (props.view.status === "certified" || props.view.unconfirmedName != null)
    }
  >
    <Badge tone="warning">{m.members_name_unconfirmed()}</Badge>
    <Show when={props.canName}>
      <Button
        size="sm"
        class="h-11 md:h-7"
        disabled={props.busy}
        aria-label={props.label && m.members_name_confirm_of({ name: props.label })}
        onClick={() => props.onName()}
      >
        {m.members_name_confirm()}
      </Button>
    </Show>
    {/* Who waits for their name shows the owner or admin the code of their keys */}
    <Show when={props.isMe && !props.canName && props.view.status === "certified"}>
      <Button size="sm" class="h-11 md:h-7" onClick={() => props.onOwnCode()}>
        {m.members_own_code()}
      </Button>
    </Show>
  </Show>
);

export const MemberRow = (props: {
  view: MemberView;
  isMe: boolean;
  canConfirm: boolean;
  canChangeRole: boolean;
  canRemove: boolean;
  /** Whether this owner or admin may sign this member's name (#190) */
  canName: boolean;
  /** Whether this device can show an exit report (it has the vaults) */
  reportable: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCheck: () => void;
  onRole: (role: MemberView["role"]) => void;
  onRemove: () => void;
  onReport: () => void;
  onName: () => void;
  onOwnCode: () => void;
}) => {
  const fallback = () => (props.isMe ? m.members_you() : m.members_unnamed());
  /** As the row shows it: the mark stands beside it as a badge */
  const name = () => props.view.name ?? props.view.unconfirmedName ?? fallback();
  /** As a label read on its own names it: with the mark in the text */
  const label = () => personLabel(props.view) ?? fallback();
  return (
    <li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span
        aria-hidden="true"
        class="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-[13px] font-medium"
      >
        {name().slice(0, 1).toUpperCase()}
      </span>
      <div class="grid min-w-0 flex-1 gap-1">
        <p class="flex min-w-0 items-center gap-1 font-medium">
          <span class="truncate">{name()}</span>
          <Show when={props.isMe && name() !== m.members_you()}>
            <span class="ml-1 text-xs font-normal text-muted-foreground">{m.members_you()}</span>
          </Show>
          <Show when={props.canName && hasSignedName(props.view)}>
            <TooltipIconButton
              label={m.members_name_change_of({ name: label() })}
              class="size-11 shrink-0 text-muted-foreground md:size-7"
              disabled={props.busy}
              onClick={() => props.onName()}
            >
              <Icon icon={Pencil} size={14} />
            </TooltipIconButton>
          </Show>
        </p>
        <div class="flex flex-wrap items-center gap-2 empty:hidden">
          <Show when={props.view.leftAt != null} fallback={<Status {...props} />}>
            <Badge>{m.members_left()}</Badge>
            <Show when={props.reportable}>
              <Button
                size="sm"
                class="h-11 md:h-7"
                aria-label={m.members_report_of({ name: label() })}
                onClick={() => props.onReport()}
              >
                {m.members_report()}
              </Button>
            </Show>
          </Show>
          <NameState {...props} label={personLabel(props.view)} />
        </div>
      </div>
      {/* One column for the role, so every row lines up whether it is editable or not; on a phone
          a line of its own under the name, where the column would push into the status */}
      <div class="order-last basis-full pl-12 md:order-none md:w-36 md:shrink-0 md:basis-auto md:pl-0">
        <Role
          view={props.view}
          name={label()}
          editable={props.canChangeRole && !props.isMe && props.view.status === "certified"}
          busy={props.busy}
          onRole={props.onRole}
        />
      </div>
      <Show
        when={props.canRemove}
        fallback={<span aria-hidden="true" class="hidden size-8 shrink-0 md:block" />}
      >
        <TooltipIconButton
          label={m.members_leave_of({ name: label() })}
          class="size-11 shrink-0 text-danger/80 hover:bg-danger-surface hover:text-danger md:size-8"
          disabled={props.busy}
          onClick={() => props.onRemove()}
        >
          <Icon icon={UserMinus} />
        </TooltipIconButton>
      </Show>
    </li>
  );
};

/** The question before a member becomes an owner */
const OwnerDialog = (props: { name: string; onConfirm: () => void; onClose: () => void }) => (
  <Dialog
    open
    onClose={props.onClose}
    title={m.members_owner_title({ name: props.name })}
    description={m.members_owner_text()}
    size="sm"
    footer={
      <>
        <Button onClick={() => props.onClose()}>{m.ui_cancel()}</Button>
        <Button variant="primary" onClick={() => props.onConfirm()}>
          {m.members_owner_confirm()}
        </Button>
      </>
    }
  />
);

/**
 * Giving a role from the list: at once, except „Inhaber“, which waits for the answer to the
 * question; `dialog` shows it while it is open
 */
export const createPromotion = (give: (view: MemberView, role: MemberView["role"]) => unknown) => {
  const [asked, ask] = createSignal<MemberView>();
  return {
    choose: (view: MemberView, role: MemberView["role"]) =>
      role === "owner" ? ask(view) : give(view, role),
    dialog: () => (
      <Show when={asked()}>
        {(view) => (
          <OwnerDialog
            name={personLabel(view()) ?? m.members_unnamed()}
            onClose={() => ask(undefined)}
            onConfirm={() => {
              const chosen = view();
              ask(undefined);
              give(chosen, "owner");
            }}
          />
        )}
      </Show>
    ),
  };
};
