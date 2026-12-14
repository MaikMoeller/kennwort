/**
 * „Offene Einladungen“ on the members page (#186, P-08): what the server lists to owners and
 * admins, each with who it is for, the day it was made and its last day. „Zurücknehmen“ deletes it
 * at the server, so its link is worth nothing. „Link kopieren“ shows only where this device still
 * has the link (invitation-links.ts): the server never had it.
 * The name is the one this account typed, from its sealed state (#190); an invitation it did not
 * make shows the server's label marked as unconfirmed. Otherwise a server that swapped two labels
 * would have the link for one person copied for the other, whose account then gets the first name.
 */
import { cleanMemberName, encodeBytes, type OpenInvitation } from "@kennwort/core";
import { Button, copyPlain, getLocale, Icon, m, panelClass, panelTitleClass } from "@kennwort/ui";
import { Copy } from "@kennwort/ui/icons";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createSignal, For, Show } from "solid-js";
import { queryKeys } from "../queries.ts";
import type { Session } from "../session/session.ts";
import type { InvitationLinks } from "./invitation-links.ts";
import type { MembersDeps } from "./members.ts";

const day = (time: number) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(time);

/**
 * Whether the text is on the clipboard now; false where the browser has none or refuses. A link is
 * passed on: the clear of a secret copied before must not take it (copyPlain, #182)
 */
const copy = async (text: string) => {
  try {
    await copyPlain(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * The name this account typed for the invitation, else the server's label marked, cleaned as a
 * member's name is (member-name.ts), so no hidden character turns it around
 */
const invitationName = (invitation: OpenInvitation, typed: Record<string, string> | undefined) => {
  const own = typed?.[encodeBytes(invitation.id)];
  if (own !== undefined) return own;
  const claimed = cleanMemberName(invitation.label);
  return claimed === undefined ? m.members_unnamed() : m.name_unconfirmed({ name: claimed });
};

const InvitationRow = (props: {
  invitation: OpenInvitation;
  name: string;
  link: string | undefined;
  busy: boolean;
  onRevoke: () => void;
}) => {
  const [copied, setCopied] = createSignal(false);
  return (
    <li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div class="grid min-w-40 flex-1 gap-0.5">
        <p class="truncate font-medium">{props.name}</p>
        <p class="text-xs text-muted-foreground">
          {m.members_invitation_dates({
            from: day(props.invitation.createdAt),
            until: day(props.invitation.expiresAt),
          })}
        </p>
      </div>
      <Show when={props.link}>
        {(link) => (
          <Button size="sm" class="h-11 md:h-7" onClick={async () => setCopied(await copy(link()))}>
            <Icon icon={Copy} /> {copied() ? m.copied() : m.members_invitation_copy()}
            {/* Whose link, for a screen reader: the name starts with what the button shows */}
            <span class="sr-only">{m.members_invitation_for({ name: props.name })}</span>
          </Button>
        )}
      </Show>
      <Button
        size="sm"
        class="h-11 md:h-7"
        disabled={props.busy}
        aria-label={m.members_invitation_revoke_of({ name: props.name })}
        onClick={() => props.onRevoke()}
      >
        {m.members_invitation_revoke()}
      </Button>
    </li>
  );
};

export const OpenInvitations = (props: {
  session: Session;
  api: MembersDeps;
  links: InvitationLinks;
}) => {
  const client = useQueryClient();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const open = useQuery(() => {
    const current = props.session.opened();
    return {
      queryKey: queryKeys.invitations,
      queryFn: async () =>
        current ? ((await props.api.openInvitations(current.token)) ?? []) : [],
    };
  });
  const revoke = async (invitation: OpenInvitation) => {
    const current = props.session.opened();
    if (!current) return;
    setBusy(true);
    const revoked = await props.api.revokeInvitation(current.token, invitation.id);
    setBusy(false);
    setFailed(!revoked);
    if (revoked) props.links.forget(encodeBytes(invitation.id));
    await client.invalidateQueries({ queryKey: queryKeys.invitations });
  };
  return (
    <Show when={(open.data ?? []).length > 0}>
      <section aria-labelledby="open-invitations-title" class={panelClass}>
        <h2 id="open-invitations-title" class={panelTitleClass}>
          {m.members_invitations_title()}
        </h2>
        <ul
          class="divide-y divide-border rounded-lg border border-border"
          aria-label={m.members_invitations_title()}
        >
          <For each={open.data ?? []}>
            {(invitation) => (
              <InvitationRow
                invitation={invitation}
                name={invitationName(invitation, props.session.opened()?.state.invitationNames)}
                link={props.links.of(encodeBytes(invitation.id))}
                busy={busy()}
                onRevoke={() => void revoke(invitation)}
              />
            )}
          </For>
        </ul>
        <Show when={failed()}>
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {m.members_invitation_revoke_failed()}
          </p>
        </Show>
        <p class="text-xs text-muted-foreground">{m.members_invitations_hint()}</p>
      </section>
    </Show>
  );
};
