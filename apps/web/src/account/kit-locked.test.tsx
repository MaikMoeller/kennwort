import type { PolicyDeps } from "@kennwort/client/policy/policy.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { type AccountUpload, encodeBytes, type Policy, signPolicy } from "@kennwort/core";
import {
  ed25519KeyPair,
  formatRecoveryKey,
  formatSecretKey,
  rootFingerprint,
} from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { InvitePage } from "./invite-page.tsx";
import { Kit } from "./kit.tsx";
import { SetupPage } from "./setup-page.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  flush();
};
const mount = (page: () => ReturnType<typeof SetupPage>) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(page, root);
  flush();
  const fill = (values: string[]) => {
    [...root.querySelectorAll("input")].forEach((input, i) => {
      input.value = values[i] ?? "";
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      flush();
    });
    (root.querySelector("form") as HTMLFormElement).requestSubmit();
  };
  const company = () => root.querySelector('[data-testid="kit-company"]')?.textContent;
  /** What the kit shows, for a search in page and print sheet once it is gone */
  const kept = () =>
    ["secret-key", "recovery-key"].map(
      (id) => root.querySelector(`[data-testid="${id}"]`)?.textContent as string,
    );
  return { root, fill, company, kept };
};
/** Neither the page nor the sheet for the printer holds one of the keys any more */
const expectGone = (keys: string[]) => {
  expect(document.querySelector(".kennwort-kit, .kennwort-print")).toBeNull();
  for (const key of keys) expect(document.body.innerHTML).not.toContain(key);
};

// P-12: locking takes the keys off the screen and out of the sheet for the printer, for good
describe("the kit still on screen when the account locks", () => {
  it("setup: is gone at once, says so and leads to the unlock screen", async () => {
    let lockNow = () => {};
    const session = createSession({
      api: fakeApi(),
      storage: memory(),
      derive,
      schedule: (run) => {
        lockNow = run;
        return 1;
      },
      cancel: () => {},
    });
    const go = vi.fn();
    const p = mount(() => <SetupPage nav={{ go } as never} session={session} />);
    p.fill(["richtiger-code", "Fliesen Krüger", "Mia Krüger", PASSPHRASE, PASSPHRASE]);
    await settle();
    expect(p.company()).toBe("Fliesen Krüger");
    const keys = p.kept();
    expect(document.querySelector(".kennwort-kit")?.textContent).toContain(keys[0]);
    lockNow();
    flush();
    expect(session.opened()).toBeUndefined();
    expectGone(keys);
    expect(p.root.textContent).toContain("Kennwort ist gesperrt");
    expect(p.root.textContent).toContain("Schlüssel erneuern");
    p.root.querySelector("button")?.click();
    expect(go).toHaveBeenCalledWith("/entries");
  });

  it("does not come back when the account is unlocked again", async () => {
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    const p = mount(() => <SetupPage nav={{ go: () => {} } as never} session={session} />);
    p.fill(["richtiger-code", "Fliesen Krüger", "Mia Krüger", PASSPHRASE, PASSPHRASE]);
    await settle();
    const keys = p.kept();
    const opened = session.opened() as Opened;
    const again = { ...opened, accountKey: opened.accountKey.slice() };
    // In one go, before the screen could follow
    session.lock();
    session.adopt(again, new Uint8Array(16).fill(1));
    await settle();
    expect(session.opened()?.accountKey).toBe(again.accountKey);
    expectGone(keys);
  });

  it("warns before the lock when the device could not remember the account, and says so after", async () => {
    const full = {
      ...memory(),
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    };
    for (const [storage, remembered] of [
      [memory(), true],
      [full, false],
    ] as const) {
      const session = createSession({ api: fakeApi(), storage, derive });
      const p = mount(() => <SetupPage nav={{ go: () => {} } as never} session={session} />);
      p.fill(["richtiger-code", "Fliesen Krüger", "Mia Krüger", PASSPHRASE, PASSPHRASE]);
      await settle();
      const keys = p.kept();
      expect(keys[0]).toMatch(/^K1-/);
      const warning = p.root.querySelector('[role="alert"]')?.textContent;
      if (remembered) expect(warning).toBeUndefined();
      else
        expect(warning).toContain("konnte sich dein Konto nicht merken. Sichere das Blatt jetzt");
      session.lock();
      flush();
      expectGone(keys);
      expect(p.root.textContent?.includes("Geräteschlüssel vom gesicherten Blatt")).toBe(
        !remembered,
      );
      dispose();
    }
  });

  it("is never shown for an account that locked before it could be", async () => {
    const session = createSession({ api: fakeApi(), storage: memory(), derive });
    const keys = {
      accountId: new Uint8Array(16).fill(1),
      secretKey: new Uint8Array(16).fill(2),
      recoveryKey: new Uint8Array(32).fill(3),
    };
    mount(() => (
      <Kit
        keys={keys}
        company={undefined}
        session={session}
        onDone={() => {}}
        onUnlock={() => {}}
      />
    ));
    expectGone([formatSecretKey(keys.secretKey), formatRecoveryKey(keys.recoveryKey)]);
  });

  it("invitation: the company's own lock time takes the kit off the screen", async () => {
    const root = ed25519KeyPair(new Uint8Array(32).fill(9));
    const companyId = new Uint8Array(16).fill(4);
    const policy: Policy = signPolicy(root.secretKey, {
      companyId,
      version: 1,
      lockAfterMinutes: 1,
      companyRecovery: { enabled: false },
      name: "Fliesen Krüger",
    });
    let upload: AccountUpload | undefined;
    const base = fakeApi();
    const timers: { run: () => void; ms: number }[] = [];
    const session = createSession({
      api: fakeApi({
        accept: async (id, token, u) => {
          upload = u;
          return base.accept(id, token, u);
        },
      }),
      storage: memory(),
      derive,
      schedule: (run, ms) => timers.push({ run, ms }),
      cancel: () => {},
    });
    const state = () => stateServer(upload as AccountUpload).deps;
    let deps: ReturnType<typeof state> | undefined;
    const held = () => (deps ??= state());
    const api = {
      keys: (t: string) => held().keys(t),
      writeState: (t: string, s: Uint8Array, c: number) => held().writeState(t, s, c),
      company: async () => ({
        id: encodeBytes(companyId),
        rootPublicKey: root.publicKey,
        policy,
        recoveryPublicKey: null,
      }),
      savePolicy: async () => true,
    } as unknown as PolicyDeps;
    const hash = `#token=einladung&s=${encodeBytes(new Uint8Array(32).fill(8))}&root=${encodeBytes(rootFingerprint(root.publicKey))}`;
    const p = mount(() => (
      <InvitePage
        nav={{ go: () => {} } as never}
        session={session}
        api={api}
        id="BQUFBQUFBQUFBQUFBQUFBQ"
        hash={hash}
      />
    ));
    p.fill([PASSPHRASE, PASSPHRASE]);
    await settle();
    expect(p.company()).toBe("Fliesen Krüger");
    // The company locks after one minute: writing down two keys by hand takes longer
    const last = timers.at(-1);
    expect(last?.ms).toBeLessThanOrEqual(60_000);
    const keys = p.kept();
    last?.run();
    flush();
    expectGone(keys);
    // Nobody confirmed them yet: until then the keys cannot be renewed (P-12)
    expect(p.root.textContent).toContain("Sobald du in der Firma bestätigt bist");
  });
});
