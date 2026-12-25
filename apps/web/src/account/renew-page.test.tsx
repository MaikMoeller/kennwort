import type { Opened } from "@kennwort/client/session/open-account.ts";
import type { Loaded } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush, Show } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { createNavigation } from "../navigation.ts";
import { derive, PASSPHRASE } from "../session/session.test-kit.ts";
import { renewalServer } from "./renew.test-kit.ts";
import { RenewPage } from "./renew-page.tsx";

// K-307 part e: Einstellungen → Schlüssel erneuern, against a server in memory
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

const page = async (loaded?: (r: Awaited<ReturnType<typeof renewalServer>>) => Loaded) => {
  setLocale("de", { reload: false });
  const r = await renewalServer();
  let renewed = 0;
  const root = document.createElement("div");
  document.body.append(root);
  const known = loaded?.(r);
  dispose = render(
    () => (
      <Show when={r.c.session.opened() !== undefined}>
        <RenewPage
          nav={createNavigation(window)}
          session={r.c.session}
          api={r.api}
          loaded={() => known}
          onRenewed={async () => {
            renewed += 1;
          }}
          derive={derive}
        />
      </Show>
    ),
    root,
  );
  flush();
  const submit = async (passphrase: string) => {
    const input = root.querySelector<HTMLInputElement>("input[type=password]");
    if (!input) throw new Error("no field");
    input.value = passphrase;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flush();
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    for (let i = 0; i < 20 && root.querySelector('[data-testid="renew-code"]') === null; i++)
      await settle();
  };
  return { ...r, root, submit, renewed: () => renewed };
};

describe("RenewPage", () => {
  it("says what renewing does and asks for the passphrase once more", async () => {
    const { root } = await page();
    expect(root.querySelector("h1")?.textContent).toBe("Schlüssel erneuern");
    expect(root.textContent).toContain("Deine Passphrase bleibt.");
    expect(root.textContent).toContain("Deine anderen Geräte werden abgemeldet");
    expect(root.querySelector("input[type=password]")).not.toBeNull();
  });

  it("names a wrong passphrase and sends nothing", async () => {
    const { root, submit, uploads, renewed } = await page();
    await submit("Vertippt");
    expect(root.querySelector('[role="alert"]')?.textContent).toBe("Die Passphrase stimmt nicht.");
    expect(uploads).toEqual([]);
    expect(renewed()).toBe(0);
  });

  it("shows the code of the new keys and the new kit, and loads the vaults anew", async () => {
    const { root, submit, renewed } = await page();
    await submit(PASSPHRASE);
    expect(root.querySelector('[data-testid="renew-code"]')?.textContent).toMatch(
      /^(\d{5} ){11}\d{5}$/,
    );
    // Jonas holds the root key: his new keys are confirmed at once
    expect(root.textContent).toContain("Deine neuen Schlüssel sind bestätigt.");
    expect(root.querySelector('[data-testid="recovery-key"]')?.textContent).toMatch(/^R1-/);
    expect(root.querySelector("input[type=password]")).toBeNull();
    expect(renewed()).toBe(1);
  });

  it("cannot be used while nobody confirmed the account, says why and asks anew", async () => {
    const { root, renewed } = await page((r) => {
      const me = { accountId: r.c.opened.accountId, status: "waiting" };
      return { people: [me], vaults: [] } as unknown as Loaded;
    });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("noch nicht bestätigt");
    expect(root.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
    expect(renewed()).toBe(1);
  });

  it("sends nothing when the members list says so only at that moment", async () => {
    const { root, submit, rows, uploads } = await page();
    rows[0] = { ...(rows[0] as (typeof rows)[0]), certificate: null };
    await submit(PASSPHRASE);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("noch nicht bestätigt");
    expect(uploads).toEqual([]);
  });

  it("says after the next unlock that the lock took the new kit away, until the page is left", async () => {
    const { root, submit, c } = await page();
    await submit(PASSPHRASE);
    const key = root.querySelector('[data-testid="recovery-key"]')?.textContent as string;
    const opened = c.session.opened() as Opened;
    const again = { ...opened, accountKey: opened.accountKey.slice() };
    c.session.lock();
    flush();
    expect(document.body.innerHTML).not.toContain(key);
    const open = () => {
      c.session.adopt(
        { ...again, accountKey: again.accountKey.slice() },
        new Uint8Array(16).fill(1),
      );
      flush();
    };
    open();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      "Hast du dein neues Notfall-Blatt nicht gesichert",
    );
    // Locked again with nothing under way: said once is not taken back
    c.session.lock();
    flush();
    open();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    dispose();
    flush();
    expect(c.session.cutShort.of(encodeBytes(again.accountId), "kit")).toBeUndefined();
  });
});

describe("RenewPage locked before the server's answer", () => {
  it("says after the next unlock that the new kit is gone", async () => {
    const { root, submit, c, api } = await page();
    const rekey = api.rekey;
    api.rekey = async (token, upload) => {
      const answer = await rekey(token, upload);
      c.session.lock();
      flush();
      return answer;
    };
    const again = { ...c.opened, accountKey: c.opened.accountKey.slice() };
    await submit(PASSPHRASE);
    expect(c.session.opened()).toBeUndefined();
    expect(root.innerHTML).toBe("");
    c.session.adopt(again, new Uint8Array(16).fill(1));
    flush();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      "Hast du dein neues Notfall-Blatt nicht gesichert",
    );
  });

  it("says it also to whoever unlocked again and left the page before the answer", async () => {
    const { submit, c, api } = await page();
    const id = encodeBytes(c.opened.accountId);
    const rekey = api.rekey;
    api.rekey = async (token, upload) => {
      const answer = await rekey(token, upload);
      c.session.lock();
      flush();
      c.session.cutShort.clear(id);
      flush();
      return answer;
    };
    await submit(PASSPHRASE);
    expect(c.session.cutShort.of(id, "kit")).toBeDefined();
  });
});
