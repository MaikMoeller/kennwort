import { type Locale, setLocale } from "@kennwort/ui";
import { type JSX, render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { PopupOutcome } from "../account/popup-account.ts";
import { ConnectScreen } from "./connect-screen.tsx";
import { LockedScreen } from "./locked-screen.tsx";
import texts from "./popup.test-data.json";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  setLocale("de", { reload: false });
});

const mount = (locale: Locale, view: () => JSX.Element) => {
  setLocale(locale, { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view, root);
  return root;
};

const field = (root: HTMLElement, label: string) => {
  const id = [...root.querySelectorAll("label")].find((l) => l.textContent === label)?.htmlFor;
  return root.querySelector(`#${CSS.escape(id ?? "")}`) as HTMLInputElement;
};
const button = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent === label);
const type = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  flush();
};

it.each(["de", "en"] as const)(
  "shows the locked state in %s with the passphrase as the one primary action",
  (locale) => {
    const root = mount(locale, () => (
      <LockedScreen
        server="https://kennwort.weber-haustechnik.test"
        onUnlock={async () => ({ ok: true })}
        onOther={async () => ({ ok: true })}
        onNewKey={() => {}}
      />
    ));
    const text = texts[locale];
    expect(root.querySelector("h1")?.textContent).toBe(text.lockedTitle);
    expect(root.textContent).toContain("kennwort.weber-haustechnik.test");
    expect(field(root, text.passphrase).type).toBe("password");
    const buttons = [...root.querySelectorAll("button")];
    const reveal = locale === "de" ? "Passphrase aufdecken" : "Reveal Passphrase";
    expect(buttons.map((b) => b.textContent)).toEqual([reveal, text.unlock, text.other]);
    expect(buttons.filter((b) => b.className.includes("bg-primary"))).toHaveLength(1);
  },
);

it("unlocks with the passphrase and says why it did not work", async () => {
  const onUnlock = vi.fn(
    async (_passphrase: string): Promise<PopupOutcome> => ({
      ok: false,
      error: "wrong-passphrase",
    }),
  );
  const onOther = vi.fn(async (): Promise<PopupOutcome> => ({ ok: false, error: "not-forgotten" }));
  const onNewKey = vi.fn();
  const root = mount("de", () => (
    <LockedScreen
      server="https://kennwort.test"
      onUnlock={onUnlock}
      onOther={onOther}
      onNewKey={onNewKey}
    />
  ));
  type(field(root, texts.de.passphrase), "Pumpe Kessel Rohr Ventil");
  root.querySelector("form")?.requestSubmit();
  await settle();
  expect(onUnlock).toHaveBeenCalledWith("Pumpe Kessel Rohr Ventil");
  expect(root.querySelector("[role=alert]")?.textContent).toBe(texts.de.wrongPassphrase);
  // #269: the Secret Key kept here may be an old one, so the way to enter the new one is right there
  button(root, texts.de.newKey)?.click();
  expect(onNewKey).toHaveBeenCalledOnce();
  button(root, texts.de.other)?.click();
  await settle();
  expect(onOther).toHaveBeenCalledOnce();
  expect(root.querySelector("[role=alert]")?.textContent).toBe(texts.de.notForgotten);
  expect(button(root, texts.de.newKey)).toBeUndefined();
});

it.each(["de", "en"] as const)(
  "asks for server, account ID, Secret Key and passphrase in %s",
  async (locale) => {
    const onConnect = vi.fn(
      async (): Promise<PopupOutcome> => ({ ok: false, error: "insecure-server" }),
    );
    const root = mount(locale, () => <ConnectScreen onConnect={onConnect} />);
    const text = texts[locale];
    expect(root.querySelector("h1")?.textContent).toBe(text.connectTitle);
    type(field(root, text.server), "http://kennwort.test");
    type(field(root, text.accountId), "AAAAAAAAAAAAAAAAAAAAAA");
    type(field(root, text.secretKey), "A3-ABCDEF");
    type(field(root, text.passphrase), "Pumpe Kessel Rohr Ventil");
    expect(field(root, text.passphrase).type).toBe("password");
    root.querySelector("form")?.requestSubmit();
    await settle();
    expect(onConnect).toHaveBeenCalledWith({
      server: "http://kennwort.test",
      accountId: "AAAAAAAAAAAAAAAAAAAAAA",
      secretKey: "A3-ABCDEF",
      passphrase: "Pumpe Kessel Rohr Ventil",
    });
    expect(root.querySelector("[role=alert]")?.textContent).toBe(text.insecureServer);
  },
);

// #278: what goes to the server stands before the button that sends it, with the privacy page
it.each([
  ["de", "Dein Server bekommt", "Datenschutz"],
  ["en", "Your server receives", "Privacy"],
] as const)("says before connecting what the server receives in %s", (locale, start, link) => {
  const root = mount(locale, () => <ConnectScreen onConnect={async () => ({ ok: true })} />);
  const privacy = root.querySelector("form a");
  expect(privacy?.textContent).toBe(link);
  expect(privacy?.getAttribute("href")).toBe(
    "https://kennwort.app/datenschutz.html#browser-erweiterung",
  );
  expect(privacy?.parentElement?.textContent).toContain(start);
  const submit = root.querySelector("button[type=submit]") as Element;
  expect(
    (privacy as Element).compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

// #192: every field is on the screen here, so the message names them all
it.each(["de", "en"] as const)(
  "names the fields that may be wrong when connecting in %s",
  async (locale) => {
    const root = mount(locale, () => (
      <ConnectScreen onConnect={async () => ({ ok: false, error: "wrong-passphrase" })} />
    ));
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(root.querySelector("[role=alert]")?.textContent).toBe(texts[locale].wrongConnect);
  },
);

// Account ID and Secret Key are no words: no spell check (some browsers ask a service on the net),
// no capital first letter, no autocorrect. Solid 2 leaves the attribute out for `false`
it("keeps account ID and Secret Key from the browser's spell check", () => {
  const root = mount("de", () => <ConnectScreen onConnect={async () => ({ ok: true })} />);
  for (const label of [texts.de.accountId, texts.de.secretKey]) {
    const input = field(root, label);
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("autocorrect")).toBe("off");
  }
});

// #269: the same screen for a new Secret Key of the account this device knows
it.each(["de", "en"] as const)(
  "asks a known account for the new Secret Key and the passphrase in %s",
  async (locale) => {
    const onConnect = vi.fn(async (): Promise<PopupOutcome> => ({ ok: true }));
    const onBack = vi.fn();
    const known = { server: "https://kennwort.test", accountId: "AAAAAAAAAAAAAAAAAAAAAA" };
    const root = mount(locale, () => (
      <ConnectScreen known={known} onConnect={onConnect} onBack={onBack} />
    ));
    const text = texts[locale];
    expect(root.querySelector("h1")?.textContent).toBe(text.newKey);
    expect(field(root, text.server).value).toBe(known.server);
    expect(field(root, text.accountId).value).toBe(known.accountId);
    expect(field(root, text.secretKey).value).toBe("");
    type(field(root, text.secretKey), "K1-NEW");
    type(field(root, text.passphrase), "Pumpe Kessel Rohr Ventil");
    root.querySelector("form")?.requestSubmit();
    await settle();
    expect(onConnect).toHaveBeenCalledWith({
      ...known,
      secretKey: "K1-NEW",
      passphrase: "Pumpe Kessel Rohr Ventil",
    });
    button(root, text.back)?.click();
    expect(onBack).toHaveBeenCalledOnce();
  },
);

// #325: the first thing to type goes into the field without a click
it("starts in the passphrase, and with a known account in its new Secret Key", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: hover)" }));
  try {
    const ok = async () => ({ ok: true }) as const;
    const server = "https://kennwort.weber-haustechnik.test";
    const locked = mount("de", () => (
      <LockedScreen server={server} onUnlock={ok} onOther={ok} onNewKey={() => {}} />
    ));
    flush();
    expect(document.activeElement).toBe(field(locked, texts.de.passphrase));
    dispose();
    const known = { server, accountId: "AAAAAAAAAAAAAAAAAAAAAA" };
    const connect = mount("de", () => <ConnectScreen known={known} onConnect={ok} />);
    flush();
    expect(document.activeElement).toBe(field(connect, texts.de.secretKey));
  } finally {
    vi.unstubAllGlobals();
  }
});

it("ignores a second submit while unlocking or connecting is still pending", async () => {
  let resolveUnlock!: (value: PopupOutcome) => void;
  const onUnlock = vi.fn(
    () =>
      new Promise<PopupOutcome>((resolve) => {
        resolveUnlock = resolve;
      }),
  );
  const locked = mount("de", () => (
    <LockedScreen
      server="https://kennwort.test"
      onUnlock={onUnlock}
      onOther={async () => ({ ok: true })}
      onNewKey={() => {}}
    />
  ));
  type(field(locked, texts.de.passphrase), "Pumpe Kessel Rohr Ventil");
  const lockedForm = locked.querySelector("form") as HTMLFormElement;
  lockedForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  lockedForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(onUnlock).toHaveBeenCalledOnce();
  resolveUnlock({ ok: true });
  await settle();
  dispose();

  let resolveConnect!: (value: PopupOutcome) => void;
  const onConnect = vi.fn(
    () =>
      new Promise<PopupOutcome>((resolve) => {
        resolveConnect = resolve;
      }),
  );
  const connect = mount("de", () => <ConnectScreen onConnect={onConnect} />);
  const connectForm = connect.querySelector("form") as HTMLFormElement;
  connectForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  connectForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(onConnect).toHaveBeenCalledOnce();
  resolveConnect({ ok: true });
  await settle();
});
