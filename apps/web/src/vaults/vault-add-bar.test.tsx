import type { Vault } from "@kennwort/client/vaults/vaults.ts";
import type { Certificate, MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { VaultAddBar } from "./vault-add-bar.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

const anna = (issuedAt: number) =>
  ({
    accountId: new Uint8Array(16).fill(2),
    status: "certified",
    name: "Anna Krüger",
    leftAt: null,
    certificate: { issuedAt },
  }) as unknown as MemberView;
const vault = { idText: "buero", name: "Büro", log: { members: new Map() } } as unknown as Vault;

/** The add bar with Anna picked, and whom it adds */
const annaPicked = () => {
  setLocale("de", { reload: false });
  const [people, setPeople] = createSignal([anna(1)]);
  const added: Certificate[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <VaultAddBar
        vault={vault}
        people={people()}
        entryCount={1}
        busy={false}
        onAdd={async (chosen) => {
          added.push(...chosen.map((person) => person.certificate));
          return [];
        }}
      />
    ),
    root,
  );
  flush();
  root.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
  flush();
  root.querySelector<HTMLButtonElement>('button[role="option"]')?.click();
  flush();
  const chip = () => root.querySelector('button[aria-label*="Anna"]');
  const button = () =>
    [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Hinzufügen");
  expect(chip()).not.toBeNull();
  expect(button()?.disabled).toBe(false);
  const load = (now: MemberView[]) => {
    setPeople(now);
    flush();
  };
  return { added, chip, button, load };
};

describe("adding people: the list loads anew after someone was picked", () => {
  it("adds them with the certificate they have now", () => {
    const { added, chip, button, load } = annaPicked();
    const before = chip();
    load([anna(999)]);
    expect(chip()).toBe(before);
    button()?.click();
    flush();
    expect(added.map((certificate) => certificate.issuedAt)).toEqual([999]);
  });

  it("drops who cannot be added any more", () => {
    const { chip, button, load } = annaPicked();
    load([{ ...anna(1), leftAt: 5 }]);
    expect(chip()).toBeNull();
    expect(button()?.disabled).toBe(true);
  });
});
