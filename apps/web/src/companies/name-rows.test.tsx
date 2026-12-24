// @vitest-environment happy-dom
import type { MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createMemo, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { jonasCompany, ownerRow, server } from "../members/members.test-kit.ts";
import { withQueries } from "../queries.test-kit.tsx";
import { nameRows } from "./name-rows.tsx";

// #178: Einstellungen show both names; only who may sign one gets to change it
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  flush();
};

const show = async (extra: Partial<MemberView> = {}, loading = false) => {
  setLocale("de", { reload: false });
  const c = await jonasCompany();
  flush();
  const s = server(c, [ownerRow(c)]);
  const [me] = createSignal<MemberView>({
    accountId: c.opened.accountId,
    name: "Jonas",
    role: "owner",
    status: "certified",
    xwingPublicKey: c.certificate.xwingPublicKey,
    edPublicKey: c.certificate.edPublicKey,
    ...extra,
  } as MemberView);
  const [loaded, setLoaded] = createSignal(!loading);
  const own = {
    me: createMemo(() => (loaded() ? me() : undefined)),
    name: () => (loaded() ? (me().name ?? undefined) : undefined),
    people: () => (loaded() ? [me()] : undefined),
  };
  const rows = nameRows({ session: c.session, api: s.api }, own, {
    catchUp: async () => {},
  } as never);
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () =>
      withQueries(() => (
        <>
          {rows.company()}
          {rows.own()}
        </>
      )),
    root,
  );
  await settle();
  return { root, c, s, setLoaded };
};
const button = (root: ParentNode, label: string) =>
  root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe("the names in the settings", () => {
  it("lets an owner sign another company name, refusing an unclean one", async () => {
    const { root } = await show();
    expect(root.textContent).toContain("Eigene Firma");
    button(root, "Firmennamen ändern")?.click();
    await settle();
    const dialog = root.querySelector("dialog") as HTMLDialogElement;
    const input = dialog.querySelector("input") as HTMLInputElement;
    // „Eigene Firma“ is no name: nothing to start from
    expect(input.value).toBe("");
    const save = async (typed: string) => {
      input.value = typed;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      flush();
      dialog
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      for (let i = 0; i < 5; i++) await settle();
    };
    await save("Krüger\u202eBäder");
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("unsichtbaren Zeichen");
    await save("Krüger Bäder");
    expect(root.querySelector("dialog")).toBeNull();
    expect(root.textContent).toContain("Krüger Bäder");
    expect(root.textContent).not.toContain("Eigene Firma");
  });

  it("opens the signing of the own name for an owner", async () => {
    const { root } = await show();
    expect(root.textContent).toContain("Jonas");
    button(root, "Deinen Namen ändern")?.click();
    await settle();
    expect(root.querySelector("dialog input")).not.toBeNull();
  });

  it("claims nothing about the own name or its rights while the members load", async () => {
    const { root, setLoaded } = await show({}, true);
    expect(root.textContent).not.toContain("Konto ohne Namen");
    expect(root.textContent).not.toMatch(/ändern/i);
    expect(root.textContent).toContain("Dein Name");
    setLoaded(true);
    await settle();
    expect(root.textContent).toContain("Jonas");
    expect(button(root, "Firmennamen ändern")).not.toBeNull();
    expect(button(root, "Deinen Namen ändern")).not.toBeNull();
  });

  it("offers a member neither and says who can", async () => {
    const { root, c } = await show({ role: "member" });
    expect(c.opened.state.rootSecretKey).toBeDefined();
    expect(button(root, "Firmennamen ändern")).toBeNull();
    expect(button(root, "Deinen Namen ändern")).toBeNull();
    expect(root.textContent).toContain("Ändern kann den Namen ein Inhaber.");
    expect(root.textContent).toContain("ändern kann ihn ein Inhaber oder Admin.");
  });
});
