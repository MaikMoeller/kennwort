import { certify, encodeBytes } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readInvitation } from "../account/invite-page.tsx";
import { withQueries } from "../queries.test-kit.tsx";
import { createQueryClient, refreshPeople } from "../queries.ts";
import { annaRow, jonasCompany, ownerRow, server } from "./members.test-kit.ts";
import type { MembersDeps } from "./members.ts";
import { MembersPage } from "./members-page.tsx";
import { KEYS_MAX_MS, KEYS_MS } from "./members-query.ts";

// K-304 part 2: the members page in German
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};

const show = async (
  c: Awaited<ReturnType<typeof jonasCompany>>,
  api: MembersDeps,
  client = createQueryClient(),
) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () =>
      withQueries(
        () => <MembersPage session={c.session} api={api} origin="https://k.test" />,
        client,
      ),
    root,
  );
  flush();
  await settle();
  return root;
};
const rows = (root: ParentNode) =>
  [...root.querySelectorAll("li")].map((li) => li.textContent ?? "");
const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent?.includes(text));

describe("MembersPage", () => {
  it("lists Jonas as confirmed owner and Anna to confirm; confirming shows her confirmed", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const s = server(c, [ownerRow(c), row]);
    const root = await show(c, s.api);
    expect(root.querySelector("h1")?.textContent).toBe("Mitglieder");
    expect(rows(root)[0]).toContain("Du");
    expect(rows(root)[0]).toContain("Inhaber");
    expect(rows(root)[0]).toContain("Bestätigt");
    expect(rows(root)[1]).toContain("Anna");
    expect(rows(root)[1]).toContain("Mitarbeiter");
    // After the upload the server lists Anna with her certificate
    s.api.members = async () => [
      ownerRow(c),
      { ...row, certificate: s.certified[0] ?? null, invitation: null },
    ];
    s.calls.length = 0; // the load before remembered Jonas's certificate (#247)
    button(root, "Bestätigen")?.click();
    await settle();
    await settle();
    // Remembered, uploaded, and the certificate remembered once the list shows it (#247)
    expect(s.calls).toEqual(["state", "certify", "state"]);
    expect(rows(root)[1]).toContain("Bestätigt");
  });

  it("invites with a name and shows the link to copy", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const root = await show(c, s.api);
    const name = root.querySelector<HTMLInputElement>("form input");
    if (!name) throw new Error("no name field");
    name.value = "Sandra";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    flush();
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    // The name goes into the account state first (#190), then the invitation to the server
    await settle();
    await settle();
    const link = root.querySelector<HTMLInputElement>('[data-testid="invitation-link"]');
    expect(link?.value).toMatch(
      /^https:\/\/k\.test\/invite\/[\w-]{22}#token=einmal&s=[\w-]{43}&root=[\w-]{43}$/,
    );
    expect(button(root, "Kopieren")).toBeDefined();
  });

  it("says why a confirmation is refused", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c, new Uint8Array(32));
    const root = await show(c, server(c, [ownerRow(c), row]).api);
    button(root, "Bestätigen")?.click();
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      "Diese Schlüssel gehören nicht zu deiner Einladung. Kennwort bestätigt sie nicht.",
    );
  });

  it("shows no members under a root key that is not the pinned one, and no invite to a member", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const lying = {
      ...s.api,
      company: async () => ({
        id: encodeBytes(c.certificate.companyId),
        rootPublicKey: ed25519KeyPair().publicKey,
        policy: null,
        recoveryPublicKey: null,
      }),
    };
    const root = await show(c, lying);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Firmenschlüssel");
    expect(root.querySelector("li")).toBeNull();
    dispose();
    const asMember = {
      ...s.api,
      members: async () => [{ ...ownerRow(c), role: "member" as const, certificate: null }],
    };
    const plain = await show(c, asMember);
    expect(plain.querySelector("form")).toBeNull();
    expect(rows(plain)[0]).toContain("Wartet auf Bestätigung");
    dispose();
    const gone = await show(c, { ...s.api, members: async () => undefined });
    expect(gone.querySelector('[role="alert"]')?.textContent).toBe(
      "Die Mitglieder konnten nicht geladen werden.",
    );
  });
});

describe("MembersPage while someone joins", () => {
  // The account is there a moment before its keys, and no further news comes with them
  it("asks again until the keys of who accepted are there, then offers „Bestätigen“", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const s = server(c, [
      ownerRow(c),
      { ...row, xwingPublicKey: null, edPublicKey: null, invitation: null },
    ]);
    vi.useFakeTimers();
    try {
      const root = await show(c, s.api);
      expect(rows(root)[1]).toContain("Wartet auf Bestätigung");
      const members = vi.fn(async () => [ownerRow(c), row]);
      s.api.members = members;
      await vi.advanceTimersByTimeAsync(KEYS_MS);
      await settle();
      expect(button(root, "Bestätigen")).toBeDefined();
      await vi.advanceTimersByTimeAsync(10 * KEYS_MS);
      expect(members).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Anna accepted, her keys are not there yet; the time is the test's */
  const waitingForKeys = async (
    work: (page: {
      root: HTMLElement;
      members: ReturnType<typeof vi.fn<MembersDeps["members"]>>;
      pass: (ms: number) => Promise<void>;
    }) => Promise<void>,
  ) => {
    const c = await jonasCompany();
    const keyless = { xwingPublicKey: null, edPublicKey: null, invitation: null };
    const s = server(c, [ownerRow(c), { ...annaRow(c).row, ...keyless }]);
    vi.useFakeTimers();
    try {
      const root = await show(c, s.api);
      const members = vi.fn(s.api.members);
      s.api.members = members;
      await work({
        root,
        members,
        pass: async (ms) => {
          await vi.advanceTimersByTimeAsync(ms);
          await settle();
        },
      });
    } finally {
      vi.useRealTimers();
    }
  };

  it("keeps the list and what is typed when an answer fails, says so, and asks on", () =>
    waitingForKeys(async ({ root, members, pass }) => {
      const name = root.querySelector("form input") as HTMLInputElement;
      name.value = "Sandra";
      name.dispatchEvent(new Event("input", { bubbles: true }));
      members.mockResolvedValueOnce(undefined);
      await pass(KEYS_MS);
      expect(rows(root)).toHaveLength(2);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain("nicht geladen");
      await pass(KEYS_MAX_MS);
      expect(root.querySelector('[role="alert"]')).toBeNull();
      expect(root.querySelector("form input")).toBe(name);
      expect(name.value).toBe("Sandra");
    }));

  it("asks ever more rarely, at last every 30 s, so a forgotten page is no load", () =>
    waitingForKeys(async ({ members, pass }) => {
      await pass(60_000);
      expect(members.mock.calls.length).toBeLessThanOrEqual(5);
      members.mockClear();
      await pass(10 * KEYS_MAX_MS);
      expect(members).toHaveBeenCalledTimes(10);
    }));

  // #325: the list loads anew by itself when someone accepts, also while Jonas is in one of its rows
  it("shows who joined after a refresh, and keeps the other rows and the focus in them", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const client = createQueryClient();
    const root = await show(c, s.api, client);
    const own = root.querySelector<HTMLElement>('ul[aria-label="Mitglieder"] li button');
    own?.focus();
    expect(own).not.toBeNull();
    expect(document.activeElement).toBe(own);
    s.api.members = async () => [ownerRow(c), annaRow(c).row];
    void refreshPeople(client)();
    await settle();
    await settle();
    expect(button(root, "Bestätigen")).toBeDefined();
    expect(document.activeElement).toBe(own);
  });
});

describe("MembersPage roles", () => {
  it("lets Jonas give a confirmed member another role, but not himself", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const root = c.opened.state.rootSecretKey ?? new Uint8Array();
    const signed = {
      accountId: row.id,
      xwingPublicKey: row.xwingPublicKey ?? new Uint8Array(),
      edPublicKey: row.edPublicKey ?? new Uint8Array(),
      companyId: c.certificate.companyId,
      role: "member" as const,
      issuedAt: 1,
      // Her name signed with her keys, as Jonas's confirmation does it (#190)
      name: "Anna",
    };
    const anna = { ...row, certificate: certify(root, signed), invitation: null };
    const rows = [ownerRow(c), anna];
    const s = server(c, rows);
    const page = await show(c, s.api);
    expect(page.querySelectorAll("select")).toHaveLength(1);
    const select = page.querySelector<HTMLSelectElement>('select[aria-label="Rolle von Anna"]');
    if (!select) throw new Error("no role select");
    expect(select.value).toBe("member");
    select.value = "admin";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(s.roles.map((r) => r.certificate.role)).toEqual(["admin"]);
    expect(s.roles[0]?.rootGrant).toBeDefined();
    // Another owner was first (#315): the page says so and shows the role she has now
    s.api.changeRole = async () => {
      rows[1] = { ...anna, certificate: certify(root, { ...signed, issuedAt: 5_000_000_000 }) };
      return "stale";
    };
    expect(select.value).toBe("admin");
    select.value = "admin";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      flush();
      expect(page.querySelector('[role="alert"]')?.textContent).toBe(
        "Jemand anderes hat dieses Mitglied gerade geändert. Hier steht jetzt der neue Stand. Ändere die Rolle noch einmal, falls sie nicht passt.",
      );
      expect(select.value).toBe("member");
    });
    s.api.changeRole = async () => "failed";
    select.value = "owner";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    // „Inhaber“ asks first (#186, members-invitations.test.tsx)
    button(page.querySelector("dialog[open]") ?? page, "Zum Inhaber machen")?.click();
    await vi.waitFor(() => {
      flush();
      expect(page.querySelector('[role="alert"]')?.textContent).toBe(
        "Die Rolle konnte nicht geändert werden, zum Beispiel weil die Verbindung abgebrochen ist. Schau nach, welche Rolle hier steht, und ändere sie noch einmal, falls sie nicht passt.",
      );
    });
  });
});

describe("the invitation link of the members page", () => {
  // #326: only the name the company root signed, not what the server's list says
  it("puts the signed name of who invites into the link, never one only the server states", async () => {
    // Each on its own device: one that saw the signed name takes no earlier certificate (#247)
    for (const by of ["Jonas Weber", undefined]) {
      const c = await jonasCompany();
      const root = c.opened.state.rootSecretKey;
      if (!root) throw new Error("no root key");
      const issuedAt = c.certificate.issuedAt + 1;
      const row = by
        ? { ...ownerRow(c), certificate: certify(root, { ...c.certificate, issuedAt, name: by }) }
        : { ...ownerRow(c), name: "Eve" };
      const page = await show(c, server(c, [row]).api);
      const name = page.querySelector<HTMLInputElement>("form input") as HTMLInputElement;
      name.value = "Sandra";
      name.dispatchEvent(new Event("input", { bubbles: true }));
      flush();
      page.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
      await settle();
      await settle();
      const link = page.querySelector<HTMLInputElement>('[data-testid="invitation-link"]');
      expect(readInvitation(new URL(link?.value ?? "").hash)?.by).toBe(by);
      dispose();
    }
  });
});
