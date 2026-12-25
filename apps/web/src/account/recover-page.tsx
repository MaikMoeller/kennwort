/**
 * The passphrase is forgotten (P-12): the Recovery Key from the kit opens the account, the user
 * chooses a new passphrase and gets a new kit; the old Recovery Key no longer signs in. The new kit is
 * on screen from the moment it is sent, and stays unless it is sure never to count (issue #322).
 */
import { parseRecoveryKey } from "@kennwort/crypto";
import { Button, Input, m, verbatim } from "@kennwort/ui";
import { createSignal, Show, untrack } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { RecoverError } from "../session/recover.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card, createFormError, type FormErrors, passphraseProblem } from "./form.tsx";
import { KitContent, MadeKit } from "./kit.tsx";
import { PassphraseFields } from "./setup-page.tsx";

const fail = (errors: FormErrors, error: RecoverError) =>
  error === "unconfirmed" ? errors.say(m.recover_unconfirmed()) : errors.fail(error);

/** The new kit, and whether it counts: sent, not confirmed, or taken and the account open */
type Made = { keys: NewKeys; stand: "sent" | "unconfirmed" | "open" };

/** The kit before the server confirmed it; nothing is open, so no lock takes it away */
const UnconfirmedKit = (props: { made: Made; onDone: () => void; onRetry: () => void }) => (
  <>
    <Show when={props.made.stand === "sent"}>
      <p role="status" class="text-[13px]">
        {m.recover_waiting()}
      </p>
    </Show>
    <KitContent
      keys={props.made.keys}
      company={undefined}
      remembered
      onDone={props.made.stand === "sent" ? undefined : props.onDone}
      onRetry={props.onRetry}
    />
  </>
);

const RecoverForm = (props: {
  /** The account this device knows */
  known: string;
  busy: boolean;
  errors: FormErrors;
  onSend: (recoveryKey: Uint8Array, accountId: string, passphrase: string) => void;
}) => {
  const [accountId, setAccountId] = createSignal(untrack(() => props.known));
  const [recoveryKey, setRecoveryKey] = createSignal("");
  const [passphrase, setPassphrase] = createSignal({ value: "", repeated: "" });
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (accountId().trim() === "") return props.errors.fail("account-missing");
    if (recoveryKey().trim() === "") return props.errors.fail("recovery-key-missing");
    const key = parseRecoveryKey(recoveryKey());
    if (!key.ok) return props.errors.fail("wrong-recovery-key");
    const problem = passphraseProblem(passphrase().value, passphrase().repeated);
    if (problem) return props.errors.fail(problem);
    props.onSend(key.value, accountId().trim(), passphrase().value);
  };
  return (
    <form class="grid gap-4" onSubmit={submit}>
      <Input
        label={m.unlock_account()}
        error={props.errors.at("account")}
        value={accountId()}
        autocomplete="username"
        {...verbatim}
        onInput={(event) => setAccountId(event.currentTarget.value)}
      />
      <Input
        label={m.kit_recovery_key()}
        error={props.errors.at("recovery-key")}
        autocomplete="off"
        {...verbatim}
        onInput={(event) => setRecoveryKey(event.currentTarget.value)}
      />
      <PassphraseFields
        fresh
        errors={props.errors}
        onInput={(value, repeated) => setPassphrase({ value, repeated })}
      />
      <Button type="submit" variant="primary" disabled={props.busy}>
        {props.busy ? m.working() : m.recover_submit()}
      </Button>
    </form>
  );
};

export const RecoverPage = (props: { nav: Navigation; session: Session }) => {
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  const [made, setMade] = createSignal<Made>();
  /** An earlier try was not confirmed: from then on more than one kit may count */
  const [again, setAgain] = createSignal(false);
  const send = async (recoveryKey: Uint8Array, accountId: string, passphrase: string) => {
    setBusy(true);
    const show = (keys: NewKeys) => {
      errors.clear();
      setMade({ keys, stand: "sent" });
    };
    const result = await props.session.recover(recoveryKey, passphrase, accountId, show);
    setBusy(false);
    if (result.ok) return setMade({ keys: result.value, stand: "open" });
    setMade((sent) =>
      sent && result.error === "unconfirmed" ? { ...sent, stand: "unconfirmed" } : undefined,
    );
    fail(errors, result.error);
  };
  const retry = () => {
    errors.clear();
    setAgain(true);
    setMade(undefined);
  };
  return (
    <Show
      when={made()?.stand === "open" ? made() : undefined}
      fallback={
        <Card title={made() ? m.kit_title() : m.recover_title()} error={errors.card()}>
          {/* Hidden behind the kit: what was typed is still there for another try */}
          <div class="grid gap-5" hidden={made() !== undefined}>
            <p class="text-[13px] text-muted-foreground">
              {again() ? m.recover_again() : m.recover_text()}
            </p>
            <RecoverForm
              known={props.session.device()?.accountId ?? ""}
              busy={busy()}
              errors={errors}
              onSend={send}
            />
          </div>
          <Show when={made()}>
            {(kit) => (
              <UnconfirmedKit
                made={kit()}
                onDone={() => props.nav.go("/entries")}
                onRetry={retry}
              />
            )}
          </Show>
        </Card>
      }
    >
      {(kit) => <MadeKit keys={kit().keys} session={props.session} nav={props.nav} />}
    </Show>
  );
};
