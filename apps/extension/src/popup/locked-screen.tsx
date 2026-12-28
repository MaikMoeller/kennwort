/**
 * The popup while Kennwort is locked (DESIGN.md, Extension-Popup): lock, title, the passphrase as
 * the one primary action, and another account. The Secret Key kept here may be an old one (renewed on
 * another device, new after a recovery), which looks like a wrong passphrase: that message comes
 * with the way to enter the new one (#269). Unlocking with a passkey (PRF) is not built in any
 * client yet; the button comes with it instead of a button that does nothing.
 */
import { Button, createStartFocus, Icon, m, PassphraseInput } from "@kennwort/ui";
import { Lock } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";
import type { PopupError, PopupOutcome } from "../account/popup-account.ts";
import { errorText } from "./error-text.ts";
import { ErrorNote } from "./shell.tsx";

export const LockedScreen = (props: {
  server: string;
  onUnlock: (passphrase: string) => Promise<PopupOutcome>;
  onOther: () => Promise<PopupOutcome>;
  /** To enter the Secret Key again, with server and account ID as known */
  onNewKey: () => void;
}) => {
  const [passphrase, setPassphrase] = createSignal("");
  const [error, setError] = createSignal<PopupError>();
  const [busy, setBusy] = createSignal(false);
  const pending = { submit: false };
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (pending.submit) return;
    pending.submit = true;
    setBusy(true);
    try {
      const result = await props.onUnlock(passphrase());
      setError(result.ok ? undefined : result.error);
    } finally {
      pending.submit = false;
      setBusy(false);
    }
  };
  const other = async () => {
    const result = await props.onOther();
    setError(result.ok ? undefined : result.error);
  };
  const message = () => {
    const failed = error();
    return failed && errorText(failed, "locked");
  };
  return (
    <main
      aria-labelledby="locked-title"
      class="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center"
    >
      <span class="grid size-12 place-items-center rounded-full bg-accent">
        <Icon icon={Lock} size={22} />
      </span>
      <div class="grid gap-1">
        <h1 id="locked-title" class="text-[17px] font-semibold">
          {m.unlock_title()}
        </h1>
        <p translate="no" class="font-mono text-xs text-muted-foreground">
          {m.popup_account_on({ server: new URL(props.server).host })}
        </p>
      </div>
      <ErrorNote text={message()} />
      <Show when={error() === "wrong-passphrase"}>
        <Button class="w-full" onClick={() => props.onNewKey()}>
          {m.popup_new_key()}
        </Button>
      </Show>
      <form ref={createStartFocus()} class="grid w-full gap-3 text-left" onSubmit={submit}>
        <PassphraseInput
          label={m.passphrase()}
          autocomplete="current-password"
          required
          onInput={(event) => setPassphrase(event.currentTarget.value)}
        />
        <Button type="submit" variant="primary" class="w-full" disabled={busy()}>
          {busy() ? m.working() : m.unlock_submit()}
        </Button>
      </form>
      <Button
        variant="ghost"
        class="underline-offset-4 hover:underline"
        onClick={() => void other()}
      >
        {m.unlock_other()}
      </Button>
    </main>
  );
};
