/**
 * Unlocking (P-03) with the passphrase; a device that does not know the account yet also asks for
 * the account ID and the Secret Key, then remembers both. The welcome page is for a new device.
 */
import { parseSecretKey } from "@kennwort/crypto";
import { Button, createStartFocus, Input, m, PassphraseInput, verbatim } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { BiometricViews } from "../mobile/biometric-views.tsx";
import type { Navigation } from "../navigation.ts";
import { OidcSignIn } from "../oidc/sign-in-button.tsx";
import type { Session, SessionError } from "../session/session.ts";
import { Card, createFormError, type FormErrors } from "./form.tsx";
import { passkeyErrorText } from "./passkey-section.tsx";

/** Account ID and Secret Key from the fragment of the recovery kit's QR code (P-12) */
export type DeviceLink = { accountId: string; secretKey: string };

export const readDeviceLink = (hash: string): DeviceLink | undefined => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const accountId = params.get("account");
  const secretKey = params.get("secret");
  return accountId && secretKey ? { accountId, secretKey } : undefined;
};

type Typed = { accountId: string; secretKey: string; passphrase: string };

/** The first field left empty, top to bottom: an empty one is missing, not wrong (#325) */
const missing = (typed: Typed, known: boolean) => {
  if (!known && typed.accountId.trim() === "") return "account-missing";
  if (!known && typed.secretKey.trim() === "") return "secret-key-missing";
  return typed.passphrase === "" ? "own-passphrase-missing" : undefined;
};

/** The fields; one form for each way in, so each starts with the cursor in its first empty field */
const UnlockForm = (props: {
  /** Also asks for what the recovery kit holds: account ID and Secret Key */
  kit?: boolean;
  typed: () => Typed;
  errors: FormErrors;
  onInput: (part: Partial<Typed>) => void;
  busy: () => boolean;
  onSubmit: (event: SubmitEvent) => void;
}) => (
  <form
    ref={createStartFocus()}
    class="grid gap-4"
    onSubmit={(event: SubmitEvent) => props.onSubmit(event)}
  >
    <Show when={props.kit}>
      <Input
        label={m.unlock_account()}
        error={props.errors.at("account")}
        value={props.typed().accountId}
        autocomplete="username"
        {...verbatim}
        onInput={(event) => props.onInput({ accountId: event.currentTarget.value })}
      />
      <Input
        label={m.unlock_secret_key()}
        error={props.errors.at("secret-key")}
        value={props.typed().secretKey}
        autocomplete="off"
        {...verbatim}
        onInput={(event) => props.onInput({ secretKey: event.currentTarget.value })}
      />
    </Show>
    <PassphraseInput
      label={m.passphrase()}
      error={props.errors.at("passphrase")}
      value={props.typed().passphrase}
      autocomplete="current-password"
      onInput={(event) => props.onInput({ passphrase: event.currentTarget.value })}
    />
    <Button type="submit" variant="primary" disabled={props.busy()}>
      {props.busy() ? m.working() : m.unlock_submit()}
    </Button>
  </form>
);

export const UnlockPage = (props: {
  nav: Navigation;
  session: Session;
  link?: DeviceLink | undefined;
  onUnlocked?: () => void;
  /** The identity provider's name, when the server has one (K-604) */
  oidc?: string | undefined;
  /** Fingerprint or face, only in the mobile app (#277) */
  biometric?: BiometricViews | undefined;
}) => {
  const [typed, setTyped] = createSignal<Typed>({
    accountId: props.link?.accountId ?? "",
    secretKey: props.link?.secretKey ?? "",
    passphrase: "",
  });
  const onInput = (part: Partial<Typed>) => setTyped((before) => ({ ...before, ...part }));
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  // A link from the kit names an account, which may not be the one this device knows
  // Or the person says it is another one, as after someone else unlocked here (P-12)
  const [other, setOther] = createSignal(false);
  const choose = (another: boolean) => {
    errors.clear();
    onInput({ passphrase: "" });
    setOther(another);
  };
  const known = () => !props.link && !other() && props.session.device() !== undefined;
  // Names only the fields on the screen (#192). Behind the passphrase alone the Secret Key this
  // device remembers can also be the reason, once another device renewed the keys
  const failed = (reason: SessionError) =>
    errors.fail(reason !== "wrong-passphrase" ? reason : known() ? "unlock-known" : "unlock-new");
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy()) return;
    const empty = missing(typed(), known());
    if (empty) return errors.fail(empty);
    const key = known() ? undefined : parseSecretKey(typed().secretKey);
    if (key && !key.ok) return failed("wrong-passphrase");
    setBusy(true);
    const result = await props.session.unlock(
      typed().passphrase,
      key?.value,
      known() ? undefined : typed().accountId.trim(),
    );
    setBusy(false);
    if (!result.ok) failed(result.error);
    else props.onUnlocked?.();
  };
  const form = { typed, errors, onInput, busy, onSubmit: submit };
  /** The passkey this device set up (K-707); passphrase and Secret Key stay below */
  const withPasskey = async () => {
    errors.clear();
    setBusy(true);
    const result = await props.session.passkey.unlock();
    setBusy(false);
    if (!result.ok) errors.say(passkeyErrorText(result.error));
    else props.onUnlocked?.();
  };
  return (
    <Card title={known() ? m.unlock_title() : m.unlock_with_kit()} error={errors.card()}>
      <Show when={known() && props.session.biometric} keyed>
        {(biometric) => props.biometric?.lock(biometric, () => props.onUnlocked?.())}
      </Show>
      <Show when={known() && props.session.passkey.offered()}>
        <Button variant="primary" disabled={busy()} onClick={withPasskey}>
          {m.passkey_unlock()}
        </Button>
        <div class="flex items-center gap-3 text-xs text-muted-foreground">
          <span class="h-px flex-1 bg-border" />
          {m.passkey_or_passphrase()}
          <span class="h-px flex-1 bg-border" />
        </div>
      </Show>
      <Show when={known()} fallback={<UnlockForm kit {...form} />}>
        <UnlockForm {...form} />
      </Show>
      <div class="-mx-2 flex flex-wrap justify-center gap-x-1 gap-y-2 border-t border-border pt-4">
        <Button variant="ghost" onClick={() => props.nav.go("/recover")}>
          {m.unlock_forgot()}
        </Button>
        <Show when={known()}>
          <Button variant="ghost" onClick={() => choose(true)}>
            {m.unlock_other()}
          </Button>
        </Show>
        <Show when={other()}>
          <Button variant="ghost" onClick={() => choose(false)}>
            {m.unlock_remembered()}
          </Button>
        </Show>
        <Button variant="ghost" onClick={() => props.nav.go("/recover-company")}>
          {m.recovery_start()}
        </Button>
        <OidcSignIn name={props.oidc} />
      </div>
    </Card>
  );
};

export const WelcomePage = (props: {
  nav: Navigation;
  onUnlock: () => void;
  /** The identity provider's name, when the server has one (K-604) */
  oidc?: string | undefined;
}) => (
  <Card title={m.welcome_title()}>
    <p class="text-center text-[13px] text-muted-foreground">{m.welcome_text()}</p>
    <div class="grid gap-2">
      <Button variant="primary" onClick={() => props.nav.go("/setup")}>
        {m.welcome_setup()}
      </Button>
      <Button onClick={() => props.nav.go("/pair")}>{m.welcome_pair()}</Button>
      <Button onClick={() => props.onUnlock()}>{m.unlock_with_kit()}</Button>
      <OidcSignIn name={props.oidc} />
    </div>
    <div class="flex justify-center border-t border-border pt-4">
      <Button variant="ghost" onClick={() => props.nav.go("/recover-company")}>
        {m.recovery_start()}
      </Button>
    </div>
  </Card>
);
