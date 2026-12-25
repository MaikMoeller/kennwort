import type { Vault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, idKey } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { withQueries } from "../queries.test-kit.tsx";
import { createQueryClient } from "../queries.ts";
import { createVaultStore } from "../vaults/vault-store.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { annaRow, ownerRow, type Row } from "./members.test-kit.ts";
import { MembersPage } from "./members-page.tsx";
import { givable } from "./vault-offer.tsx";

// #326: right after confirming someone, the vaults they may open, instead of a second way there
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
};

/** Jonas with these shared vaults beside his own, and Anna, whom he confirms now */
const confirmed = async (names: string[]) => {
  setLocale("de", { reload: false });
  const rows: Row[] = [];
  const { c, api: vaultApi, store, members } = await jonasWithVaults(() => rows);
  const api = { ...members.api, ...vaultApi };
  const anna = annaRow(c).row;
  rows.push(ownerRow(c), anna);
  const vaults = createVaultStore(api, c.session);
  await vaults.reload();
  for (const name of names) await vaults.create(name);
  const refusing: { vault: string; until?: Promise<void> } = { vault: "" };
  const appended: string[] = [];
  const guarded: typeof api = {
    ...api,
    appendLog: async (...args) => {
      const id = encodeBytes(args[1].vaultId);
      appended.push(id);
      await refusing.until;
      return id === refusing.vault ? "refused" : api.appendLog(...args);
    },
    certify: async (...args) => {
      const done = await api.certify(...args);
      rows[1] = { ...anna, certificate: members.certified[0] ?? null, invitation: null };
      return done;
    },
  };
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () =>
      withQueries(
        () => (
          <MembersPage
            session={c.session}
            api={guarded}
            origin="https://k.test"
            vaults={{ api: guarded, store: vaults }}
          />
        ),
        createQueryClient(),
      ),
    root,
  );
  await settle();
  const click = async (text: string) => {
    [...root.querySelectorAll("button")].find((b) => b.textContent === text)?.click();
    await settle();
  };
  await click("Bestätigen");
  const idOf = (name: string) => {
    const shown = vaults.shown();
    const ready = shown.state === "ready" ? shown.vaults : [];
    return ready.find((v) => v.name === name)?.idText ?? "";
  };
  const roleIn = (name: string) =>
    store.vaults
      .get(idOf(name))
      ?.entries.findLast((e) => encodeBytes(e.accountId) === encodeBytes(anna.id))?.role;
  const dialog = () => root.querySelector("dialog");
  const choose = (name: string, role: string) => {
    const label = [...root.querySelectorAll("dialog label")].find((l) => l.textContent === name);
    const select = document.getElementById(label?.getAttribute("for") ?? "") as HTMLSelectElement;
    select.value = role;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    flush();
  };
  const labels = () => [...root.querySelectorAll("dialog label")].map((l) => l.textContent);
  return { root, click, dialog, choose, labels, roleIn, idOf, refusing, appended };
};

describe("vaults right after confirming someone", () => {
  it("offers the shared vaults, never the personal one, and gives the chosen role", async () => {
    const p = await confirmed(["Büro", "Baustelle"]);
    expect(p.dialog()?.textContent).toContain("Tresore für Anna");
    expect(p.labels().sort()).toEqual(["Baustelle", "Büro"]);
    const submit = [...p.root.querySelectorAll<HTMLButtonElement>("dialog button")].find(
      (b) => b.textContent === "Freigeben",
    );
    // Nothing is chosen beforehand: access is only what Jonas picks
    expect(submit?.disabled).toBe(true);
    p.choose("Büro", "read");
    expect(submit?.disabled).toBe(false);
    await p.click("Freigeben");
    expect(p.dialog()).toBeNull();
    expect(p.roleIn("Büro")).toBe("read");
    expect(p.roleIn("Baustelle")).toBeUndefined();
  });

  it("gives nothing when skipped", async () => {
    const p = await confirmed(["Büro"]);
    p.choose("Büro", "edit");
    await p.click("Überspringen");
    expect(p.dialog()).toBeNull();
    expect(p.appended).toEqual([]);
    expect(p.root.querySelectorAll("li")[1]?.textContent).toContain("Bestätigt");
  });

  it("asks nothing when there is no vault to share", async () => {
    const p = await confirmed([]);
    expect(p.root.querySelectorAll("li")[1]?.textContent).toContain("Bestätigt");
    expect(p.dialog()).toBeNull();
  });

  it("names the vault that failed and tries only that one again", async () => {
    const p = await confirmed(["Büro", "Baustelle"]);
    p.refusing.vault = p.idOf("Büro");
    p.choose("Büro", "edit");
    p.choose("Baustelle", "read");
    await p.click("Freigeben");
    const alert = p.root.querySelector('dialog [role="alert"]')?.textContent;
    expect(alert).toContain("Büro");
    expect(alert).not.toContain("Baustelle");
    expect(p.labels()).toEqual(["Büro"]);
    expect(p.roleIn("Baustelle")).toBe("read");
    p.refusing.vault = "";
    p.appended.length = 0;
    await p.click("Freigeben");
    expect(p.appended).toEqual([p.idOf("Büro")]);
    expect(p.dialog()).toBeNull();
    expect(p.roleIn("Büro")).toBe("edit");
  });

  // Closed meanwhile, nobody would hear of a vault that failed
  it("stays open at × while it gives, and says then what failed", async () => {
    const p = await confirmed(["Büro"]);
    const held = Promise.withResolvers<void>();
    p.refusing.vault = p.idOf("Büro");
    p.refusing.until = held.promise;
    p.choose("Büro", "read");
    await p.click("Freigeben");
    const close = () => p.root.querySelector<HTMLElement>('dialog [aria-label="Schließen"]');
    close()?.click();
    p.dialog()?.close();
    await settle();
    expect(p.dialog()?.open).toBe(true);
    held.resolve();
    await settle();
    expect(p.root.querySelector('dialog [role="alert"]')?.textContent).toContain("Büro");
    close()?.click();
    await settle();
    expect(p.dialog()).toBeNull();
  });
});

describe("givable", () => {
  const anna = new Uint8Array(16).fill(3);
  const vault = (idText: string, role: string, part: object = {}) =>
    ({
      idText,
      role,
      log: { members: new Map(), rotationDue: false, ...part },
    }) as unknown as Vault;

  it("takes only shared vaults this account manages and the person is not in", () => {
    const vaults = [
      vault("a", "manage"),
      vault("b", "edit"),
      vault("c", "read"),
      vault("d", "manage", { members: new Map([[idKey(anna), {}]]) }),
      vault("e", "manage", { rotationDue: true }),
      vault("own", "manage"),
    ];
    expect(givable(vaults, "own", anna).map((v) => v.idText)).toEqual(["a"]);
  });
});
