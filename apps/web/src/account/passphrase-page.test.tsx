import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { createNavigation } from "../navigation.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { PassphrasePage } from "./passphrase-page.tsx";

// Issue #185: Einstellungen → Passphrase ändern, against a server in memory
const NEW = "Rohr Zange Ventil Kessel";
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 200; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
};

const page = async () => {
  setLocale("de", { reload: false });
  const server = fakeApi();
  const sent: unknown[] = [];
  const api = {
    ...server,
    changePassphrase: async (...args: Parameters<typeof server.changePassphrase>) => {
      sent.push(args[1]);
      return server.changePassphrase(...args);
    },
  };
  const session = createSession({ api, storage: memory(), derive });
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  session.lock();
  expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => (
      <PassphrasePage nav={createNavigation(window)} session={session} api={api} derive={derive} />
    ),
    root,
  );
  flush();
  const fields = () => [...root.querySelectorAll<HTMLInputElement>("input[type=password]")];
  const submit = async (current: string, next: string, repeated = next) => {
    for (const [i, value] of [current, next, repeated].entries()) {
      const input = fields()[i];
      if (!input) throw new Error("no field");
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    flush();
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
  };
  const alert = () => root.querySelector('[role="alert"]')?.textContent;
  return { root, session, sent, submit, alert, fields };
};

describe("PassphrasePage", () => {
  it("asks for the current passphrase and the new one twice, and says what stays", async () => {
    const { root, fields } = await page();
    expect(root.querySelector("h1")?.textContent).toBe("Passphrase ändern");
    expect([...root.querySelectorAll("label")].map((label) => label.textContent)).toEqual([
      "Aktuelle Passphrase",
      "Neue Passphrase",
      "Neue Passphrase wiederholen",
    ]);
    expect(fields().map((field) => field.autocomplete)).toEqual([
      "current-password",
      "new-password",
      "new-password",
    ]);
    expect(root.textContent).toContain(
      "Geräteschlüssel (Secret Key), dein Notfall-Blatt (Recovery Kit) und deine Passkeys bleiben",
    );
    expect(root.textContent).toContain("Mindestens vier verschiedene Wörter oder 16 Zeichen");
  });

  it("refuses „a b c d“, a common password, a repetition that differs and the same passphrase", async () => {
    const { submit, alert, sent } = await page();
    await submit(PASSPHRASE, "a b c d");
    expect(alert()).toContain("zu kurz");
    await submit(PASSPHRASE, "passwort passwort passwort passwort");
    expect(alert()).toContain("zu leicht zu erraten");
    await submit(PASSPHRASE, NEW, "Rohr Zange Ventil Kessel!");
    expect(alert()).toBe("Die beiden Passphrasen sind nicht gleich.");
    await submit(PASSPHRASE, PASSPHRASE);
    expect(alert()).toBe("Die neue Passphrase ist dieselbe wie die aktuelle.");
    expect(sent).toEqual([]);
  });

  it("names a wrong current passphrase and sends nothing", async () => {
    const { submit, alert, sent, root } = await page();
    await submit("Vertippt Wasser Licht Kupfer", NEW);
    expect(alert()).toBe("Die Passphrase stimmt nicht.");
    expect(sent).toEqual([]);
    expect(root.querySelector('[role="status"]')).toBeNull();
  });

  it("changes it: the form goes, and only the new passphrase unlocks", async () => {
    const { submit, root, session, sent, fields } = await page();
    await submit(PASSPHRASE, NEW);
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      "Ab jetzt entsperrt nur noch die neue.",
    );
    expect(fields()).toEqual([]);
    expect(sent).toHaveLength(1);
    session.lock();
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "wrong-passphrase" });
    expect(await session.unlock(NEW)).toEqual({ ok: true, value: true });
  });

  it("says when the server refuses, and keeps the form", async () => {
    const { submit, alert, fields, session } = await page();
    session.lock();
    flush();
    await submit(PASSPHRASE, NEW);
    expect(alert()).toBe("Das hat nicht geklappt. Versuch es noch einmal.");
    expect(fields()).toHaveLength(3);
  });

  // #326: the error at the field it is about
  it("marks the current passphrase when it is wrong, else the new one", async () => {
    const p = await page();
    const label = () =>
      p.root.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.labels?.[0]?.textContent;
    await p.submit("Falsche Worte hier drin", NEW);
    expect(label()).toBe("Aktuelle Passphrase");
    await p.submit(PASSPHRASE, PASSPHRASE);
    expect(label()).toBe("Neue Passphrase");
    await p.submit(PASSPHRASE, NEW, "anders");
    expect(label()).toBe("Neue Passphrase wiederholen");
  });

  it("ignores a second submit while changing the passphrase is still pending", async () => {
    setLocale("de", { reload: false });
    const server = fakeApi();
    let release!: () => void;
    let calls = 0;
    const api = {
      ...server,
      changePassphrase: async (...args: Parameters<typeof server.changePassphrase>) => {
        calls += 1;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return server.changePassphrase(...args);
      },
    };
    const session = createSession({ api, storage: memory(), derive });
    const made = await session.setUp("richtiger-code", PASSPHRASE);
    if (!made.ok) throw new Error(made.error);
    session.lock();
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <PassphrasePage
          nav={createNavigation(window)}
          session={session}
          api={api}
          derive={derive}
        />
      ),
      root,
    );
    flush();
    const inputs = [...root.querySelectorAll<HTMLInputElement>("input[type=password]")];
    for (const [i, value] of [PASSPHRASE, NEW, NEW].entries()) {
      const input = inputs[i];
      if (!input) throw new Error("no field");
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    flush();
    const form = root.querySelector("form") as HTMLFormElement;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(calls).toBe(1);
    release();
    await settle();
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      "Ab jetzt entsperrt nur noch die neue.",
    );
  });
});
