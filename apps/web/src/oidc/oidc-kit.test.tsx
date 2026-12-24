import { type AccountUpload, encodeBytes, signPolicy } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { OidcPage } from "./oidc-page.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const root = ed25519KeyPair(new Uint8Array(32).fill(9));
const companyId = new Uint8Array(16).fill(4);

it("the kit after a sign-up with the identity provider names the company its policy signs", async () => {
  setLocale("de", { reload: false });
  let state: ReturnType<typeof stateServer> | undefined;
  const base = fakeApi();
  const session = createSession({
    api: fakeApi({
      enrolOidc: async (ticket, upload) => {
        state = stateServer(upload as AccountUpload);
        return base.enrolOidc(ticket, upload);
      },
    }),
    storage: memory(),
    derive,
  });
  const policy = signPolicy(root.secretKey, {
    companyId,
    version: 3,
    lockAfterMinutes: 5,
    companyRecovery: { enabled: false },
    name: "Fliesen Krüger",
  });
  const api = {
    redeemTicket: async () => ({
      ok: true as const,
      value: { kind: "enrol" as const, name: null, rootPublicKey: root.publicKey },
    }),
    company: async () => ({
      id: encodeBytes(companyId),
      rootPublicKey: root.publicKey,
      policy,
      recoveryPublicKey: null,
    }),
    savePolicy: async () => true,
    keys: async (t: string) => state?.deps.keys(t),
    writeState: async (t: string, s: Uint8Array, c: number) => state?.deps.writeState(t, s, c),
  } as never;
  const element = document.createElement("div");
  document.body.append(element);
  dispose = render(
    () => (
      <OidcPage
        nav={{ go() {}, replace() {} } as never}
        session={session}
        api={api}
        hash="#ticket=ticket"
      />
    ),
    element,
  );
  const wait = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1));
    flush();
  };
  await wait();
  for (const f of element.querySelectorAll<HTMLInputElement>("input[type=password]")) {
    f.value = PASSPHRASE;
    f.dispatchEvent(new Event("input", { bubbles: true }));
  }
  flush();
  element.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await wait();
  expect(element.querySelector("[data-testid=kit-company]")?.textContent).toBe("Fliesen Krüger");
});
