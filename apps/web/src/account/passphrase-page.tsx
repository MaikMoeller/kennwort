/**
 * Konto → Passphrase ändern (issue #185, P-03): the current passphrase, the new one twice under the
 * rule of every new passphrase (passphrase-rule.ts), then what stays and what the other devices do.
 */
import type { Derive } from "@kennwort/core";
import { Button, m, PassphraseInput, pageClass } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { Session } from "../session/session.ts";
import { createFormError, errorText, passphraseProblem } from "./form.tsx";
import { type ChangeError, changeOwnPassphrase, type PassphraseApi } from "./passphrase-change.ts";
import { PassphraseFields } from "./setup-page.tsx";

const changeErrorText = (error: ChangeError) =>
  ({
    "wrong-passphrase": errorText("wrong-passphrase"),
    "rolled-back": errorText("rolled-back"),
    unreachable: m.passphrase_change_unreachable(),
    unconfirmed: m.passphrase_change_unconfirmed(),
    damaged: m.renew_damaged(),
    refused: m.passphrase_change_refused(),
    conflict: m.renew_conflict(),
    locked: m.error_unexpected(),
    "other-company": m.passphrase_change_at_home(),
  })[error];

export const PassphrasePage = (props: {
  nav: Navigation;
  session: Session;
  api: PassphraseApi;
  /** Argon2id as F-05 fixes it; only tests pass a lighter one */
  derive?: Derive;
}) => {
  const [current, setCurrent] = createSignal("");
  const [next, setNext] = createSignal({ value: "", repeated: "" });
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  const [done, setDone] = createSignal(false);
  const pending = { submit: false };
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (pending.submit) return;
    const passphrases = { current: current(), next: next().value };
    const problem = passphraseProblem(passphrases.next, next().repeated);
    if (problem) return errors.fail(problem);
    if (passphrases.next === passphrases.current)
      return errors.say(m.passphrase_change_same(), "passphrase");
    pending.submit = true;
    setBusy(true);
    errors.clear();
    try {
      const changed = await changeOwnPassphrase(
        props.api,
        props.session,
        passphrases,
        props.derive,
      );
      if (!changed.ok)
        return errors.say(
          changeErrorText(changed.error),
          changed.error === "wrong-passphrase" ? "current" : undefined,
        );
      setCurrent("");
      setNext({ value: "", repeated: "" });
      setDone(true);
    } finally {
      pending.submit = false;
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="page-title" class={pageClass()}>
      <h1 id="page-title" class="mb-4 text-[28px] font-semibold md:text-lg">
        {m.settings_passphrase()}
      </h1>
      <div class="grid max-w-xl gap-6">
        <Show
          when={done()}
          fallback={
            <>
              <p class="text-muted-foreground">{m.passphrase_change_intro()}</p>
              <Show when={errors.card()}>
                <p
                  role="alert"
                  class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger"
                >
                  {errors.card()}
                </p>
              </Show>
              <form class="grid gap-4" onSubmit={submit}>
                <PassphraseInput
                  label={m.passphrase_current()}
                  error={errors.at("current")}
                  autocomplete="current-password"
                  value={current()}
                  onInput={(event) => setCurrent(event.currentTarget.value)}
                />
                <PassphraseFields
                  fresh
                  errors={errors}
                  onInput={(value, repeated) => setNext({ value, repeated })}
                />
                <Button type="submit" variant="primary" class="h-11 w-fit md:h-8" disabled={busy()}>
                  {busy() ? m.working() : m.settings_passphrase()}
                </Button>
              </form>
            </>
          }
        >
          <div role="status" class="grid gap-2 rounded-xl border border-border p-4">
            <p class="font-medium">{m.passphrase_change_done()}</p>
            <p class="text-[13px] text-muted-foreground">{m.passphrase_change_done_devices()}</p>
          </div>
          <Button class="h-11 w-fit md:h-8" onClick={() => props.nav.go("/settings")}>
            {m.passphrase_change_back()}
          </Button>
        </Show>
      </div>
    </section>
  );
};
