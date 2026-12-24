import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../session/session.ts";
import { SetupPage } from "./setup-page.tsx";

// Issue 199: the setup sent empty names what is missing, top to bottom
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const page = () => {
  setLocale("de", { reload: false });
  const setUp = vi.fn(async () => ({ ok: false as const, error: "wrong-code" as const }));
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => <SetupPage nav={{} as never} session={{ setUp } as unknown as Session} />,
    root,
  );
  flush();
  const inputs = () => [...root.querySelectorAll("input")];
  const type = (index: number, value: string) => {
    const input = inputs()[index] as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
  };
  const submit = async () => {
    (root.querySelector("form") as HTMLFormElement).requestSubmit();
    await Promise.resolve();
    flush();
    return root.querySelector('[role="alert"]')?.textContent;
  };
  return { type, submit, setUp };
};

const LONG = "Pumpe Kessel Rohr Ventil";

describe("SetupPage", () => {
  it("asks for the code, the names, then for a passphrase, before it calls one too short", async () => {
    const p = page();
    expect(await p.submit()).toBe("Gib den Einrichtungs-Code ein.");
    p.type(0, "weber-setup");
    expect(await p.submit()).toBe("Gib den Firmennamen ein.");
    p.type(1, "Fliesen Krüger");
    expect(await p.submit()).toBe("Gib deinen Namen ein.");
    p.type(2, "Mia Krüger");
    expect(await p.submit()).toBe("Gib eine Passphrase ein.");
    p.type(3, "Pumpe");
    p.type(4, "Pumpe");
    expect(await p.submit()).toBe(
      "Die Passphrase ist zu kurz: mindestens vier verschiedene Wörter mit je drei Zeichen oder 16 Zeichen.",
    );
    expect(p.setUp).not.toHaveBeenCalled();
    p.type(3, LONG);
    p.type(4, LONG);
    await p.submit();
    expect(p.setUp).toHaveBeenCalledWith("weber-setup", LONG, {
      company: "Fliesen Krüger",
      owner: "Mia Krüger",
    });
  });

  it("names the first wrong field from the top, invalid or empty", async () => {
    const p = page();
    p.type(0, "weber-setup");
    p.type(1, "Fliesen\u202eKrüger");
    expect(await p.submit()).toMatch(/^Der Firmenname darf /);
  });

  // #178: both names get signed, so they follow the rule of every signed name (#190)
  it("refuses a name with an invisible character and trims the others", async () => {
    const p = page();
    p.type(0, "weber-setup");
    p.type(1, "Fliesen\u202eKrüger");
    p.type(2, "Mia Krüger");
    p.type(3, LONG);
    p.type(4, LONG);
    expect(await p.submit()).toMatch(/^Der Firmenname darf .*keine unsichtbaren Zeichen/);
    p.type(1, "  Fliesen Krüger ");
    p.type(2, "Mia\u200bKrüger");
    expect(await p.submit()).toMatch(/^Dein Name darf .*keine unsichtbaren Zeichen/);
    expect(p.setUp).not.toHaveBeenCalled();
    p.type(2, " Mia Krüger ");
    await p.submit();
    expect(p.setUp).toHaveBeenCalledWith("weber-setup", LONG, {
      company: "Fliesen Krüger",
      owner: "Mia Krüger",
    });
  });
});
