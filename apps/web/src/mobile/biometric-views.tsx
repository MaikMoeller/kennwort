/**
 * Unlocking with fingerprint or face on the screen (#277, P-30): on the lock screen Android's dialog
 * at once, the button to ask again and, when only the passphrase helps, why; in the settings the
 * switch, turned on with the passphrase. Only the mobile app's build holds them (start.tsx).
 */
import { Button, Input, m, panelClass, panelTitleClass, Switch as Toggle } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import type { BiometricError, BiometricState, BiometricUnlock } from "./biometric.ts";
import type { NativeStatus } from "./biometric-native.ts";

const alertClass = "rounded-lg border border-danger px-3 py-2 text-[13px] text-danger";

/** Why the passphrase is needed this time; nothing while the finger will do, or was never on */
export const stateText = (state: BiometricState): string | undefined => {
  if (state.state === "waiting")
    return {
      restart: m.biometric_wait_restart(),
      expired: m.biometric_wait_expired(),
      unconfirmed: m.biometric_wait_unconfirmed(),
      unavailable: m.biometric_wait_unavailable(),
    }[state.reason];
  if (state.state !== "off" || !state.reason) return undefined;
  return {
    "biometrics-changed": m.biometric_off_changed(),
    "passphrase-changed": m.biometric_off_passphrase(),
    "signed-out": m.biometric_off_signed_out(),
    renewed: m.biometric_off_renewed(),
  }[state.reason];
};

/** On the lock screen. A cancelled dialog needs no words: button and passphrase are in sight */
export const unlockErrorText = (error: BiometricError): string | undefined =>
  error === "cancelled" || error === "passphrase-needed"
    ? undefined
    : error === "locked-out"
      ? m.error_biometric_locked_out()
      : error === "unreachable"
        ? m.error_unreachable()
        : m.error_biometric_failed();

const turnOnErrorText = (error: BiometricError): string =>
  error === "wrong-passphrase"
    ? m.error_wrong_passphrase()
    : error === "unreachable"
      ? m.error_biometric_offline()
      : error === "unavailable"
        ? m.biometric_wait_unavailable()
        : m.error_biometric_not_on();

/** Above the passphrase, which stays */
export const BiometricLock = (props: { biometric: BiometricUnlock; onUnlocked: () => void }) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const ask = async () => {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    const result = await props.biometric.unlock();
    setBusy(false);
    if (result.ok) props.onUnlocked();
    else setError(unlockErrorText(result.error));
  };
  // Asked at once, and each time the app comes back to the front: the lock may have come while it
  // was away, or the autofill service brought it here. Android shows no dialog for a hidden app. A
  // phone whose own dialog hides the app does not count, or a cancel would ask again
  const [away, setAway] = createSignal(true);
  onSettled(() => {
    const look = () => {
      if (document.visibilityState !== "visible") return void (busy() || setAway(true));
      if (!away()) return;
      setAway(false);
      void ask();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  });
  return (
    <>
      <Show when={error()}>
        {(text) => (
          <p role="alert" class={alertClass}>
            {text()}
          </p>
        )}
      </Show>
      <Show when={stateText(props.biometric.state())}>
        {(text) => (
          <p role="status" class="rounded-lg border border-border px-3 py-2 text-[13px]">
            {text()}
          </p>
        )}
      </Show>
      <Show when={props.biometric.state().state === "ready"}>
        <Button variant="primary" disabled={busy()} onClick={() => void ask()}>
          {m.biometric_unlock()}
        </Button>
        <div class="flex items-center gap-3 text-xs text-muted-foreground">
          <span class="h-px flex-1 bg-border" />
          {m.passkey_or_passphrase()}
          <span class="h-px flex-1 bg-border" />
        </div>
      </Show>
    </>
  );
};

const TurnOn = (props: { busy: boolean; onSubmit: (passphrase: string) => void }) => {
  const [passphrase, setPassphrase] = createSignal("");
  const refs: { form?: HTMLFormElement } = {};
  // Opens below the switch, on a phone out of sight: the focus brings it there
  onSettled(() => refs.form?.querySelector("input")?.focus());
  return (
    <form
      ref={(el) => {
        refs.form = el;
      }}
      class="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(passphrase());
      }}
    >
      <Input
        label={m.biometric_passphrase()}
        type="password"
        autocomplete="current-password"
        onInput={(event) => setPassphrase(event.currentTarget.value)}
      />
      <Button type="submit" variant="primary" class="h-11 w-fit md:h-8" disabled={props.busy}>
        {props.busy ? m.working() : m.biometric_turn_on()}
      </Button>
    </form>
  );
};

export const BiometricSection = (props: { biometric: BiometricUnlock }) => {
  const [usable, setUsable] = createSignal<NativeStatus["usable"]>();
  const [asking, setAsking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [done, setDone] = createSignal(false);
  const [error, setError] = createSignal<string>();
  onSettled(() => {
    void props.biometric.usable().then(setUsable);
    void props.biometric.refresh();
  });
  const on = () => props.biometric.state().state !== "off";
  const toggle = (wanted: boolean) => {
    setDone(false);
    setError(undefined);
    setAsking(wanted);
    if (!wanted) void props.biometric.turnOff();
  };
  const turnOn = async (passphrase: string) => {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    const result = await props.biometric.turnOn(passphrase);
    setBusy(false);
    setDone(result.ok);
    if (result.ok) setAsking(false);
    else setError(turnOnErrorText(result.error));
  };
  return (
    <Show when={on() || (usable() && usable() !== "unsupported")}>
      <section aria-labelledby="biometric-title" class={panelClass}>
        <h2 id="biometric-title" class={panelTitleClass}>
          {m.biometric_title()}
        </h2>
        <label class="flex min-h-11 items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5 text-[13px]">
          <span class="grid gap-0.5">
            <span class="font-medium">{m.biometric_unlock()}</span>
            <span class="text-xs text-muted-foreground">{m.biometric_text()}</span>
          </span>
          <Toggle
            checked={on() || asking()}
            disabled={busy() || (usable() !== "ready" && !on())}
            onChange={(event) => toggle(event.currentTarget.checked)}
          />
        </label>
        <p class="text-xs text-muted-foreground">
          {usable() === "none" ? m.biometric_none() : m.biometric_who()}
        </p>
        <Show when={asking() && !on()}>
          <TurnOn busy={busy()} onSubmit={(passphrase) => void turnOn(passphrase)} />
        </Show>
        <Show when={done()}>
          <p role="status" class="text-[13px]">
            {m.biometric_done()}
          </p>
        </Show>
        <Show when={error()}>
          {(text) => (
            <p role="alert" class={alertClass}>
              {text()}
            </p>
          )}
        </Show>
      </section>
    </Show>
  );
};

/** What the app shows of it, handed over like the autofill picker (app.tsx) */
export type BiometricViews = {
  lock: (biometric: BiometricUnlock, onUnlocked: () => void) => JSX.Element;
  section: (biometric: BiometricUnlock) => JSX.Element;
};

export const biometricViews: BiometricViews = {
  lock: (biometric, onUnlocked) => <BiometricLock biometric={biometric} onUnlocked={onUnlocked} />,
  section: (biometric) => <BiometricSection biometric={biometric} />,
};
