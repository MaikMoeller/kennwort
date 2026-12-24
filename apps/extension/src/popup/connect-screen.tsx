/**
 * Connecting the extension (K-402): the company's server, the account ID and the Secret Key from
 * the recovery kit, and the passphrase. The extension remembers the first three on this device
 * (account/records.ts); the passphrase only for this one unlock. With `known` the same screen takes
 * the new Secret Key of an account it knows (#269), which stays as it is until that worked.
 */
import { Button, Icon, Input, m, verbatim } from "@kennwort/ui";
import { Link2 } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";
import type { ConnectInput, PopupOutcome } from "../account/popup-account.ts";
import { errorText } from "./error-text.ts";
import { ErrorNote } from "./shell.tsx";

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
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await props.onConnect({
      server: server(),
      accountId: accountId(),
      secretKey: secretKey(),
      passphrase: passphrase(),
    });
    setBusy(false);
    setError(result.ok ? undefined : errorText(result.error, "connect"));
  };
  return (
    <main aria-labelledby="connect-title" class="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
      <div class="grid gap-2">
        <span class="grid size-10 place-items-center rounded-full bg-accent">
          <Icon icon={Link2} size={18} />
        </span>
        <h1 id="connect-title" class="text-[17px] font-semibold">
          {props.known ? m.popup_new_key() : m.popup_connect_title()}
        </h1>
        <p class="text-xs text-muted-foreground">
          {props.known ? m.popup_new_key_text() : m.popup_connect_text()}
        </p>
      </div>
      <ErrorNote text={error()} />
      <form class="grid gap-3" onSubmit={submit}>
        <Input
          label={m.popup_server()}
          type="url"
          autocomplete="url"
          value={server()}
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
        <Input
          label={m.passphrase()}
          type="password"
          autocomplete="current-password"
          required
          onInput={(event) => setPassphrase(event.currentTarget.value)}
        />
        <Button type="submit" variant="primary" class="mt-1 w-full" disabled={busy()}>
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
