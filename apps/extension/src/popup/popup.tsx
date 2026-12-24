/**
 * The popup (K-402): connect, unlock, or the open account, in the frame of DESIGN.md. Which one
 * follows the account in the session area (account/popup-account.ts); the page's host comes from
 * the active tab once the popup is open (page/current-page.ts).
 */

import { pageHost } from "@kennwort/client/autofill/matches.ts";
import { encodeBytes } from "@kennwort/core";
import { createToasts } from "@kennwort/ui";
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import type { ConnectInput, PopupAccount } from "../account/popup-account.ts";
import { ConnectScreen } from "./connect-screen.tsx";
import { LockedScreen } from "./locked-screen.tsx";
import type { SettingsDeps } from "./settings-panel.tsx";
import { Shell } from "./shell.tsx";
import { VaultScreen } from "./vault-screen.tsx";

export const Popup = (props: {
  account: PopupAccount;
  /** The address of the page in the active tab, if the browser reveals it */
  pageUrl: () => Promise<string | undefined>;
  settings: SettingsDeps;
}) => {
  const toasts = createToasts();
  const [host, setHost] = createSignal<string>();
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  // The locked screen gave way to the fields for a new Secret Key
  const [newKey, setNewKey] = createSignal(false);
  const connectAgain = async (input: ConnectInput) => {
    const result = await props.account.connect(input);
    if (result.ok) setNewKey(false);
    return result;
  };
  const open = () => props.account.phase() === "open";
  onSettled(() => {
    void props.account.restore();
    void props.pageUrl().then((url) => setHost(pageHost(url)));
  });
  return (
    <Shell
      toasts={toasts}
      onLock={
        open()
          ? () => {
              // The next unlock shows the entries, not the settings left open
              setSettingsOpen(false);
              void props.account.lock();
            }
          : undefined
      }
      settings={
        open()
          ? { open: settingsOpen(), onToggle: () => setSettingsOpen(!settingsOpen()) }
          : undefined
      }
      onUse={() => props.account.touch()}
    >
      <Switch>
        <Match when={props.account.phase() === "connect"}>
          <ConnectScreen onConnect={props.account.connect} />
        </Match>
        <Match when={props.account.phase() === "locked" && props.account.device()}>
          {(device) => (
            <Show
              when={newKey()}
              fallback={
                <LockedScreen
                  server={device().server}
                  onUnlock={props.account.unlock}
                  onOther={props.account.forget}
                  onNewKey={() => setNewKey(true)}
                />
              }
            >
              <ConnectScreen
                known={{ server: device().server, accountId: encodeBytes(device().accountId) }}
                onConnect={connectAgain}
                onBack={() => setNewKey(false)}
              />
            </Show>
          )}
        </Match>
        <Match when={props.account.phase() === "open"}>
          <VaultScreen
            account={props.account}
            host={host}
            toasts={toasts}
            settings={props.settings}
            settingsOpen={settingsOpen()}
            onSettingsClose={() => setSettingsOpen(false)}
          />
        </Match>
      </Switch>
      <Show when={props.account.phase() === "starting"}>
        <main class="flex-1" />
      </Show>
    </Shell>
  );
};
