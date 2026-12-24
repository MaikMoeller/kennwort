// #247, P-07: after Jonas changed Anna's name or role, a lying server serves the certificate from
// before the change. Max, who signs nothing himself, only loaded the list while it was honest: from
// then on every device of his that saw the newer certificate must refuse the earlier one.
import { type EmergencyDeps, loadEmergency } from "@kennwort/client/emergency/emergency.ts";
import { type OpenAccount, stateUpdater } from "@kennwort/client/session/open-account.ts";
import { loadVaults } from "@kennwort/client/vaults/vaults.ts";
import { type Certificate, certify, encodeBytes, type MemberView, openState } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import type { Opened } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { vaultServer } from "../vaults/vaults.test-kit.ts";
import {
  annaRow,
  invitedDevice,
  jonasCompany,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { loadMembers, type MembersDeps } from "./members.ts";

type Signed = Pick<Certificate, "role" | "issuedAt"> & { name?: string };
type Api = MembersDeps & EmergencyDeps;

/** Everywhere the app loads the members: whom someone sees, shares with, adds or names */
const LOADS: Record<string, (api: Api, account: OpenAccount) => Promise<MemberView[]>> = {
  members: async (api, account) => {
    const loaded = await loadMembers(api, account.opened() as Opened, account.updateState);
    return loaded.ok ? loaded.value.views : [];
  },
  vaults: async (api, account) => {
    const loaded = await loadVaults(api, account);
    return loaded.ok ? loaded.value.people : [];
  },
  "emergency access": async (api, account) => {
    const loaded = await loadEmergency(api, account.opened() as Opened, account.updateState);
    return loaded.ok ? loaded.value.people : [];
  },
};

const CHANGES: [string, Signed, Signed][] = [
  [
    "an earlier signed name",
    { role: "member", issuedAt: 10, name: "Anna Kaya" },
    { role: "member", issuedAt: 20, name: "Anna Weber" },
  ],
  [
    "the certificate from before a name was signed",
    { role: "member", issuedAt: 10 },
    { role: "member", issuedAt: 20, name: "Anna Weber" },
  ],
  [
    "the admin role Jonas took back",
    { role: "admin", issuedAt: 10, name: "Anna Weber" },
    { role: "member", issuedAt: 20, name: "Anna Weber" },
  ],
];

/** Max's account at Weber Haustechnik, and a server that lists Anna with the certificate it likes */
const weber = async () => {
  const jonas = await jonasCompany();
  const root = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const max = await invitedDevice(jonas);
  const { row } = annaRow(jonas);
  const rowOf = (bundle: Row, signed: Signed): Row => ({
    ...bundle,
    role: signed.role,
    invitation: null,
    certificate: certify(root, {
      accountId: bundle.id,
      xwingPublicKey: bundle.xwingPublicKey as Uint8Array,
      edPublicKey: bundle.edPublicKey as Uint8Array,
      companyId,
      ...signed,
    }),
  });
  const own: Row = { ...row, ...max.bundle, id: max.opened.accountId, name: "Max" };
  const rows = [ownerRow(jonas), rowOf(own, { role: "member", issuedAt: 5 }), row];
  const state = stateServer(max.upload);
  const api = {
    ...server(jonas, rows).api,
    ...vaultServer().api,
    ...state.deps,
    emergencyList: async () => ({ given: [], received: [], revocations: [] }),
  } as unknown as Api;
  /** What the server lists for Anna from now on */
  const serve = (signed: Signed) => {
    rows[2] = rowOf(row, signed);
  };
  const anna = (views: MemberView[]) => {
    const view = views.find((v) => encodeBytes(v.accountId) === encodeBytes(row.id));
    return view && { status: view.status, name: view.name, wrapsTo: view.certificate?.role };
  };
  /** One more device of Max's with the account open, as it was before any load */
  const device = (): OpenAccount => {
    let current: Opened | undefined = max.opened;
    const opened = () => current;
    return { opened, updateState: stateUpdater(opened, (value) => (current = value)) };
  };
  return { max, api, state, serve, anna, device, annaId: encodeBytes(row.id) };
};

const refused = { status: "invalid", name: null, wrapsTo: undefined };

describe.each(Object.entries(LOADS))("a certificate played back when loading %s", (_name, load) => {
  it.each(CHANGES)("%s does not count for a device that saw the newer one", async (...change) => {
    const [, earlier, newer] = change;
    const w = await weber();
    w.serve(newer);
    const honest = w.anna(await load(w.api, w.max.session));
    expect(honest).toEqual({ status: "certified", name: newer.name, wrapsTo: newer.role });
    w.serve(earlier);
    expect(w.anna(await load(w.api, w.max.session))).toEqual(refused);
  });

  it("does not count on a second open device that saw the newer one after the first", async () => {
    const w = await weber();
    const [phone, laptop] = [w.device(), w.device()];
    const [, earlier, newer] = CHANGES[0] as (typeof CHANGES)[number];
    w.serve(newer);
    await load(w.api, phone);
    await load(w.api, laptop);
    w.serve(earlier);
    expect(w.anna(await load(w.api, laptop))).toEqual(refused);
  });

  it("does not count when the server also refuses to keep the account state", async () => {
    const w = await weber();
    const [, earlier, newer] = CHANGES[0] as (typeof CHANGES)[number];
    const refusing = { ...w.api, writeState: async () => ({ ok: false as const, stale: false }) };
    w.serve(newer);
    await load(refusing, w.max.session);
    w.serve(earlier);
    expect(w.anna(await load(refusing, w.max.session))).toEqual(refused);
  });

  it("is kept in the account state, for the devices that unlock later", async () => {
    const w = await weber();
    const [, earlier, newer] = CHANGES[0] as (typeof CHANGES)[number];
    w.serve(earlier);
    await load(w.api, w.max.session);
    w.serve(newer);
    await load(w.api, w.max.session);
    const { accountKey, accountId } = w.max.opened;
    const { state, stateCounter } = w.state.current();
    const kept = openState(accountKey, accountId, stateCounter, state);
    expect(kept.ok && kept.value.certificates[w.annaId]).toBe(20);
  });

  it("writes the account state once, not again while nothing is newer", async () => {
    const w = await weber();
    w.serve({ role: "member", issuedAt: 10, name: "Anna Weber" });
    await load(w.api, w.max.session);
    await load(w.api, w.max.session);
    expect(w.state.writes).toEqual([1]);
  });
});
