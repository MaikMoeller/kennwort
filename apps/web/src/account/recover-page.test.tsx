// Issue #322, P-12: what the page shows of the new kit while the server has not answered yet
import { encodeBytes } from "@kennwort/core";
import { formatRecoveryKey, parseRecoveryKey } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { RecoverPage } from "./recover-page.tsx";

const NEW = "Rohr Zange Ventil Kessel";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  flush();
};

type Server = ReturnType<typeof fakeApi>;
type Put = Server["replaceUnlock"];

/** The page in front of a server; `put` is what becomes of the n-th renewal on its way there */
const page = async (put: (server: Server, n: number) => Put) => {
  setLocale("de", { reload: false });
  const server = fakeApi();
  const line = { cut: false };
  const puts: Parameters<Put>[] = [];
  const session = createSession({
    api: {
      ...server,
      keys: async (token) => (line.cut ? undefined : server.keys(token)),
      replaceUnlock: async (...args) => {
        puts.push(args);
        return put(server, puts.length)(...args);
      },
    },
    storage: memory(),
    derive,
  });
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  session.lock();
  const go = vi.fn();
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <RecoverPage nav={{ go } as never} session={session} />, root);
  flush();
  const inputs = () => [...root.querySelectorAll<HTMLInputElement>("form input")];
  const oldKey = formatRecoveryKey(made.value.recoveryKey);
  const values = [undefined, oldKey, NEW, NEW];
  inputs().forEach((input, i) => {
    input.value = values[i] ?? input.value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
  });
  const send = async () => {
    root.querySelector("form")?.requestSubmit();
    await settle();
  };
  const recoveryKey = () => root.querySelector('[data-testid="recovery-key"]')?.textContent;
  const alert = () => root.querySelector('[role="alert"]')?.textContent;
  const button = (name: string) =>
    [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  const saved = () => {
    root.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
    flush();
  };
  /** Whether a kit opens the account from another browser */
  const opens = async (key: string | null | undefined) => {
    const parsed = parseRecoveryKey(key ?? "");
    if (!parsed.ok) throw new Error("no recovery key");
    const other = createSession({ api: server, storage: memory(), derive });
    const id = encodeBytes(made.value.accountId);
    return (await other.recover(parsed.value, "Schelle Muffe Bogen Winkel", id)).ok;
  };
  const shown = { recoveryKey, alert, button };
  return {
    root,
    go,
    session,
    server,
    line,
    puts,
    inputs,
    values,
    oldKey,
    send,
    saved,
    opens,
    ...shown,
  };
};

it("shows the new kit while it waits: to keep, but without going on", async () => {
  const answered = Promise.withResolvers<void>();
  const p = await page((server) => async (...args) => {
    await answered.promise;
    return server.replaceUnlock(...args);
  });
  await p.send();
  const key = p.recoveryKey();
  expect(key).toMatch(/^R1-/);
  expect(p.root.querySelector('[role="status"]')?.textContent).toContain("bisherigen auf");
  expect(p.button("Als PDF speichern")).toBeDefined();
  expect(p.button("Weiter")).toBeUndefined();
  answered.resolve();
  await settle();
  expect(p.recoveryKey()).toBe(key);
  expect(p.root.querySelector('[role="status"], [role="alert"]')).toBeNull();
  expect(p.button("Weiter")).toBeDefined();
});

it("keeps the new kit on screen when nobody can say which one counts, and says to keep them all", async () => {
  const p = await page(() => async () => {
    p.line.cut = true;
    return "unreachable";
  });
  await p.send();
  expect(p.session.opened()).toBeUndefined();
  expect(p.recoveryKey()).toMatch(/^R1-/);
  expect(p.alert()).toContain("hebe alle Blätter auf");
  p.saved();
  p.button("Weiter")?.click();
  expect(p.go).toHaveBeenCalledWith("/entries");
});

// Chromium sends a PUT again by itself when the connection breaks: then the second answer arrives
it.each(["failed", "stale"] as const)(
  "the first PUT counted, the browser sent it again and that one is refused (%s): open with the new kit",
  async (second) => {
    const p = await page((server) => async (...args) => {
      expect(await server.replaceUnlock(...args)).toBe("ok");
      return second;
    });
    await p.send();
    expect(p.puts.length).toBe(1);
    expect(p.session.opened()).toBeDefined();
    expect(p.alert()).toBeUndefined();
    const key = p.recoveryKey();
    expect(await p.opens(p.oldKey)).toBe(false);
    expect(await p.opens(key)).toBe(true);
  },
);

it("the PUT arrives after the question: the new kit is still there and may count", async () => {
  const p = await page(() => async () => "unreachable");
  await p.send();
  const [late] = p.puts;
  if (!late) throw new Error("nothing sent");
  expect(await p.server.replaceUnlock(...late)).toBe("ok");
  const key = p.recoveryKey();
  expect(p.alert()).toContain("Es ist offen");
  expect(await p.opens(p.oldKey)).toBe(false);
  expect(await p.opens(key)).toBe(true);
});

it.each(["unreachable", "failed"] as const)(
  "tries again once the kit is kept, with what was typed (%s)",
  async (answer) => {
    const p = await page((server, n) => (n === 1 ? async () => answer : server.replaceUnlock));
    await p.send();
    const first = p.recoveryKey();
    expect(p.button("Noch einmal versuchen")?.disabled).toBe(true);
    p.saved();
    p.button("Noch einmal versuchen")?.click();
    flush();
    expect(document.querySelector(".kennwort-kit, .kennwort-print")).toBeNull();
    expect(p.root.textContent).toContain("Nimm zuerst den Wiederherstellungsschlüssel vom älteren");
    expect(p.inputs().map((input) => input.value)).toEqual([
      p.session.device()?.accountId,
      ...p.values.slice(1),
    ]);
    await p.send();
    expect(p.session.opened()).toBeDefined();
    expect(p.alert()).toBeUndefined();
    const second = p.recoveryKey();
    expect(second).not.toBe(first);
    expect(await p.opens(first)).toBe(false);
    expect(await p.opens(second)).toBe(true);
  },
);

it("tries again although the first one counted meanwhile: the kit kept from then opens", async () => {
  const p = await page(() => async () => "unreachable");
  await p.send();
  const first = p.recoveryKey();
  p.saved();
  p.button("Noch einmal versuchen")?.click();
  flush();
  const [late] = p.puts;
  if (!late) throw new Error("nothing sent");
  expect(await p.server.replaceUnlock(...late)).toBe("ok");
  await p.send();
  expect(p.recoveryKey()).toBeUndefined();
  expect(p.root.textContent).toContain("Wiederherstellungsschlüssel stimmt nicht");
  expect(p.root.textContent).toContain("Hebe alle Blätter auf");
  expect(await p.opens(first)).toBe(true);
});

it("another device was first: the kit on screen is the one of the second attempt", async () => {
  const p = await page((server, n) => (n === 1 ? async () => "stale" : server.replaceUnlock));
  await p.send();
  expect(p.puts.length).toBe(2);
  expect(await p.opens(p.recoveryKey())).toBe(true);
});

it("another device was first and the second attempt is not confirmed: its kit stays", async () => {
  const p = await page((server, n) => async (...args) => {
    if (n === 1) return "stale";
    expect(await server.replaceUnlock(...args)).toBe("ok");
    p.line.cut = true;
    return "unreachable";
  });
  await p.send();
  expect(p.alert()).toContain("Es ist offen");
  expect(await p.opens(p.recoveryKey())).toBe(true);
});

it("a stale answer that nobody can check: the kit stays", async () => {
  const p = await page((server) => async (...args) => {
    expect(await server.replaceUnlock(...args)).toBe("ok");
    p.line.cut = true;
    return "stale";
  });
  await p.send();
  expect(p.alert()).toContain("Es ist offen");
  expect(await p.opens(p.recoveryKey())).toBe(true);
});
