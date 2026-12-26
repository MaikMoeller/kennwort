import { deviceEntryCode, deviceFingerprint, randomBytes, xwingKeyPair } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { pairingLink } from "../pairing/link.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { type AddDeviceDeps, AddDevicePage } from "./add-device-page.tsx";

// Issue 175 (P-04): the unlocked device's dialog says what the other device gets and sends nothing
// before the entry code and the passphrase are typed, whether the link was pasted or opened
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

/** An unlocked account, a pairing someone announced, and what the server was sent */
const SERVER = "https://kennwort.example";

const setup = async () => {
  const account = fakeApi();
  const session = createSession({ api: account, storage: memory(), derive });
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error("setup");
  flush();
  const keys = xwingKeyPair();
  const sent: Uint8Array[] = [];
  const api = {
    server: SERVER,
    keys: () => account.keys("signed-in-0"),
    announcePairing: async () => ({ id: "p1", pollToken: "t1" }),
    pairingKey: async () => keys.publicKey,
    answerPairing: async (_token: string, _id: string, pkg: Uint8Array) => {
      sent.push(pkg);
      return true;
    },
    confirmPairing: async () => true,
    // No company on this stand-in: the page offers no member to recover
    company: async () => undefined,
    members: async () => undefined,
  } as unknown as AddDeviceDeps;
  return { session, api, sent, keys, secret: randomBytes(32) };
};

const mount = (made: Awaited<ReturnType<typeof setup>>, link: string | undefined) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: vi.fn() } as unknown as Navigation;
  dispose = render(
    () => (
      <AddDevicePage nav={nav} session={made.session} api={made.api} link={link} derive={derive} />
    ),
    root,
  );
  flush();
  return root;
};

const field = (root: ParentNode, label: string) => {
  const found = [...root.querySelectorAll("label")].find((l) => l.textContent === label);
  return found ? (root.querySelector(`#${CSS.escape(found.htmlFor)}`) as HTMLInputElement) : null;
};
const type = (input: HTMLInputElement | null, value: string) => {
  if (!input) throw new Error("no field");
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
};
const submit = async (root: ParentNode, settled: () => boolean) => {
  root
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  for (let i = 0; i < 200 && !settled(); i++) {
    await new Promise((r) => setTimeout(r, 5));
    flush();
  }
};
const alert = (root: ParentNode) => root.querySelector("[role=alert]")?.textContent;
const code = (root: ParentNode) => root.querySelector("[data-testid=pairing-code]");

/** The link of a pairing whose one-time key is the one the stand-in hands out */
const linkOf = (made: Awaited<ReturnType<typeof setup>>, server = SERVER) => {
  const link = {
    id: "p1",
    fingerprint: deviceFingerprint(made.keys.publicKey),
    secret: made.secret,
    server,
  };
  return { link, text: pairingLink(link) };
};

describe("the add-device page", () => {
  it("says so when the new device is connected to another server or runs an older version", async () => {
    const made = await setup();
    const root = mount(made, undefined);
    const enter = async (text: string) => {
      type(field(root, "Link vom neuen Gerät"), text);
      await submit(root, () => !!alert(root));
      return alert(root);
    };
    const { text } = linkOf(made, "https://evil.example");
    expect(await enter(text)).toContain("mit einem anderen Server verbunden");
    const before = linkOf(made).text.replace(/&s=.*/, "");
    type(field(root, "Link vom neuen Gerät"), before);
    await submit(root, () => alert(root)?.includes("älteres Kennwort") ?? false);
    expect(alert(root)).toContain("Auf dem neuen Gerät läuft ein älteres Kennwort");
    expect(made.sent).toEqual([]);
  });

  it("says what the other device gets and sends nothing without the entry code", async () => {
    const made = await setup();
    const { link, text } = linkOf(made);
    const root = mount(made, undefined);
    expect(root.querySelector("[role=note]")?.textContent).toBe(
      "Das andere Gerät bekommt damit dein ganzes Konto mit allen Tresoren und muss jetzt vor dir liegen; hat dir jemand den Link oder den Code geschickt, brich ab.",
    );
    // A foreign server's page can look like a new device: the person can tell it by its address
    expect(root.textContent).toContain(
      "Zeigt sie ein Browser, muss in seiner Adresszeile genau kennwort.example stehen: davor höchstens https://, direkt danach nichts oder ein /. Sonst brich ab.",
    );
    type(field(root, "Link vom neuen Gerät"), text);
    // The member only clicks Connect
    await submit(root, () => !!alert(root));
    expect(alert(root)).toBe(
      "Der Gerätecode stimmt nicht. Er steht auf dem neuen Gerät unter dem QR-Code. Es wurde nichts gesendet.",
    );
    expect(made.sent).toEqual([]);

    const entry = deviceEntryCode(made.keys.publicKey, link.secret, SERVER, "p1");
    type(
      field(root, "Gerätecode vom neuen Gerät"),
      `${entry.slice(0, 4).toLowerCase()} ${entry.slice(4)}`,
    );
    type(field(root, "Deine Passphrase"), PASSPHRASE);
    await submit(root, () => !!code(root));
    expect(alert(root)).toBeUndefined();
    expect(code(root)?.textContent).toMatch(/^\d{3} \d{3}$/);
    expect(made.sent).toHaveLength(1);
  });

  // The attacker sends link and code in a message; pasted or opened, the passphrase is asked for
  it.each([
    ["pasted in the app", false],
    ["opened by the link", true],
  ])(
    "sends nothing for the link and the code without the passphrase, %s",
    async (_name, opened) => {
      const made = await setup();
      const { link, text } = linkOf(made);
      const fragment = text.slice(text.indexOf("#"));
      const root = mount(made, opened ? fragment : undefined);
      if (opened) expect(field(root, "Link vom neuen Gerät")?.value).toBe(fragment);
      else type(field(root, "Link vom neuen Gerät"), text);
      type(
        field(root, "Gerätecode vom neuen Gerät"),
        deviceEntryCode(made.keys.publicKey, link.secret, SERVER, "p1"),
      );
      await submit(root, () => !!alert(root));
      expect(alert(root)).toBe("Die Passphrase stimmt nicht. Es wurde nichts gesendet.");
      type(field(root, "Deine Passphrase"), "Falsche Worte hier drin");
      await submit(root, () => false);
      expect(alert(root)).toBe("Die Passphrase stimmt nicht. Es wurde nichts gesendet.");
      expect(made.sent).toEqual([]);

      type(field(root, "Deine Passphrase"), PASSPHRASE);
      await submit(root, () => !!code(root));
      expect(alert(root)).toBeUndefined();
      expect(made.sent).toHaveLength(1);
    },
  );
});

// The link and the code are no words: no spell check (some browsers ask a service on the net),
// no capital first letter, no autocorrect. Solid 2 leaves the attribute out for `false`
it("keeps the link and the device code from the browser's spell check", async () => {
  const root = mount(await setup(), undefined);
  for (const label of ["Link vom neuen Gerät", "Gerätecode vom neuen Gerät"]) {
    const input = field(root, label);
    expect(input?.getAttribute("spellcheck")).toBe("false");
    expect(input?.getAttribute("autocapitalize")).toBe("off");
    expect(input?.getAttribute("autocorrect")).toBe("off");
  }
});
