// #184: an admin who joined after the company's root changed still learns, for the audit log, which
// keys the others signed with under the root before; nothing else goes by it
import { certify, emptyState, encodeBytes } from "@kennwort/core";
import { anna, id, jonas, type person } from "@kennwort/core/testing";
import { ed25519KeyPair, rootFingerprint, signRootChange } from "@kennwort/crypto";
import { expect, it } from "vitest";
import type { Opened, UpdateState } from "../session/open-account.ts";
import { trustOf, type VaultDeps } from "./vaults.ts";

const company = id(0xc0);
const [first, second] = [1, 2].map((byte) => ed25519KeyPair(new Uint8Array(32).fill(byte))) as [
  ReturnType<typeof ed25519KeyPair>,
  ReturnType<typeof ed25519KeyPair>,
];
const cert = (p: ReturnType<typeof person>, root: typeof first, issuedAt: number) =>
  certify(root.secretKey, {
    accountId: p.id,
    xwingPublicKey: p.xwing.publicKey,
    edPublicKey: p.ed.publicKey,
    companyId: company,
    role: "admin",
    issuedAt,
  });

it("gives the audit log the certificates under a root replaced before this account joined", async () => {
  const [earlier, now] = [cert(anna, first, 100), cert(anna, second, 300)];
  const left = cert(jonas, first, 100);
  const row = (
    p: ReturnType<typeof person>,
    certificate: typeof now,
    previous: (typeof now)[],
  ) => ({
    id: p.id,
    role: "admin" as const,
    name: null,
    xwingPublicKey: p.xwing.publicKey,
    edPublicKey: p.ed.publicKey,
    certificate,
    invitation: null,
    previous,
  });
  const api = {
    company: async () => ({
      id: encodeBytes(company),
      rootPublicKey: second.publicKey,
      policy: null,
      recoveryPublicKey: null,
      rootChanges: [signRootChange(first.secretKey, second.secretKey, company, 200)],
    }),
    members: async () => [row(anna, now, [earlier]), row(jonas, left, [])],
  } as unknown as VaultDeps;
  const opened = { token: "t", state: emptyState(rootFingerprint(second.publicKey)) };
  let { state } = opened;
  const updateState: UpdateState = async (_api, change) => {
    state = change(state) ?? state;
    return { ok: true, value: state };
  };
  const checked = await trustOf(api, opened as unknown as Opened, updateState);
  expect(checked?.people).toMatchObject([
    { status: "certified", previous: [], earlier: [earlier] },
    { status: "invalid", earlier: [left] },
  ]);
  expect(checked?.trust.certificates.size).toBe(1);
  expect(checked?.trust.history?.size).toBe(0);
  // Remembered is only what the root in force signed (#247)
  expect(state.certificates).toEqual({ [encodeBytes(anna.id)]: 300 });
});
