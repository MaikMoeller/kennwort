/**
 * The passphrase is forgotten (P-12): the Recovery Key from the kit opens the account, the user
 * chooses a new passphrase and gets a new kit; the old Recovery Key no longer signs in.
 */
import { parseRecoveryKey } from "@kennwort/crypto";
import { Button, Input, m, verbatim } from "@kennwort/ui";
import { createSignal, Show, untrack } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card, createFormError, passphraseProblem } from "./form.tsx";
import { MadeKit } from "./kit.tsx";
import { PassphraseFields } from "./setup-page.tsx";

export const RecoverPage = (props: { nav: Navigation; session: Session }) => {
  const [accountId, setAccountId] = createSignal(
    // Read once: the field starts with the account this device knows
    untrack(() => props.session.device()?.accountId ?? ""),
  );
  const [recoveryKey, setRecoveryKey] = createSignal("");
  const [passphrase, setPassphrase] = createSignal({ value: "", repeated: "" });
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  const [keys, setKeys] = createSignal<NewKeys>();
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (accountId().trim() === "") return errors.fail("account-missing");
    if (recoveryKey().trim() === "") return errors.fail("recovery-key-missing");
    const key = parseRecoveryKey(recoveryKey());
    if (!key.ok) return errors.fail("wrong-recovery-key");
    const problem = passphraseProblem(passphrase().value, passphrase().repeated);
    if (problem) return errors.fail(problem);
    setBusy(true);
    const result = await props.session.recover(key.value, passphrase().value, accountId().trim());
    setBusy(false);
    if (result.ok) setKeys(result.value);
    else errors.fail(result.error);
  };
  return (
    <Show
      when={keys()}
      fallback={
        <Card title={m.recover_title()} error={errors.card()}>
          <p class="text-[13px] text-muted-foreground">{m.recover_text()}</p>
          <form class="grid gap-4" onSubmit={submit}>
            <Input
              label={m.unlock_account()}
              error={errors.at("account")}
              value={accountId()}
              autocomplete="username"
              {...verbatim}
              onInput={(event) => setAccountId(event.currentTarget.value)}
            />
            <Input
              label={m.kit_recovery_key()}
              error={errors.at("recovery-key")}
              autocomplete="off"
              {...verbatim}
              onInput={(event) => setRecoveryKey(event.currentTarget.value)}
            />
            <PassphraseFields
              fresh
              errors={errors}
              onInput={(value, repeated) => setPassphrase({ value, repeated })}
            />
            <Button type="submit" variant="primary" disabled={busy()}>
              {busy() ? m.working() : m.recover_submit()}
            </Button>
          </form>
        </Card>
      }
    >
      {(made) => <MadeKit keys={made()} session={props.session} nav={props.nav} />}
    </Show>
  );
};
