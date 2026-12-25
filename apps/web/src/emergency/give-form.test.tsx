import type { Vault } from "@kennwort/client/vaults/vaults.ts";
import type { MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { GiveForm } from "./give-form.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

const people = () => [{ accountId: new Uint8Array(16).fill(3), name: "Sandra" } as MemberView];
const vaults = () => [{ idText: "buero", name: "Büro" } as Vault];

/** The form with Sandra and the vault „Büro“ chosen */
const filled = () => {
  setLocale("de", { reload: false });
  const [shownPeople, setPeople] = createSignal(people());
  const [shownVaults, setVaults] = createSignal(vaults());
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => <GiveForm people={shownPeople()} vaults={shownVaults()} busy={false} onGive={() => {}} />,
    root,
  );
  flush();
  const select = () => root.querySelector("select") as HTMLSelectElement;
  select().value = select().options[1]?.value ?? "";
  select().dispatchEvent(new Event("change", { bubbles: true }));
  root.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
  flush();
  const button = () => root.querySelector<HTMLButtonElement>('button[type="submit"]');
  expect(button()?.disabled).toBe(false);
  return { select, button, setPeople, setVaults };
};

it("keeps the chosen person when the people load anew, and none once they are gone", () => {
  const { select, button, setPeople } = filled();
  const chosen = select().value;
  setPeople(people());
  flush();
  expect(select().value).toBe(chosen);
  setPeople([]);
  flush();
  expect(select().value).toBe("");
  expect(button()?.disabled).toBe(true);
});

it("gives no access to nothing: the only chosen vault went away", () => {
  const { button, setVaults } = filled();
  setVaults([]);
  flush();
  expect(button()?.disabled).toBe(true);
});
