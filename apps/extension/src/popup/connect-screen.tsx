/**
 * Connecting the extension (K-402): the company's server, the account ID and the Secret Key from
 * the recovery kit, and the passphrase. The extension remembers the first three on this device
 * (account/records.ts); the passphrase only for this one unlock. With `known` the same screen takes
 * the new Secret Key of an account it knows (#269), which stays as it is until that worked. Before
 * the first connection it says what will go to the server: the Chrome Web Store wants that in the
 * product itself (#278).
 */
import { Button, createStartFocus, Icon, Input, m, PassphraseInput, verbatim } from "@kennwort/ui";
import { Link2 } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";
import type { ConnectInput, PopupOutcome } from "../account/popup-account.ts";
import { errorText } from "./error-text.ts";
import { ErrorNote } from "./shell.tsx";

/** What the stores call the privacy policy (docs/datenschutz.md) */
const PRIVACY_PAGE = "https://kennwort.app/datenschutz.html#browser-erweiterung";

export const ConnectScreen = (props: {
  known?: { server: string; accountId: string };
  onBack?: () => void;
  onConnect: (input: ConnectInput) => Promise<PopupOutcome>;
}) => {
  const [server, setServer] = createSignal(() => props.known?.server ?? "");
  const [accountId, setAccountId] = createSignal(() => props.known?.accountId ?? "");
  const [secretKey, setSecretKey] = createSignal("");
  const [passphrase, setPassphrase] = createSignal("");
  const [error, setError] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const pending = { submit: false };
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (pending.submit) return;
    pending.submit = true;
    setBusy(true);
    try {
      const result = await props.onConnect({
        server: server(),
        accountId: accountId(),
        secretKey: secretKey(),
        passphrase: passphrase(),
      });
      setError(result.ok ? undefined : errorText(result.error, "connect"));
    } finally {
      pending.submit = false;
      setBusy(false);
    }
  };
  return (
    <main
      aria-labelledby="connect-title"
      class="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-3"
    >
      <div class="grid gap-2">
        <div class="flex items-center gap-2">
          <span class="grid size-8 shrink-0 place-items-center rounded-full bg-accent">
            <Icon icon={Link2} size={16} />
          </span>
          <h1 id="connect-title" class="text-[17px] font-semibold">
            {props.known ? m.popup_new_key() : m.popup_connect_title()}
          </h1>
        </div>
        {/* A message takes the place of the introduction, so the button stays in sight */}
        <Show when={!error()}>
          <p class="text-xs text-muted-foreground">
            {props.known ? m.popup_new_key_text() : m.popup_connect_text()}
          </p>
        </Show>
      </div>
      <ErrorNote text={error()} />
      <form ref={createStartFocus()} class="grid gap-2" onSubmit={submit}>
        <Input
          label={m.popup_server()}
          type="url"
          autocomplete="url"
          value={server()}
          {...verbatim}
          required
          onInput={(event) => setServer(event.currentTarget.value)}
        />
        <Input
          label={m.unlock_account()}
          autocomplete="username"
          value={accountId()}
          {...verbatim}
          required
          onInput={(event) => setAccountId(event.currentTarget.value)}
        />
        <Input
          label={m.unlock_secret_key()}
          autocomplete="off"
          {...verbatim}
          required
          onInput={(event) => setSecretKey(event.currentTarget.value)}
        />
        <PassphraseInput
          label={m.passphrase()}
          autocomplete="current-password"
          required
          onInput={(event) => setPassphrase(event.currentTarget.value)}
        />
        <Show when={!props.known}>
          <p class="text-xs text-muted-foreground">
            {m.popup_connect_privacy()}{" "}
            <a
              class="font-medium text-foreground underline underline-offset-4"
              href={PRIVACY_PAGE}
              target="_blank"
              rel="noopener noreferrer"
            >
              {m.settings_privacy()}
            </a>
          </p>
        </Show>
        <Button type="submit" variant="primary" class="w-full" disabled={busy()}>
          {busy() ? m.working() : m.popup_connect_submit()}
        </Button>
        <Show when={props.onBack}>
          <Button class="w-full" onClick={() => props.onBack?.()}>
            {m.detail_back()}
          </Button>
        </Show>
      </form>
    </main>
  );
};
