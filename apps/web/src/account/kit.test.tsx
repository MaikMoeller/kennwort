import { setLocale } from "@kennwort/ui";
import { type JSX, render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canPrint } from "../kit/kit-sheet.tsx";
import type { Navigation } from "../navigation.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession, type Session } from "../session/session.ts";
import { KitContent } from "./kit.tsx";
import { UnlockPage } from "./unlock-page.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const mount = (view: () => JSX.Element) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view, root);
  flush();
  return root;
};
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);

const keys = {
  accountId: new Uint8Array(16).fill(1),
  secretKey: new Uint8Array(16).fill(2),
  recoveryKey: new Uint8Array(32).fill(3),
};

// #192: words a small business understands, and paper at one click
describe("the kit", () => {
  const show = (print = vi.fn()) => ({
    print,
    root: mount(() => (
      <KitContent keys={keys} company="Fliesen Krüger" remembered onDone={() => {}} print={print} />
    )),
  });
  const sheet = () => document.querySelector(".kennwort-print");

  it("says for each of the three values what it is for", () => {
    const { root } = show();
    const purpose = (id: string) =>
      root.querySelector(`[data-testid="${id}"]`)?.previousElementSibling?.textContent;
    expect(purpose("account-id")).toBe("Sagt einem neuen Gerät, welches Konto deins ist.");
    expect(purpose("secret-key")).toContain("auf allen deinen Geräten derselbe");
    expect(purpose("recovery-key")).toContain("wenn du deine Passphrase vergessen hast");
  });

  it("prints from a sheet beside the app that holds the same values", () => {
    const { root, print } = show();
    button(root, "Drucken")?.click();
    expect(print).toHaveBeenCalledOnce();
    expect(root.contains(sheet())).toBe(false);
    for (const id of ["account-id", "secret-key", "recovery-key", "kit-company"])
      expect(sheet()?.textContent).toContain(
        root.querySelector(`[data-testid="${id}"]`)?.textContent,
      );
  });

  it("leaves nothing of the sheet behind once the kit is gone", () => {
    show();
    expect(sheet()).not.toBeNull();
    dispose();
    flush();
    expect(sheet()).toBeNull();
  });

  it("offers printing in browsers only: the mobile app's webview has no print dialog", () => {
    expect(canPrint("production")).toBe(true);
    expect(canPrint("mobile")).toBe(false);
  });
});

describe("a refused unlock names only what the screen asks for (#192)", () => {
  const refused = async (session: Session) => {
    const nav = { go: vi.fn() } as unknown as Navigation;
    const root = mount(() => <UnlockPage nav={nav} session={session} />);
    // Typed, but wrong: a field left empty has its own words (#325)
    for (const input of root.querySelectorAll("input")) {
      input.value = "falsch";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    flush();
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => {
      flush();
      expect(root.querySelector('[role="alert"]')).not.toBeNull();
    });
    return root.querySelector('[role="alert"]')?.textContent;
  };

  it("the passphrase alone on a device that knows the account", async () => {
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    await session.setUp("richtiger-code", PASSPHRASE);
    session.lock();
    const text = await refused(session);
    expect(text).toContain("Passphrase stimmt nicht");
    expect(text).not.toMatch(/Geräteschlüssel|Secret Key|Konto-ID/);
  });

  it("all three fields on a new device", async () => {
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    expect(await refused(session)).toBe("Konto-ID, Geräteschlüssel oder Passphrase stimmt nicht.");
  });
});
