import { certify } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withQueries } from "../queries.test-kit.tsx";
import { createInvitationLinks, type InvitationLinks } from "./invitation-links.ts";
import { annaRow, jonasCompany, ownerRow, server } from "./members.test-kit.ts";
import type { MembersDeps } from "./members.ts";
import { MembersPage } from "./members-page.tsx";

// #186: the open invitations on the members page, the link only where the device still has it,
// and the question before someone becomes an owner
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
type Company = Awaited<ReturnType<typeof jonasCompany>>;

const show = async (c: Company, api: MembersDeps, links?: InvitationLinks) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () =>
      withQueries(() => (
        <MembersPage session={c.session} api={api} origin="https://k.test" links={links} />
      )),
    root,
  );
  flush();
  await settle();
  return root;
};
const invite = async (root: ParentNode, name: string) => {
  const field = root.querySelector<HTMLInputElement>("form input");
  if (!field) throw new Error("no name field");
  field.value = name;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
  root
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  await settle();
};
const openList = (root: ParentNode) =>
  root.querySelector<HTMLElement>('ul[aria-label="Offene Einladungen"]');
const openRows = (root: ParentNode) =>
  [...(openList(root)?.querySelectorAll("li") ?? [])].map((li) => li.textContent ?? "");
/** The button that copies the link of the invitation for this name: its text ends with „für <Name>“ */
const copyButton = (root: ParentNode, name: string) =>
  [...(openList(root)?.querySelectorAll("button") ?? [])].find(
    (button) =>
      /^(Link kopieren|Kopiert)\s*für /.test(button.textContent?.trim() ?? "") &&
      button.textContent?.trim().endsWith(`für ${name}`),
  ) ?? null;
const labelled = (root: ParentNode, label: string) =>
  root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe("open invitations on the members page", () => {
  it("shows none while there is none", async () => {
    const c = await jonasCompany();
    const root = await show(c, server(c, [ownerRow(c)]).api);
    expect(openList(root)).toBeNull();
    expect(root.textContent).not.toContain("Offene Einladungen");
  });

  it("keeps an invitation on the page after leaving and coming back, with name, day and expiry", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const links = createInvitationLinks();
    const root = await show(c, s.api, links);
    await invite(root, "Max");
    expect(openRows(root)).toHaveLength(1);
    expect(openRows(root)[0]).toContain("Max");
    // The kit's server made it on 11 December 2026, for a week
    expect(openRows(root)[0]).toContain("Eingeladen am 11.12.2026 · gültig bis 18.12.2026");
    dispose();
    document.body.innerHTML = "";
    const again = await show(c, s.api, links);
    expect(openRows(again)).toHaveLength(1);
    expect(openRows(again)[0]).toContain("Max");
  });

  it("copies the link again where the device still has it, and offers no copy where it does not", async () => {
    const copied: string[] = [];
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async (text: string) => void copied.push(text) },
    });
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const links = createInvitationLinks();
    const root = await show(c, s.api, links);
    await invite(root, "Max");
    const made = root.querySelector<HTMLInputElement>('[data-testid="invitation-link"]')?.value;
    expect(made).toMatch(/^https:\/\/k\.test\/invite\/[\w-]{22}#token=einmal&s=[\w-]{43}&root=/);
    dispose();
    document.body.innerHTML = "";
    // Back on the page: the form is empty again, the link is still in this device's memory
    const again = await show(c, s.api, links);
    expect(again.querySelector('[data-testid="invitation-link"]')).toBeNull();
    copyButton(again, "Max")?.click();
    await settle();
    expect(copied).toEqual([made]);
    expect(copyButton(again, "Max")?.textContent).toContain("Kopiert");
    // Says „Kopiert“ only when the clipboard took it
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    });
    dispose();
    document.body.innerHTML = "";
    const refused = await show(c, s.api, links);
    copyButton(refused, "Max")?.click();
    await settle();
    expect(copyButton(refused, "Max")?.textContent).toContain("Link kopieren");
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async (text: string) => void copied.push(text) },
    });
    dispose();
    document.body.innerHTML = "";
    // After a reload or on another device the memory is empty: the invitation shows, no link
    const reloaded = await show(c, s.api, createInvitationLinks());
    expect(openRows(reloaded)[0]).toContain("Max");
    expect(copyButton(reloaded, "Max")).toBeNull();
    expect(labelled(reloaded, "Einladung für Max zurücknehmen")).not.toBeNull();
    expect(reloaded.textContent).toContain(
      "Den Link kennt nur das Gerät, das eingeladen hat, und nur bis es sperrt.",
    );
  });

  // #190: the name typed for an invitation is in the sealed account state; the server's label is
  // its word. Swapped labels would hand Max's link, and with it the name „Max“, to Lea
  it("names an invitation as typed, whatever label the server gives it", async () => {
    const copied: string[] = [];
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async (text: string) => void copied.push(text) },
    });
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const links = createInvitationLinks();
    const root = await show(c, s.api, links);
    const linkShown = () =>
      root.querySelector<HTMLInputElement>('[data-testid="invitation-link"]')?.value;
    await invite(root, "Max");
    const forMax = linkShown();
    await invite(root, "Lea");
    const [max, lea] = s.open;
    if (!max || !lea || !forMax) throw new Error("two invitations");
    [max.label, lea.label] = ["Lea", "Max"];
    // Another owner's invitation: this account typed no name for it
    s.open.push({ id: new Uint8Array(16).fill(7), label: "Tom", createdAt: 1, expiresAt: 2 });
    dispose();
    document.body.innerHTML = "";
    const again = await show(c, s.api, links);
    copyButton(again, "Max")?.click();
    await settle();
    expect(copied).toEqual([forMax]);
    expect(openRows(again)[0]).toContain("Max");
    expect(openRows(again)[1]).toContain("Lea");
    expect(openRows(again)[2]).toContain("Tom (Name unbestätigt)");
    expect(labelled(again, "Einladung für Tom (Name unbestätigt) zurücknehmen")).not.toBeNull();
  });

  it("takes an invitation back at the server and forgets its link", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const links = createInvitationLinks();
    const root = await show(c, s.api, links);
    await invite(root, "Max");
    await invite(root, "Lea");
    expect(openRows(root).map((row) => row.includes("Max") || row.includes("Lea"))).toEqual([
      true,
      true,
    ]);
    labelled(root, "Einladung für Max zurücknehmen")?.click();
    await settle();
    await settle();
    expect(s.calls.filter((call) => call === "revoke")).toHaveLength(1);
    expect(s.open.map((invitation) => invitation.label)).toEqual(["Lea"]);
    expect(openRows(root)).toHaveLength(1);
    expect(openRows(root)[0]).toContain("Lea");
    expect(copyButton(root, "Max")).toBeNull();
    // The link the form still showed belongs to Lea, the last one made
    expect(copyButton(root, "Lea")).not.toBeNull();
  });

  it("says so when the server does not take it back, and keeps it listed", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const root = await show(c, s.api, createInvitationLinks());
    await invite(root, "Max");
    s.api.revokeInvitation = async () => false;
    labelled(root, "Einladung für Max zurücknehmen")?.click();
    await settle();
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      "Die Einladung ließ sich nicht zurücknehmen.",
    );
    expect(openRows(root)).toHaveLength(1);
  });

  it("does not ask for the invitations of a company as a plain member", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    s.open.push({
      id: new Uint8Array(16).fill(7),
      label: "Max",
      createdAt: 1,
      expiresAt: 2,
    });
    const openInvitations = vi.fn(s.api.openInvitations);
    const asMember = {
      ...s.api,
      openInvitations,
      members: async () => [{ ...ownerRow(c), role: "member" as const, certificate: null }],
    };
    const root = await show(c, asMember);
    expect(openInvitations).not.toHaveBeenCalled();
    expect(openList(root)).toBeNull();
  });
});

describe("making someone an owner", () => {
  // #190: the question names her as the rest of the page does, the server's word marked
  it("asks about a name only the server gives with the mark", async () => {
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
    const s = server(c, [ownerRow(c), { ...row, certificate, invitation: null }]);
    const root = await show(c, s.api);
    const select = root.querySelector<HTMLSelectElement>(
      'select[aria-label="Rolle von Anna (Name unbestätigt)"]',
    );
    if (!select) throw new Error("no role select");
    select.value = "owner";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(root.querySelector("dialog[open]")?.textContent).toContain(
      "Anna (Name unbestätigt) zum Inhaber machen?",
    );
  });

  const withAnna = async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const certificate = certify(c.opened.state.rootSecretKey ?? new Uint8Array(), {
      accountId: row.id,
      xwingPublicKey: row.xwingPublicKey ?? new Uint8Array(),
      edPublicKey: row.edPublicKey ?? new Uint8Array(),
      companyId: c.certificate.companyId,
      role: "member",
      issuedAt: 1,
      // Signed (#190): the role and the question name her as the company confirmed her
      name: "Anna",
    });
    const s = server(c, [ownerRow(c), { ...row, certificate, invitation: null }]);
    const root = await show(c, s.api);
    const select = root.querySelector<HTMLSelectElement>('select[aria-label="Rolle von Anna"]');
    if (!select) throw new Error("no role select");
    const choose = async (role: string) => {
      select.value = role;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
    };
    const dialog = () => root.querySelector<HTMLDialogElement>("dialog[open]");
    const inDialog = (text: string) =>
      [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === text);
    return { s, select, choose, dialog, inDialog };
  };

  it("asks first, and changes nothing when the answer is no", async () => {
    const { s, select, choose, dialog, inDialog } = await withAnna();
    await choose("owner");
    expect(dialog()?.textContent).toContain("Anna zum Inhaber machen?");
    expect(s.roles).toEqual([]);
    inDialog("Abbrechen")?.click();
    await settle();
    expect(dialog()).toBeNull();
    expect(s.roles).toEqual([]);
    // The selection shows the role Anna still has
    expect(select.value).toBe("member");
  });

  it("gives the role once it is confirmed", async () => {
    const { s, choose, dialog, inDialog } = await withAnna();
    await choose("owner");
    inDialog("Zum Inhaber machen")?.click();
    await settle();
    await settle();
    expect(dialog()).toBeNull();
    expect(s.roles.map((r) => r.certificate.role)).toEqual(["owner"]);
  });

  it("does not ask for the other roles", async () => {
    const { s, choose, dialog } = await withAnna();
    await choose("admin");
    expect(dialog()).toBeNull();
    expect(s.roles.map((r) => r.certificate.role)).toEqual(["admin"]);
  });
});
