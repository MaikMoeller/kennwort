// #277: fingerprint or face on the lock screen and in the settings
import { m, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnlockPage } from "../account/unlock-page.tsx";
import { createNavigation } from "../navigation.ts";
import type { Session } from "../session/session.ts";
import type { BiometricError, BiometricState, BiometricUnlock } from "./biometric.ts";
import type { NativeStatus } from "./biometric-native.ts";
import { BiometricSection, biometricViews, stateText } from "./biometric-views.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
  flush();
};
type Answer = { ok: true } | { ok: false; error: BiometricError };

const fake = (
  first: BiometricState,
  answer: Answer = { ok: true },
  usable: NativeStatus["usable"] = "ready",
) => {
  const [state, setState] = createSignal<BiometricState>(first);
  const calls: string[] = [];
  const biometric = {
    state,
    refresh: async () => state(),
    usable: async () => usable,
    unlock: async () => {
      calls.push("unlock");
      return answer;
    },
    turnOn: async (passphrase: string) => {
      calls.push(`turnOn ${passphrase}`);
      if (answer.ok) setState({ state: "ready" });
      return answer;
    },
    turnOff: async () => {
      calls.push("turnOff");
      setState({ state: "off" });
    },
  } as unknown as BiometricUnlock;
  return { biometric, calls };
};

const mount = async (view: Parameters<typeof render>[0]) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view, root);
  flush();
  await settle();
  return root;
};
const button = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent?.includes(text));

const lockScreen = async (state: BiometricState, answer?: Answer, inApp = true) => {
  const { biometric, calls } = fake(state, answer);
  const unlocked = vi.fn();
  const session = {
    device: () => ({ accountId: "a", secretKey: new Uint8Array(16) }),
    passkey: { offered: () => undefined },
    biometric: inApp ? biometric : undefined,
  } as unknown as Session;
  const root = await mount(() => (
    <UnlockPage
      nav={createNavigation(window)}
      session={session}
      onUnlocked={unlocked}
      biometric={inApp ? biometricViews : undefined}
    />
  ));
  return { root, calls, unlocked };
};

describe("the lock screen", () => {
  it("asks at once and unlocks", async () => {
    const { calls, unlocked } = await lockScreen({ state: "ready" });
    expect(calls).toEqual(["unlock"]);
    expect(unlocked).toHaveBeenCalledTimes(1);
  });

  it("offers to ask again after a cancel, with the passphrase below", async () => {
    const { root, calls } = await lockScreen({ state: "ready" }, { ok: false, error: "cancelled" });
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector("input[type=password]")).not.toBeNull();
    button(root, "Mit Fingerabdruck oder Gesicht entsperren")?.click();
    await settle();
    expect(calls).toEqual(["unlock", "unlock"]);
  });

  it("asks once the app is in front, not while it is hidden", async () => {
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { calls } = await lockScreen({ state: "ready" });
    expect(calls).toEqual([]);
    visible.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(calls).toEqual(["unlock"]);
  });

  it("asks again when the app comes back, not when Android's own dialog hid it", async () => {
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const turn = async (to: "hidden" | "visible") => {
      visible.mockReturnValue(to);
      document.dispatchEvent(new Event("visibilitychange"));
      await settle();
    };
    const answers: ((answer: Answer) => void)[] = [];
    const { biometric } = fake({ state: "ready" });
    biometric.unlock = () => new Promise((resolve) => answers.push(resolve));
    await mount(() => biometricViews.lock(biometric, () => {}));
    await turn("hidden");
    answers[0]?.({ ok: false, error: "cancelled" });
    await turn("visible");
    expect(answers).toHaveLength(1);
    await turn("hidden");
    await turn("visible");
    expect(answers).toHaveLength(2);
  });

  it("says why the passphrase is needed, and offers no button that cannot work", async () => {
    const { root } = await lockScreen(
      { state: "waiting", reason: "restart" },
      { ok: false, error: "passphrase-needed" },
    );
    expect(root.querySelector('[role="status"]')?.textContent).toContain("neu gestartet");
    expect(button(root, "Fingerabdruck")).toBeUndefined();
    expect(root.querySelector("input[type=password]")).not.toBeNull();
  });

  it("says that Android has locked the sensor", async () => {
    const { root } = await lockScreen({ state: "ready" }, { ok: false, error: "locked-out" });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Zu viele Fehlversuche");
  });

  it("shows nothing of it in the browser", async () => {
    const { root, calls } = await lockScreen({ state: "ready" }, undefined, false);
    expect(root.textContent).not.toContain("Fingerabdruck");
    expect(calls).toEqual([]);
  });

  it("has a text for every reason, none when there is nothing to say", () => {
    setLocale("de", { reload: false });
    const waits = ["restart", "expired", "unconfirmed", "unavailable"] as const;
    const offs = ["biometrics-changed", "passphrase-changed", "signed-out", "renewed"] as const;
    const texts = [
      ...waits.map((reason) => stateText({ state: "waiting", reason })),
      ...offs.map((reason) => stateText({ state: "off", reason })),
    ];
    expect(new Set(texts).size).toBe(8);
    for (const text of texts) expect(text).toContain("Passphrase");
    expect(stateText({ state: "ready" })).toBeUndefined();
    expect(stateText({ state: "off" })).toBeUndefined();
  });
});

describe("the settings", () => {
  const section = async (...args: Parameters<typeof fake>) => {
    const { biometric, calls } = fake(...args);
    const root = await mount(() => <BiometricSection biometric={biometric} />);
    const toggle = () => root.querySelector<HTMLInputElement>('input[role="switch"]');
    return { root, calls, toggle };
  };

  it("turns on only after the passphrase", async () => {
    const { root, calls, toggle } = await section({ state: "off" });
    toggle()?.click();
    await settle();
    expect(calls).toEqual([]);
    const field = root.querySelector<HTMLInputElement>("input[type=password]");
    if (!field) throw new Error("no passphrase field");
    expect(document.activeElement).toBe(field);
    field.value = "Pumpe Kessel";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await settle();
    button(root, m.biometric_turn_on())?.click();
    await settle();
    expect(calls).toEqual(["turnOn Pumpe Kessel"]);
    expect(root.querySelector('[role="status"]')?.textContent).toContain("entsperrt Kennwort");
    expect(root.querySelector("input[type=password]")).toBeNull();
    expect(toggle()?.checked).toBe(true);
  });

  it("turns off at once", async () => {
    const { calls, toggle } = await section({ state: "ready" });
    expect(toggle()?.checked).toBe(true);
    toggle()?.click();
    await settle();
    expect(calls).toEqual(["turnOff"]);
    expect(toggle()?.checked).toBe(false);
  });

  it("says that the passphrase was wrong", async () => {
    const { root, toggle } = await section(
      { state: "off" },
      { ok: false, error: "wrong-passphrase" },
    );
    toggle()?.click();
    await settle();
    button(root, m.biometric_turn_on())?.click();
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(m.error_wrong_passphrase());
  });

  it("stays to turn off while it is on, even if Android no longer allows it", async () => {
    const waiting = { state: "waiting", reason: "unavailable" } as const;
    const { calls, toggle } = await section(waiting, undefined, "unsupported");
    expect(toggle()?.checked).toBe(true);
    expect(toggle()?.disabled).toBe(false);
    toggle()?.click();
    await settle();
    expect(calls).toEqual(["turnOff"]);
  });

  it("asks to set up a finger first, and is not there on a phone that cannot", async () => {
    const none = await section({ state: "off" }, undefined, "none");
    expect(none.toggle()?.disabled).toBe(true);
    expect(none.root.textContent).toContain("Einstellungen von Android");
    dispose();
    const old = await section({ state: "off" }, undefined, "unsupported");
    expect(old.root.textContent).toBe("");
  });
});
