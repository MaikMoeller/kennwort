// First of all: Zod decides at each schema's definition whether to compile it with eval (P-16, CSP)
import "./without-eval.ts";
import "@kennwort/ui/styles.css";
import { callerOf, createApi } from "@kennwort/client/session/api.ts";
import { deviceIdentity } from "@kennwort/client/session/device-identity.ts";
import { linkCalls } from "@kennwort/client/session/links-api.ts";
import { getLocale, resumeClearing } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { App } from "./app.tsx";
import type { InApp } from "./mobile/start.tsx";
import { createNavigation, takeStartFragment } from "./navigation.ts";
import { indexedDbKeyValue } from "./offline/idb.ts";
import { createLocalCopy } from "./offline/local-copy.ts";
import { ownServer, setOwnServer } from "./own-server.ts";
import { preloadWhenIdle } from "./parts/parts.ts";
import { browserWebAuthn } from "./session/passkey.ts";
import { createSession } from "./session/session.ts";
import { watchForUpdates } from "./sw/register.ts";
import { UpdateNotice } from "./sw/update-notice.tsx";
import { applyTheme, readTheme } from "./theme.ts";

const root = document.getElementById("root");
if (root) {
  document.documentElement.lang = getLocale();
  applyTheme(readTheme(globalThis.localStorage), document.documentElement, globalThis.localStorage);
  // A secret copied before the page was loaded anew is still cleared from the clipboard (K-803)
  resumeClearing(globalThis.sessionStorage);
  // Created once, outside JSX: a prop expression is a getter and would run on every read
  const nav = createNavigation();
  // Before anything renders: a link's secret leaves the address at once (P-04, P-12)
  const hash = takeStartFragment(nav);
  const [updateReady, setUpdateReady] = createSignal(false);
  /** `server`: the address `send` connects to, the only source of ownServer() */
  const start = (send: typeof fetch, server: string, app?: InApp) => {
    setOwnServer(server);
    // Ciphertext only, to unlock and read without the server (K-308 part b)
    const copy = createLocalCopy(indexedDbKeyValue(globalThis.indexedDB));
    const identity = deviceIdentity(globalThis.localStorage, navigator.userAgent);
    const api = createApi(copy.fetch(send), ownServer(), identity);
    const call = callerOf(send, identity);
    const session = createSession({
      api,
      storage: globalThis.localStorage,
      copy,
      passkeys: { call, webAuthn: browserWebAuthn(), api },
      biometric: app?.biometric.connect({ call, deviceId: identity.id }),
    });
    // A one-time link is fetched without the device naming itself: the recipient has no account
    const { fetchLink } = linkCalls(callerOf(send, undefined));
    render(
      () => (
        <>
          <App
            nav={nav}
            session={session}
            api={api}
            hash={hash}
            copy={copy}
            fetchLink={fetchLink}
            autofill={app?.autofill}
            biometric={app?.biometric.views}
          />
          <UpdateNotice ready={updateReady()} onReload={() => location.reload()} />
        </>
      ),
      root,
    );
    preloadWhenIdle();
  };
  // In the mobile app the server is the one set up at the first start (mobile/start.tsx). Imported
  // here and not above, so the web build leaves all of it out, with the autofill's domain list
  if (import.meta.env.MODE === "mobile")
    void import("./mobile/start.tsx").then(({ startInApp }) => startInApp(root, start));
  // Its own origin serves the app and the API
  else start(fetch, location.origin);
  // Only a production build has a signed release to check (P-16); the dev server has none, and the
  // mobile app's build (Vite mode "mobile", K-801) is updated by its store, never by a worker
  if (import.meta.env.PROD && import.meta.env.MODE !== "mobile" && "serviceWorker" in navigator) {
    void watchForUpdates({
      container: navigator.serviceWorker,
      document,
      repeat: (run, ms) => setInterval(run, ms),
      onReady: () => setUpdateReady(true),
    });
  }
}
