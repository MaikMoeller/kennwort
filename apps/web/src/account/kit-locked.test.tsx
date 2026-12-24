import type { PolicyDeps } from "@kennwort/client/policy/policy.ts";
import { type AccountUpload, encodeBytes, type Policy, signPolicy } from "@kennwort/core";
import { ed25519KeyPair, rootFingerprint } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { InvitePage } from "./invite-page.tsx";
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
  return { fill, company };
};

describe("the kit still on screen when the account locks", () => {
  it("setup: keeps the company's name while the person writes the keys down", async () => {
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
    const p = mount(() => <SetupPage nav={{ go: () => {} } as never} session={session} />);
    p.fill(["richtiger-code", "Fliesen Krüger", "Mia Krüger", PASSPHRASE, PASSPHRASE]);
    await settle();
    expect(p.company()).toBe("Fliesen Krüger");
    lockNow();
    await settle();
    expect(session.opened()).toBeUndefined();
    expect(p.company()).toBe("Fliesen Krüger");
  });

  it("invitation: the company's own lock time does not take its name off the kit", async () => {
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
    last?.run();
    await settle();
    expect(p.company()).toBe("Fliesen Krüger");
  });
});
