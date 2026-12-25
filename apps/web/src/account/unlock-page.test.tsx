import { encodeBytes } from "@kennwort/core";
import { formatSecretKey } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNavigation } from "../navigation.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { NotRemembered } from "./not-remembered.tsx";
import { RecoverPage } from "./recover-page.tsx";
import { UnlockPage } from "./unlock-page.tsx";

const OTHER = "Rohr Zange Ventil Kessel";
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("UnlockPage on a device that remembers someone else's account", () => {
  // P-12: whoever renewed the keys here before someone else unlocked types the old kit's values
  it("takes account ID and Secret Key after „Anderes Konto“", async () => {
    setLocale("de", { reload: false });
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    const first = await session.setUp("richtiger-code", PASSPHRASE);
    if (!first.ok) throw new Error(first.error);
    expect((await session.setUp("richtiger-code", OTHER)).ok).toBe(true);
    session.lock();
    flush();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <UnlockPage nav={createNavigation(window)} session={session} />, root);
    flush();
    expect(root.querySelectorAll("input")).toHaveLength(1);
    const button = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "Anderes Konto",
    );
    button?.click();
    flush();
    const { accountId, secretKey } = first.value;
    const values = [encodeBytes(accountId), formatSecretKey(secretKey), PASSPHRASE];
    const inputs = [...root.querySelectorAll("input")];
    expect(inputs).toHaveLength(3);
    for (const [i, input] of inputs.entries()) {
      input.value = values[i] as string;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    flush();
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    flush();
    expect(session.accountIdText()).toBe(encodeBytes(accountId));
    expect(session.opened()).toBeDefined();
  });

  it("goes back to the remembered account", async () => {
    setLocale("de", { reload: false });
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    expect((await session.setUp("richtiger-code", PASSPHRASE)).ok).toBe(true);
    session.lock();
    flush();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <UnlockPage nav={createNavigation(window)} session={session} />, root);
    flush();
    const click = (text: string) => {
      [...root.querySelectorAll("button")].find((b) => b.textContent === text)?.click();
      flush();
    };
    click("Anderes Konto");
    for (const input of root.querySelectorAll("input")) {
      input.value = "K1-falsch";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    flush();
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    flush();
    expect(root.textContent).toContain("Konto-ID, Geräteschlüssel oder Passphrase stimmt nicht.");
    click("Zurück zum gemerkten Konto");
    expect(root.querySelectorAll("input")).toHaveLength(1);
    expect(root.textContent).not.toContain("stimmt nicht");
    expect(root.textContent).toContain("Anderes Konto");
  });

  it("a device that remembers another account, or none, says so once open", async () => {
    setLocale("de", { reload: false });
    const storage = { ...memory(), setItem: () => undefined };
    const session = createSession({ api: fakeApi(), storage, derive });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <NotRemembered session={session} />, root);
    flush();
    expect(root.textContent).toBe("");
    expect((await session.setUp("richtiger-code", PASSPHRASE)).ok).toBe(true);
    flush();
    expect(root.textContent).toContain("konnte sich dein Konto nicht merken");
    root.querySelector("button")?.click();
    flush();
    expect(root.textContent).toBe("");
  });
});

describe("typing right away and empty fields (#325)", () => {
  const mouse = (there: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: there && query === "(hover: hover)",
    }));
  const show = (page: "unlock" | "recover", session: ReturnType<typeof createSession>) => {
    setLocale("de", { reload: false });
    const root = document.body.appendChild(document.createElement("div"));
    const nav = createNavigation(window);
    dispose = render(
      () =>
        page === "unlock" ? (
          <UnlockPage nav={nav} session={session} />
        ) : (
          <RecoverPage nav={nav} session={session} />
        ),
      root,
    );
    flush();
    return {
      root,
      type: (nth: number, value: string) => {
        const input = root.querySelectorAll("input")[nth] as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        flush();
      },
      submit: () => {
        root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
        flush();
        return root.querySelector('[role="alert"]')?.textContent;
      },
    };
  };
  const empty = () => createSession({ api: fakeApi(), storage: memory(), derive });
  const locked = async () => {
    const session = empty();
    expect((await session.setUp("richtiger-code", PASSPHRASE)).ok).toBe(true);
    session.lock();
    flush();
    return session;
  };

  it("starts in the passphrase, and in the account ID after „Anderes Konto“", async () => {
    mouse(true);
    const { root } = show("unlock", await locked());
    expect(document.activeElement).toBe(root.querySelector('input[type="password"]'));
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Anderes Konto")?.click();
    flush();
    expect(root.querySelectorAll("input")).toHaveLength(3);
    expect(document.activeElement).toBe(root.querySelector("input"));
  });

  it("leaves the keyboard of a phone closed (#164)", async () => {
    mouse(false);
    show("unlock", await locked());
    expect(document.activeElement).toBe(document.body);
  });

  it("names the first empty field instead of calling it wrong", async () => {
    const page = show("unlock", empty());
    expect(page.root.querySelector("h1")?.textContent).toBe("Mit Notfall-Blatt anmelden");
    expect(page.submit()).toBe("Gib die Konto-ID ein.");
    page.type(0, "abc");
    expect(page.submit()).toBe("Gib den Geräteschlüssel (Secret Key) ein.");
    page.type(1, "K1-abc");
    expect(page.submit()).toBe("Gib deine Passphrase ein.");
    dispose();
    expect(show("unlock", await locked()).submit()).toBe("Gib deine Passphrase ein.");
  });

  it("does the same for a forgotten passphrase, and says that the new one is meant", () => {
    const page = show("recover", empty());
    expect(page.root.textContent).toContain("Neue Passphrase wiederholen");
    expect(page.submit()).toBe("Gib die Konto-ID ein.");
    page.type(0, "abc");
    expect(page.submit()).toBe("Gib den Wiederherstellungsschlüssel (Recovery Key) ein.");
  });
});

// #326: the error stands at the field when it is certain which one is wrong
describe("where the unlock page shows an error", () => {
  const open = async (link?: { accountId: string; secretKey: string }) => {
    setLocale("de", { reload: false });
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    const made = await session.setUp("richtiger-code", PASSPHRASE);
    if (!made.ok) throw new Error(made.error);
    session.lock();
    flush();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <UnlockPage nav={createNavigation(window)} session={session} link={link} />,
      root,
    );
    flush();
    const submit = async (passphrase: string) => {
      const input = root.querySelector<HTMLInputElement>("input[type=password]");
      if (!input) throw new Error("no field");
      input.value = passphrase;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      flush();
      root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      flush();
      return root.querySelector('[role="alert"]');
    };
    return { root, submit, made: made.value };
  };

  it("marks the passphrase on a known device, each time it is wrong", async () => {
    const { root, submit } = await open();
    for (const typed of ["", OTHER, OTHER]) {
      root.querySelector<HTMLElement>("button[type=submit]")?.focus();
      const alert = await submit(typed);
      const field = root.querySelector("input");
      expect(field?.getAttribute("aria-invalid")).toBe("true");
      expect(field?.getAttribute("aria-describedby")).toBe(alert?.id);
      expect(document.activeElement).toBe(field);
    }
  });

  it("marks no field when any of the three can be the wrong one", async () => {
    const device = await open();
    const { accountId, secretKey } = device.made;
    dispose();
    const link = { accountId: encodeBytes(accountId), secretKey: formatSecretKey(secretKey) };
    const { root, submit } = await open(link);
    expect((await submit(OTHER))?.textContent).toBe(
      "Konto-ID, Geräteschlüssel oder Passphrase stimmt nicht.",
    );
    expect(root.querySelector("[aria-invalid]")).toBeNull();
  });
});

describe("where the page for a forgotten passphrase shows an error", () => {
  it("marks the empty field, and none when account ID or Recovery Key can be the wrong one", async () => {
    setLocale("de", { reload: false });
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <RecoverPage nav={createNavigation(window)} session={session} />, root);
    flush();
    const inputs = [...root.querySelectorAll("input")];
    const submit = (values: string[]) => {
      for (const [i, value] of values.entries()) {
        const input = inputs[i] as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      flush();
      root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
      flush();
      return root.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.labels?.[0]
        ?.textContent;
    };
    expect(submit([])).toBe("Konto-ID");
    expect(submit(["konto"])).toBe("Wiederherstellungsschlüssel (Recovery Key)");
    expect(submit(["konto", "R1-falsch"])).toBeUndefined();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      "Konto-ID oder Wiederherstellungsschlüssel stimmt nicht.",
    );
  });
});
