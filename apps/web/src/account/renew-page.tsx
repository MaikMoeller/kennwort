/**
 * Konto → Schlüssel erneuern (K-307 part e, P-12): what renewing does, the passphrase once more,
 * then the new recovery kit and the code an owner or admin compares to confirm the new keys.
 */
import { isUnconfirmed } from "@kennwort/client/account/renewal.ts";
import type { Loaded } from "@kennwort/client/vaults/vaults.ts";
import { type Derive, encodeBytes } from "@kennwort/core";
import { Badge, Button, Icon, Input, m, pageClass } from "@kennwort/ui";
import { ShieldCheck } from "@kennwort/ui/icons";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";
import { alertClass } from "../blocks/blocks.tsx";
import { companyName } from "../companies/company-name.ts";
import { lockTold, watchLock } from "../files/lock-told.ts";
import type { Navigation } from "../navigation.ts";
import type { Session } from "../session/session.ts";
import { errorText } from "./form.tsx";
import { isRemembered, KitContent } from "./kit.tsx";
import { type RenewDeps, type RenewDone, type RenewError, renewAccount } from "./renew.ts";

const renewErrorText = (error: RenewError) =>
  ({
    "wrong-passphrase": errorText("wrong-passphrase"),
    unreachable: m.renew_unreachable(),
    damaged: m.renew_damaged(),
    refused: m.renew_refused(),
    unclear: m.renew_unclear(),
    "not-kept": m.renew_not_kept(),
    conflict: m.renew_conflict(),
    unconfirmed: m.renew_unconfirmed(),
    locked: m.error_unexpected(),
  })[error];

const steps = () => [
  m.renew_step_keys(),
  m.renew_step_confirm(),
  m.renew_step_vaults(),
  m.renew_step_devices(),
  m.renew_step_shares(),
];

const sectionClass = "grid gap-3 rounded-xl border border-border p-4";

/** The new bundle's code in its 12 groups, and whether it is confirmed already */
const CodeCard = (props: { done: RenewDone }) => (
  <section aria-labelledby="renew-code" class={sectionClass}>
    <h2 id="renew-code" class="font-semibold">
      {m.renew_code_title()}
    </h2>
    <Show
      when={props.done.certified}
      fallback={<p class="text-[13px] text-muted-foreground">{m.renew_code_text()}</p>}
    >
      <Badge tone="success" class="w-fit">
        <Icon icon={ShieldCheck} /> {m.renew_certified()}
      </Badge>
    </Show>
    <p
      class="rounded-lg bg-muted px-3 py-2 font-mono text-[15px] tracking-wide"
      data-testid="renew-code"
    >
      {props.done.code}
    </p>
  </section>
);

/** What renewing does, and why it cannot be done yet or was cut short; the passphrase once more */
const RenewForm = (props: {
  error: string | undefined;
  unconfirmed: boolean;
  busy: boolean;
  passphrase: string;
  onPassphrase: (value: string) => void;
  onSubmit: (event: SubmitEvent) => void;
}) => (
  <>
    <p class="text-muted-foreground">{m.renew_intro()}</p>
    <ul class="grid list-disc gap-1.5 pl-5 text-[13px]">
      <For each={steps()}>{(step) => <li>{step}</li>}</For>
    </ul>
    <Show when={props.unconfirmed ? m.renew_unconfirmed() : props.error}>
      {(text) => (
        <p role="alert" class={alertClass}>
          {text()}
        </p>
      )}
    </Show>
    <form class="grid gap-4" onSubmit={(event) => props.onSubmit(event)}>
      <p class="text-[13px] text-muted-foreground">{m.renew_passphrase_hint()}</p>
      <Input
        label={m.passphrase()}
        type="password"
        autocomplete="current-password"
        value={props.passphrase}
        onInput={(event) => props.onPassphrase(event.currentTarget.value)}
      />
      <Button
        type="submit"
        variant="primary"
        class="w-fit"
        disabled={props.busy || props.unconfirmed}
      >
        {props.busy ? m.working() : m.renew_submit()}
      </Button>
    </form>
  </>
);

/** Whether nobody confirmed this account yet, by the people as last loaded */
const unconfirmedIn = (people: Loaded["people"] | undefined, session: Session) => {
  const id = session.opened()?.accountId;
  return isUnconfirmed(
    id && people?.find((person) => encodeBytes(person.accountId) === encodeBytes(id)),
  );
};

export const RenewPage = (props: {
  nav: Navigation;
  session: Session;
  api: RenewDeps;
  /** The vaults as last loaded: their keys go along, wrapped to the new keys */
  loaded: () => Loaded | undefined;
  /** After the renewal: the vaults load anew and catch up (vaults/renewals.ts) */
  onRenewed: () => Promise<void>;
  /** Argon2id as F-05 fixes it; only tests pass a lighter one */
  derive?: Derive;
}) => {
  const [passphrase, setPassphrase] = createSignal("");
  const [error, setError] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [done, setDone] = createSignal<RenewDone>();
  const unconfirmed = () => unconfirmedIn(props.loaded()?.people, props.session);
  // Someone may have confirmed the account since the vaults were loaded
  onSettled(() => void (untrack(unconfirmed) && props.onRenewed()));
  const told = lockTold(untrack(() => props.session));
  // The kit goes with the lock: whoever had not saved it learns after unlocking what to do
  watchLock(
    () => told,
    "kit",
    () => (busy() || done() ? { finished: 0, total: 1 } : undefined),
  );
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const renewed = await renewAccount(
      props.api,
      props.session,
      props.loaded(),
      passphrase(),
      props.derive,
    );
    setBusy(false);
    // Also for whoever unlocked again meanwhile and left the page: the new kit was never shown
    if (!renewed.ok && renewed.error === "locked")
      told.keep({ kind: "kit", finished: 0, total: 1 });
    if (!renewed.ok) return setError(renewErrorText(renewed.error));
    setPassphrase("");
    setDone(renewed.value);
    await props.onRenewed();
  };
  return (
    <section aria-labelledby="page-title" class={pageClass()}>
      <h1 id="page-title" class="mb-4 text-[28px] font-semibold md:text-lg">
        {m.renew_title()}
      </h1>
      <div class="grid max-w-xl gap-6">
        <Show
          when={done()}
          fallback={
            <RenewForm
              error={
                error() ??
                ((told.cut("kit") || props.session.kitMissing()) && !busy()
                  ? m.kit_cut_by_lock()
                  : undefined)
              }
              unconfirmed={unconfirmed()}
              busy={busy()}
              passphrase={passphrase()}
              onPassphrase={setPassphrase}
              onSubmit={submit}
            />
          }
        >
          {(made) => (
            <>
              <CodeCard done={made()} />
              <section aria-labelledby="renew-kit" class={sectionClass}>
                <h2 id="renew-kit" class="font-semibold">
                  {m.kit_title()}
                </h2>
                <KitContent
                  keys={made().keys}
                  company={companyName(props.session)}
                  remembered={isRemembered(props.session, made().keys)}
                  onDone={() => {
                    props.session.kitSaved();
                    props.nav.go("/settings");
                  }}
                />
              </section>
            </>
          )}
        </Show>
      </div>
    </section>
  );
};
