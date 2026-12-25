/**
 * Accepting an invitation (P-08): the link's fragment (#token=…&s=…&root=…) never reaches the
 * server; the root fingerprint in it is pinned in the new account, so no server can slip in another
 * root, and the secret `s` binds the new bundle to this invitation, so the server cannot swap it.
 * The page asks for no name: the inviting person's client signs the one they typed (#190), and what
 * an invitee says about themselves could only reach them by the server's word. The kit names the
 * company once its policy checked out under the pinned root (#178).
 *
 * Who invites and to which company also stands in the fragment (#326). Whoever makes the link can
 * write any name there, so the page shows them as the link's words, and says so once the company
 * turns out to have signed another name.
 */
import type { PolicyDeps } from "@kennwort/client/policy/policy.ts";
import { bytes, isMemberName, sameMemberName } from "@kennwort/core";
import { Button, m } from "@kennwort/ui";
import { createSignal, For, Show } from "solid-js";
import { createCheckedCompany } from "../companies/company-name.ts";
import type { LinkNames } from "../members/members.ts";
import type { Navigation } from "../navigation.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card, createFormError, passphraseProblem } from "./form.tsx";
import { Kit } from "./kit.tsx";
import { PassphraseFields } from "./setup-page.tsx";

type LinkInvitation = LinkNames & {
  token: string;
  secret: Uint8Array;
  rootFingerprint: Uint8Array;
};

/** A name from the fragment, only in the one clean form of a signed one (member-name.ts) */
const claimedName = (params: URLSearchParams, key: "by" | "company") => {
  const name = params.get(key);
  return name !== null && isMemberName(name) ? { [key]: name } : {};
};

/**
 * Token, secret and root fingerprint from the fragment; undefined when any is missing or malformed.
 * The names are left out when the link has none (from before #326) or an unclean one
 */
export const readInvitation = (hash: string): LinkInvitation | undefined => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const token = params.get("token");
  const secret = bytes(32).safeParse(params.get("s"));
  const root = bytes(32).safeParse(params.get("root"));
  return token && secret.success && root.success
    ? {
        token,
        secret: secret.data,
        rootFingerprint: root.data,
        ...claimedName(params, "by"),
        ...claimedName(params, "company"),
      }
    : undefined;
};

/** Who invites and to which company: the link's words, which nothing on this page can check */
const ClaimedNames = (props: { names: LinkNames }) => {
  const rows = () =>
    [
      { label: m.invite_by(), name: props.names.by },
      { label: m.invite_company(), name: props.names.company },
    ].filter((row) => row.name !== undefined);
  return (
    <Show when={rows().length > 0}>
      <div class="grid gap-3 rounded-lg bg-muted px-3 py-2.5" data-testid="invite-names">
        <dl class="grid gap-2">
          <For each={rows()}>
            {(row) => (
              <div class="grid gap-0.5">
                <dt class="text-xs text-muted-foreground">{row.label}</dt>
                <dd class="font-medium wrap-anywhere" translate="no">
                  {row.name}
                </dd>
              </div>
            )}
          </For>
        </dl>
        <p class="text-xs text-muted-foreground">{m.invite_names_unchecked()}</p>
      </div>
    </Show>
  );
};

/** What to say when the company this account now belongs to signed another name than the link's */
const otherCompany = (claimed: string | undefined, signed: string | undefined) =>
  claimed !== undefined && signed !== undefined && !sameMemberName(claimed, signed)
    ? m.invite_company_differs({ claimed, signed })
    : undefined;

export const InvitePage = (props: {
  nav: Navigation;
  session: Session;
  api: PolicyDeps;
  id: string;
  hash: string;
}) => {
  const invitation = readInvitation(props.hash);
  const [passphrase, setPassphrase] = createSignal({ value: "", repeated: "" });
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  const [keys, setKeys] = createSignal<NewKeys>();
  const company = createCheckedCompany(props);
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const problem = passphraseProblem(passphrase().value, passphrase().repeated);
    if (problem) return errors.fail(problem);
    if (!invitation) return errors.say(m.invite_broken());
    setBusy(true);
    const result = await props.session.accept(
      props.id,
      invitation.token,
      invitation.rootFingerprint,
      invitation.secret,
      passphrase().value,
    );
    setBusy(false);
    if (!result.ok) return errors.fail(result.error);
    setKeys(result.value);
    // Not awaited: the keys show at once, the company's name as soon as it is checked
    void company.check();
  };
  return (
    <Show
      when={keys()}
      fallback={
        <Card title={m.invite_title()} error={invitation ? errors.card() : m.invite_broken()}>
          <Show when={invitation}>
            <form class="grid gap-4" onSubmit={submit}>
              <ClaimedNames names={invitation ?? {}} />
              <p class="text-[13px] text-muted-foreground">{m.invite_name_text()}</p>
              <PassphraseFields
                errors={errors}
                onInput={(value, repeated) => setPassphrase({ value, repeated })}
              />
              <Button type="submit" variant="primary" disabled={busy()}>
                {busy() ? m.working() : m.invite_submit()}
              </Button>
            </form>
          </Show>
        </Card>
      }
    >
      {(made) => (
        <Kit
          keys={made()}
          session={props.session}
          joined
          company={company.name()}
          warning={otherCompany(invitation?.company, company.name())}
          onDone={() => props.nav.go("/entries")}
          onUnlock={() => props.nav.go("/entries")}
        />
      )}
    </Show>
  );
};
