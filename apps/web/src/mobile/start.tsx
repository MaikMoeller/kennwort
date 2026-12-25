/**
 * Starting the web app inside the mobile app (Vite mode "mobile", K-801): with the origin stored at
 * the first start, or after asking for it (server-setup.tsx). Every API call then goes through
 * serverFetch to that origin only, and through the Rust side (native-send.ts), never from the
 * webview itself: its CSP keeps `connect-src 'self'`. main.tsx imports this file in that mode only:
 * it brings the autofill's Public Suffix List, which the web app has no use for (K-802, #275).
 */
import { serverFetch } from "@kennwort/client/session/server-fetch.ts";
import { render } from "@solidjs/web";
import type { AutofillHost } from "../app.tsx";
import { nativeAutofill } from "./autofill-native.ts";
import { autofillHost } from "./autofill-sheet.tsx";
import { appServer, type Invoke, nativeSend, tauriInvoke } from "./native-send.ts";
import { type Channels, nativeStream, tauriChannels } from "./native-stream.ts";
import { ServerSetup } from "./server-setup.tsx";

/** The app's fetch for one origin: the webview's checks first, then Rust's; live streams too */
export const appFetch = (
  origin: string,
  invoke: Invoke,
  channels: Channels | undefined = tauriChannels(),
): typeof fetch =>
  serverFetch(origin, nativeSend(origin, invoke, channels && nativeStream(invoke, channels)));

export const startInApp = async (
  root: HTMLElement,
  start: (send: typeof fetch, autofill?: AutofillHost) => void,
  invoke: Invoke | undefined = tauriInvoke(),
) => {
  // Outside the Tauri shell nothing can reach a server: no IPC, and connect-src is 'self'
  if (!invoke) return;
  const autofill = autofillHost(nativeAutofill(invoke));
  const server = appServer(invoke);
  const stored = await server.stored();
  if (stored) return start(appFetch(stored, invoke), autofill);
  const dispose = render(
    () => (
      <ServerSetup
        server={server}
        onReady={(origin) => {
          dispose();
          start(appFetch(origin, invoke), autofill);
        }}
      />
    ),
    root,
  );
};
