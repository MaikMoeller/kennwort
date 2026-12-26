// #247, P-07, P-22: the offline copy holds the member list this device had last, the
// account state what any device of the account saw. Jonas signs Anna's name anew, Max's phone sees
// it, and Max's laptop, still open, takes the phone's account state with the next one it writes.
// Then the laptop loses its connection: nobody lied, so its vaults must still open from the copy
import { createApi } from "@kennwort/client/session/api.ts";
import {
  type OpenAccount,
  type Opened,
  stateUpdater,
} from "@kennwort/client/session/open-account.ts";
import { loadVaults, newVault, type VaultDeps } from "@kennwort/client/vaults/vaults.ts";
import { addMember, certify, encodeBytes, toWire } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import {
  annaRow,
  invitedDevice,
  jonasCompany,
  ownerRow,
  type Row,
} from "../members/members.test-kit.ts";
import { followingOtherDevices } from "../session/state-changes.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { vaultServer } from "../vaults/vaults.test-kit.ts";
import { memoryKeyValue } from "./key-value.ts";
import { createLocalCopy } from "./local-copy.ts";

const json = (value: unknown) => (value instanceof Uint8Array ? encodeBytes(value) : value);

/** Weber Haustechnik as an honest server serves it over HTTP, and Max's account with a vault */
const weber = async () => {
  const jonas = await jonasCompany();
  const root = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const max = await invitedDevice(jonas);
  const { row } = annaRow(jonas);
  const certified = (bundle: Row, issuedAt: number, name: string): Row => ({
    ...bundle,
    role: "member",
    invitation: null,
    certificate: certify(root, {
      accountId: bundle.id,
      xwingPublicKey: bundle.xwingPublicKey as Uint8Array,
      edPublicKey: bundle.edPublicKey as Uint8Array,
      companyId,
      role: "member",
      issuedAt,
      name,
    }),
  });
  const own: Row = { ...row, ...max.bundle, id: max.opened.accountId, name: "Max" };
  const rows = [ownerRow(jonas), certified(own, 5, "Max Lang"), certified(row, 10, "Anna Kaya")];
  const state = stateServer(max.upload);
  const vaults = vaultServer(max.opened.accountId, () => max.opened.accountId);
  const net = { up: true, lists: 0 };
  const answers = async (path: string): Promise<unknown> => {
    if (path === "/api/company")
      return {
        id: encodeBytes(companyId),
        rootPublicKey: encodeBytes(jonas.rootPublicKey),
        policy: null,
        recoveryPublicKey: null,
        rootChanges: [],
      };
    if (path === "/api/members") {
      net.lists += 1;
      return {
        members: rows.map((r) => ({
          ...toWire(r),
          certificate: r.certificate && toWire(r.certificate),
        })),
      };
    }
    if (path === "/api/vaults") return { vaults: (await vaults.api.vaults("t"))?.map(toWire) };
    const [, id, what] = /^\/api\/vaults\/([\w-]+)\/(log|keys)$/.exec(path) ?? [];
    const vaultId = Buffer.from(id ?? "", "base64url") as Uint8Array;
    if (what === "log") return { entries: (await vaults.api.vaultLog("t", vaultId))?.map(toWire) };
    if (what === "keys") return { keys: (await vaults.api.vaultKeys("t", vaultId))?.map(toWire) };
    return undefined;
  };
  const send = (async (input) => {
    if (!net.up) throw new TypeError("Failed to fetch");
    const answer = await answers(String(input));
    return answer === undefined
      ? Response.json({ error: "not-found" }, { status: 404 })
      : new Response(JSON.stringify(answer, (_key, value) => json(value)));
  }) as typeof fetch;
  /** A device of Max's with the account open; the laptop keeps an offline copy */
  const device = (copy?: ReturnType<typeof createLocalCopy>) => {
    const calls = createApi(
      copy ? copy.fetch(send) : send,
      "https://kennwort.weber-haustechnik.test",
    );
    const api: VaultDeps = {
      ...calls,
      newVault: vaults.api.newVault,
      appendLog: vaults.api.appendLog,
      keys: async (token) => (net.up ? state.deps.keys(token) : undefined),
      writeState: async (...args) =>
        net.up ? state.deps.writeState(...args) : { ok: false, stale: false },
    };
    let current: Opened | undefined = max.opened;
    const opened = () => current;
    const update = stateUpdater(opened, (value) => (current = value), copy);
    // As session.ts wires it
    const account: OpenAccount = {
      opened,
      updateState: followingOtherDevices(api, copy, opened, update),
    };
    return { api, account };
  };
  const rename = () => {
    rows[2] = certified(row, 20, "Anna Weber");
  };
  return { max, vaults, net, device, rename, anna: rows[2]?.certificate };
};

/** Max's phone and his laptop with an offline copy, both open, and his vault “Baustelle” with Anna */
const baustelle = async () => {
  const w = await weber();
  const copy = createLocalCopy(memoryKeyValue());
  await copy.useAccount(encodeBytes(w.max.opened.accountId));
  const laptop = w.device(copy);
  const phone = w.device();
  const made = await newVault(laptop.api, laptop.account, "Baustelle");
  if (!made.ok) throw new Error(made.error);
  const loaded = await loadVaults(laptop.api, laptop.account);
  const vault = loaded.ok ? loaded.value.vaults[0] : undefined;
  if (!vault || !w.anna) throw new Error("no vault");
  const signer = {
    accountId: w.max.opened.accountId,
    edSecretKey: w.max.opened.keyBlock.ed.secretKey,
  };
  const access = { role: "edit" as const, validUntil: 0 };
  const added = addMember(signer, vault.log, vault.ring, w.anna, access, vault.log.time);
  await w.vaults.api.appendLog("t", added.entry, added.wrappedKey);
  const names = async () => {
    const again = await loadVaults(laptop.api, laptop.account);
    if (!again.ok) return again.error;
    return { open: again.value.vaults.map((v) => v.name), refused: again.value.refused };
  };
  expect(await names()).toEqual({ open: ["Baustelle"], refused: [] });
  /** The laptop notes something else, such as the month whose security report was read */
  const note = async (reportSeen: string) => {
    const saved = await laptop.account.updateState(laptop.api, (state) => ({
      ...state,
      reportSeen,
    }));
    expect(saved.ok).toBe(true);
  };
  return { ...w, phone, names, note };
};

describe("the vaults from the offline copy after another device saw a newer certificate", () => {
  it("still open: the copy is older than the account state, but no server lied", async () => {
    const w = await baustelle();
    // Jonas signs Anna's name anew; the phone loads, the laptop stays open
    w.rename();
    expect((await loadVaults(w.phone.api, w.phone.account)).ok).toBe(true);
    await w.note("2026-12");
    // On the way to the customer: no connection
    w.net.up = false;
    expect(await w.names()).toEqual({ open: ["Baustelle"], refused: [] });
  });

  it("asks for the member list again only when the state brought a newer certificate", async () => {
    const w = await baustelle();
    const before = w.net.lists;
    await w.note("2026-11");
    expect(w.net.lists).toBe(before);
  });
});
