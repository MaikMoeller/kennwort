// @vitest-environment happy-dom
import { type Certificate, certify, isCertified } from "@kennwort/core";
import { bundleFingerprint, comparisonCode } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { withQueries } from "../queries.test-kit.tsx";
import { annaRow, jonasCompany, ownerRow, server } from "./members.test-kit.ts";
import type { MembersDeps } from "./members.ts";
import { MembersPage } from "./members-page.tsx";

// #190: the members page shows a name as the person's only when the root signed it with their
// keys. Weber Haustechnik from before: Jonas and Anna confirmed, but no certificate signs a name
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
const show = async (c: Awaited<ReturnType<typeof jonasCompany>>, api: MembersDeps) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => withQueries(() => <MembersPage session={c.session} api={api} origin="https://k.test" />),
    root,
  );
  flush();
  await settle();
  return root;
};
const rows = (root: ParentNode) => [...root.querySelectorAll("li")];
const labelled = (root: ParentNode, label: string) =>
  root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

const oldCompany = async (annaListedAs = "Anna") => {
  const c = await jonasCompany();
  const { row } = annaRow(c);
  const certificate = certify(c.opened.state.rootSecretKey ?? new Uint8Array(), {
    accountId: row.id,
    xwingPublicKey: row.xwingPublicKey ?? new Uint8Array(),
    edPublicKey: row.edPublicKey ?? new Uint8Array(),
    companyId: c.certificate.companyId,
    role: "member",
    issuedAt: 1,
  });
  const list = [ownerRow(c), { ...row, name: annaListedAs, certificate, invitation: null }];
  return { c, s: server(c, list), list };
};

/** Types into the dialog's name field and submits it */
const signIn = async (page: ParentNode, name: string) => {
  const dialog = page.querySelector("dialog");
  const input = dialog?.querySelector<HTMLInputElement>("input");
  if (!dialog || !input) throw new Error("no dialog");
  input.value = name;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
  dialog.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true }));
  await settle();
  await settle();
  return dialog;
};

describe("MembersPage names (#190)", () => {
  it("marks a name only the server gives, in the row and in every label that names the person", async () => {
    const { c, s } = await oldCompany();
    const page = await show(c, s.api);
    const [jonas, anna] = rows(page);
    expect(anna?.textContent).toContain("Anna");
    expect(anna?.textContent).toContain("Bestätigt");
    expect(anna?.textContent).toContain("Name unbestätigt");
    expect(jonas?.textContent).toContain("Name unbestätigt");
    expect(page.querySelector("select")?.getAttribute("aria-label")).toBe(
      "Rolle von Anna (Name unbestätigt)",
    );
    expect(labelled(page, "Anna (Name unbestätigt) aus der Firma entfernen")).not.toBeNull();
  });

  it("lets Jonas sign Anna's name; the row then shows it without the mark, whatever the server lists", async () => {
    const { c, s, list } = await oldCompany();
    const page = await show(c, s.api);
    labelled(page, "Namen von Anna (Name unbestätigt) bestätigen")?.click();
    await settle();
    const dialog = page.querySelector("dialog");
    // What the server says is shown as its word and never filled in: Jonas compares the code of
    // the keys the name gets signed with, and types the name of whoever shows him that code
    expect(dialog?.textContent).toContain("Einen Namen nennt bisher nur der Server");
    expect(dialog?.textContent).toContain("Der Server nennt das Konto „Anna“");
    expect(dialog?.querySelector<HTMLInputElement>("input")?.value).toBe("");
    const anna = list[1] as (typeof list)[number];
    expect(dialog?.querySelector('[data-testid="name-code"]')?.textContent).toBe(
      comparisonCode(
        bundleFingerprint(anna.xwingPublicKey as Uint8Array, anna.edPublicKey as Uint8Array),
      ),
    );
    // The server goes on listing another name: it counts for nothing beside the signed one
    list[1] = { ...list[1], name: "Max Kaya" } as (typeof list)[number];
    await signIn(page, "Anna Weber");
    expect(s.calls).toContain("name");
    const signed = s.api.members && ((await s.api.members("t"))?.[1]?.certificate as Certificate);
    expect(signed?.name).toBe("Anna Weber");
    expect(signed && isCertified(c.rootPublicKey, signed)).toBe(true);
    expect(page.querySelector("dialog")).toBeNull();
    const annaRowAfter = rows(page)[1];
    expect(annaRowAfter?.textContent).toContain("Anna Weber");
    expect(annaRowAfter?.textContent).not.toContain("Name unbestätigt");
    expect(annaRowAfter?.textContent).not.toContain("Max Kaya");
    expect(page.querySelector("select")?.getAttribute("aria-label")).toBe("Rolle von Anna Weber");
    // A signed name is changed from the same place
    labelled(page, "Namen von Anna Weber ändern")?.click();
    await settle();
    expect(page.querySelector("dialog")?.textContent).toContain("mit den Schlüsseln dieses Kontos");
    // A signed name starts the field, and there is no code to compare: the name is on these keys
    expect(page.querySelector<HTMLInputElement>("dialog input")?.value).toBe("Anna Weber");
    expect(page.querySelector('[data-testid="name-code"]')).toBeNull();
    await signIn(page, "Anna Kaya");
    expect(rows(page)[1]?.textContent).toContain("Anna Kaya");
  });

  it("says why a name is not signed: hidden characters, a name taken, the server's refusal", async () => {
    const { c, s } = await oldCompany();
    const page = await show(c, s.api);
    // Nothing names Jonas yet: his button reads "Namen bestätigen" and no more
    const own = [...(rows(page)[0]?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Namen bestätigen",
    );
    expect(own?.hasAttribute("aria-label")).toBe(false);
    own?.click();
    await settle();
    // His own account: this device holds the keys, so there is no code and nothing from the server
    expect(page.querySelector("dialog")?.textContent).toContain("Das ist dein eigenes Konto");
    expect(page.querySelector('[data-testid="name-code"]')).toBeNull();
    await signIn(page, "Jonas Weber");
    expect(rows(page)[0]?.textContent).toContain("Jonas Weber");
    labelled(page, "Namen von Anna (Name unbestätigt) bestätigen")?.click();
    await settle();
    const alert = () => page.querySelector('dialog [role="alert"]')?.textContent;
    await signIn(page, "Anna‮Weber");
    expect(alert()).toContain("keine unsichtbaren Zeichen");
    await signIn(page, "jonas weber");
    expect(alert()).toContain("So heißt schon ein anderes Mitglied");
    s.api.nameMember = async () => false;
    await signIn(page, "Anna Weber");
    expect(alert()).toBe("Der Name konnte nicht signiert werden.");
    expect(rows(page)[1]?.textContent).toContain("Name unbestätigt");
  });

  it("shows no name at all where the server slips a direction mark into the one it lists", async () => {
    const { c, s } = await oldCompany("Anna‮");
    const page = await show(c, s.api);
    const anna = rows(page)[1];
    expect(anna?.textContent).toContain("Ohne Namen");
    expect(anna?.textContent).not.toContain("‮");
  });
});

describe("MembersPage, the own name (#178)", () => {
  // A company from before #178: nothing signs the owner's own name yet
  it("lets Jonas sign his own first name", async () => {
    const { c, s } = await oldCompany();
    const page = await show(c, s.api);
    const own = () => rows(page)[0] as HTMLLIElement;
    [...own().querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Namen bestätigen"))
      ?.click();
    await settle();
    await signIn(page, "Jonas Krüger");
    expect(page.querySelector("dialog")).toBeNull();
    expect(own().textContent).toContain("Jonas Krüger");
    expect(own().textContent).not.toContain("Name unbestätigt");
  });
});
