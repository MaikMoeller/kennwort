/**
 * Members (K-304): everyone in the company with role and what the client could check. Owners and
 * admins invite here and confirm whom they invited. "Bestätigt" shows only for a certificate the
 * pinned root key confirms (DESIGN.md: show trust, don't claim it). Owners and admins remove
 * someone from the company here, and read the exit report of someone who left (K-307). They also
 * sign each member's name (#190); the rows are in member-row.tsx.
 */
import type { RoleAnswer } from "@kennwort/client/session/members-api.ts";
import type { MemberView } from "@kennwort/core";
import { encodeBytes } from "@kennwort/core";
import { Badge, cn, Icon, introClass, m, pageClass } from "@kennwort/ui";
import { Users } from "@kennwort/ui/icons";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createSignal, For, Loading, onSettled, resolve, Show } from "solid-js";
import { refreshPeople } from "../queries.ts";
import type { Opened, Session } from "../session/session.ts";
import { type InvitationLinks, linksOr } from "./invitation-links.ts";
import { InviteForm } from "./invite-form.tsx";
import { createLeaving, ExitDialogs, type MemberExits } from "./member-exit.tsx";
import { createPromotion, MemberRow } from "./member-row.tsx";
import {
  adoptRoot,
  type ConfirmError,
  confirm,
  invite,
  type Loaded,
  leaveCompany,
  type MembersDeps,
  mayChangeRoles,
  mayConfirm,
  mayInvite,
  mayRemove,
  needsRoot,
  setRole,
} from "./members.ts";
import { CompanySections, type Load, LoadProblem, refreshAfterRoot } from "./members-load.tsx";
import { createMembersQuery, listOf } from "./members-query.ts";
import { createNaming, Naming } from "./name-dialog.tsx";
import { mayName } from "./naming.ts";
import { OpenInvitations } from "./open-invitations.tsx";
import { createRenewedCheck, RenewedCheck } from "./renewed-dialog.tsx";
import { createVaultOffer, type OfferedVaults, VaultOffer } from "./vault-offer.tsx";

const confirmText = (error: ConfirmError) =>
  error === "mac-mismatch"
    ? m.members_confirm_mismatch()
    : error === "used"
      ? m.members_confirm_used()
      : error === "other-keys"
        ? m.members_confirm_other_keys()
        : m.members_confirm_failed();

const alertClass = "rounded-lg border border-danger px-3 py-2 text-[13px] text-danger";

/**
 * An invitation link from the open account, none while it is locked; the device keeps the link
 * for the list of open invitations, which then loads anew
 */
const inviting =
  (
    props: { session: Session; api: MembersDeps; origin: string },
    links: InvitationLinks,
    made: () => Promise<unknown>,
  ) =>
  async (label: string, me: MemberView | undefined) => {
    const invited = await invite(
      props.api,
      props.session,
      label,
      props.origin,
      me?.name ?? undefined,
    );
    if (!invited) return undefined;
    links.keep(encodeBytes(invited.id), invited.link);
    await made();
    return invited.link;
  };

/** After the first load, an owner or admin without the root key takes one an owner wrapped to it */
const adoptAfter = async (
  firstLoad: Promise<Load>,
  props: { session: Session; api: MembersDeps },
  setProblem: (problem: string) => void,
) => {
  const loaded = await firstLoad;
  const current = props.session.opened();
  if (!current || !loaded?.ok || !needsRoot(current, loaded.value.me)) return;
  const adopted = await adoptRoot(props.api, props.session, loaded.value.me);
  if (adopted.ok || adopted.error === "none") return;
  setProblem(
    adopted.error === "failed" ? m.members_root_adopt_failed() : m.members_root_grant_invalid(),
  );
};

/** Whether the row is the open account's own */
const isAccount = (view: MemberView, opened: Opened | undefined) =>
  encodeBytes(view.accountId) === encodeBytes(opened?.accountId ?? new Uint8Array());

/** The title with the number of people in the company, once the list is there */
const Header = (props: { views: readonly MemberView[] | undefined }) => {
  const count = () => props.views?.filter((v) => v.leftAt == null).length;
  return (
    <div class="mb-5 flex items-start gap-3.5">
      <span class="hidden size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground md:grid">
        <Icon icon={Users} size={22} />
      </span>
      <div class="grid min-w-0 flex-1 gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 id="page-title" class="text-[28px] leading-tight font-semibold md:text-[22px]">
            {m.members_title()}
          </h1>
          <Loading fallback={null}>
            <Show when={count() !== undefined}>
              <Badge variant="secondary">
                {count() === 1
                  ? m.vault_access_people_one()
                  : m.vault_access_people_many({ count: String(count()) })}
              </Badge>
            </Show>
          </Loading>
        </div>
        <p class={cn(introClass, "mb-0")}>{m.members_intro()}</p>
      </div>
    </div>
  );
};

const roleProblem = (done: RoleAnswer) =>
  done === "ok" ? undefined : done === "stale" ? m.members_role_stale() : m.members_role_failed();

type Right = (opened: Opened, me: MemberView | undefined) => boolean;

/** A right that needs the open account, such as confirming or giving roles */
const allowed = (opened: Opened | undefined, right: Right, me: MemberView | undefined) =>
  opened !== undefined && right(opened, me);

/**
 * What the rows open: leaving and the exit report, comparing codes, signing a name, the question
 * before someone becomes an owner
 */
const Dialogs = (props: {
  leaving: ReturnType<typeof createLeaving>;
  renewal: ReturnType<typeof createRenewedCheck>;
  naming: ReturnType<typeof createNaming>;
  promotion: ReturnType<typeof createPromotion>;
  offering: ReturnType<typeof createVaultOffer>;
  list: Loaded;
  session: Session;
}) => (
  <>
    <ExitDialogs leaving={props.leaving} />
    <RenewedCheck
      check={props.renewal}
      me={props.list.me}
      views={props.list.views}
      session={props.session}
    />
    <Naming naming={props.naming} views={props.list.views} session={props.session} />
    {props.promotion.dialog()}
    <VaultOffer offering={props.offering} />
  </>
);

/**
 * A change to the list: busy while it runs, its problem shown, then the list anew; gives whether it
 * worked
 */
const createActing = (refresh: () => Promise<unknown>) => {
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();
  const act = async (work: () => Promise<string | undefined>) => {
    setBusy(true);
    setProblem(undefined);
    const failed = await work();
    setBusy(false);
    if (failed) setProblem(failed);
    await refresh();
    return failed === undefined;
  };
  return { busy, setBusy, problem, setProblem, act };
};

export const MembersPage = (props: {
  session: Session;
  api: MembersDeps;
  origin: string;
  /** Catching up the vaults after someone left, and the exit report; without, neither */
  exits?: MemberExits;
  /** The invitation links this device made since it unlocked; the page's own while none are given */
  links?: InvitationLinks | undefined;
  /** The vaults to offer someone just confirmed (#326); without, nothing is asked */
  vaults?: OfferedVaults | undefined;
}) => {
  const client = useQueryClient();
  const links = linksOr(() => props.links);
  const refresh = refreshPeople(client);
  const { busy, setBusy, problem, setProblem, act } = createActing(refresh);
  const opened = () => props.session.opened();
  const may = (right: Right, me?: MemberView) => allowed(opened(), right, me);
  // The list as the client checked it, errors as values; null while the account is locked. The
  // account is read with the options, so a load uses the state the page shows
  const query = createMembersQuery(
    client,
    () => props.api,
    () => props.session.updateState,
  );
  const members = useQuery(() => query(opened()));
  const leaving = createLeaving({
    exits: () => props.exits,
    leave: (accountId) => leaveCompany(props.api, props.session, accountId, ready()?.views ?? []),
    busy,
    setBusy,
    setProblem,
    refresh,
  });
  // The first load, taken here: resolve() is a computation of its own, which onSettled may not start
  const firstLoad = resolve(() => members.data);
  // Once on screen; the page lives only while the account is open
  onSettled(() => void adoptAfter(firstLoad, props, setProblem));
  const ready = () => listOf(members.data);
  const afterRoot = refreshAfterRoot(client);
  const offering = createVaultOffer(props);
  const doConfirm = async (view: MemberView, me: MemberView | undefined) => {
    const done = await act(async () => {
      const done = await confirm(props.api, props.session, view, me, ready()?.views);
      return done.ok ? undefined : confirmText(done.error);
    });
    if (done) await offering.ask(view.accountId);
  };
  const doInvite = inviting(props, links, refresh);
  const renewal = createRenewedCheck(props, act, offering.ask);
  const naming = createNaming(props, refresh);
  const doRole = (view: MemberView, role: MemberView["role"]) =>
    act(async () => roleProblem(await setRole(props.api, props.session, view, role)));
  const promotion = createPromotion(doRole);
  return (
    <section aria-labelledby="page-title" class={pageClass("wide")}>
      <Header views={ready()?.views} />
      <div class="grid gap-6">
        <Loading>
          <LoadProblem
            loaded={members.data}
            session={props.session}
            api={props.api}
            onRoot={afterRoot}
          />
          <Show when={ready()}>
            {(list) => (
              <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
                <div class="grid content-start gap-6">
                  <Show when={mayInvite(list().me)}>
                    <InviteForm onInvite={(label) => doInvite(label, list().me)} />
                    <OpenInvitations session={props.session} api={props.api} links={links} />
                  </Show>
                  <Show when={problem()}>
                    <p role="alert" class={alertClass}>
                      {problem()}
                    </p>
                  </Show>
                  <ul
                    class="divide-y divide-border rounded-xl border border-border"
                    aria-label={m.members_title()}
                  >
                    {/* By account: a row stays, with its focus and an open choice, when the list loads anew */}
                    <For each={list().views} keyed={(view) => encodeBytes(view.accountId)}>
                      {(view) => (
                        <MemberRow
                          view={view()}
                          isMe={isAccount(view(), opened())}
                          canConfirm={may(mayConfirm, list().me)}
                          canChangeRole={may(mayChangeRoles, list().me)}
                          canRemove={mayRemove(list().me, view())}
                          canName={may((o, me) => mayName(o, me, view()), list().me)}
                          reportable={props.exits !== undefined}
                          busy={busy()}
                          onConfirm={() => doConfirm(view(), list().me)}
                          onCheck={() => renewal.ask(view())}
                          onRole={(role) => promotion.choose(view(), role)}
                          onRemove={() => leaving.ask(view())}
                          onReport={() => leaving.show(view())}
                          onName={() => naming.ask(view())}
                          onOwnCode={() => naming.showOwnCode(true)}
                        />
                      )}
                    </For>
                  </ul>
                </div>
                <Dialogs
                  leaving={leaving}
                  renewal={renewal}
                  naming={naming}
                  promotion={promotion}
                  offering={offering}
                  list={list()}
                  session={props.session}
                />
                <div class="grid content-start gap-4">
                  <CompanySections
                    session={props.session}
                    api={props.api}
                    canEdit={may(mayChangeRoles, list().me)}
                    onRoot={afterRoot}
                  />
                </div>
              </div>
            )}
          </Show>
        </Loading>
      </div>
    </section>
  );
};
