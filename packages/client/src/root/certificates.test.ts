// #247, P-07: what an account remembers of the certificates it saw. Jonas, the owner, invited Anna
// (bundle 1); she renewed her keys (bundle 2, P-12), and he confirmed them on his phone. His laptop
// learns of it from the member list
import {
  type AccountState,
  certificateFingerprint,
  certify,
  emptyState,
  encodeBytes,
  type MemberView,
  mergeStates,
  sealState,
} from "@kennwort/core";
import {
  ed25519KeyPair,
  newAccountKey,
  newKeyBlock,
  rootFingerprint,
  xwingKeyPair,
} from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { type Opened, stateUpdater } from "../session/open-account.ts";
import type { StateDeps } from "../session/state-sync.ts";
import { rememberCertificates } from "./certificates.ts";

const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const pin = rootFingerprint(root.publicKey);
const annaId = new Uint8Array(16).fill(0x20);
const anna = encodeBytes(annaId);
const certificateOf = (seed: number, issuedAt: number) =>
  certify(root.secretKey, {
    accountId: annaId,
    xwingPublicKey: xwingKeyPair(new Uint8Array(32).fill(seed)).publicKey,
    edPublicKey: ed25519KeyPair(new Uint8Array(32).fill(seed)).publicKey,
    companyId: new Uint8Array(16).fill(0xc0),
    role: "member",
    issuedAt,
  });
const first = certificateOf(1, 10);
const renewed = certificateOf(2, 20);
const listed: MemberView[] = [
  { accountId: annaId, name: null, role: "member", status: "certified", certificate: renewed },
];
const knowing = (certificate: typeof first): AccountState => ({
  ...emptyState(pin),
  certificates: { [anna]: certificate.issuedAt },
  bundles: { [anna]: certificateFingerprint(certificate) },
});

/** Jonas's laptop with what it knew before, and a server that has the phone's state or is away */
const laptop = (state: AccountState, served?: AccountState) => {
  const accountKey = newAccountKey();
  const accountId = new Uint8Array(16).fill(1);
  let current: Opened = {
    accountId,
    accountKey,
    keyBlock: newKeyBlock(pin),
    state,
    token: "t",
  };
  const api: StateDeps = {
    keys: async () =>
      served && {
        accountId,
        accountSalt: new Uint8Array(16),
        keyBlock: new Uint8Array(),
        state: sealState(accountKey, accountId, 0, served),
        stateCounter: 0,
        unlock: { passphrase: new Uint8Array(), recovery: new Uint8Array() },
      },
    writeState: async () => ({ ok: true }),
  };
  const opened = () => current;
  const updateState = stateUpdater(opened, (value) => {
    current = value;
  });
  /** The members as loaded for the account in this state, by default the one still open */
  const remember = (views: MemberView[], loadedFor = state) =>
    rememberCertificates(api, { ...current, state: loadedFor }, updateState, root.publicKey, views);
  return { remember, state: () => current.state };
};

describe("rememberCertificates", () => {
  it("lets the known bundle follow the newer certificate, so the devices still merge", async () => {
    // The connection drops right after the member list arrived: remembered on this device alone
    const offline = laptop(knowing(first));
    await offline.remember(listed);
    expect(offline.state().certificates[anna]).toBe(20);
    expect(offline.state().bundles[anna]).toEqual(certificateFingerprint(renewed));
    expect(mergeStates(offline.state(), knowing(renewed)).ok).toBe(true);
  });

  it("takes over what another device of the account remembered first", async () => {
    const second = laptop(knowing(first), knowing(renewed));
    await second.remember(listed);
    expect(second.state()).toMatchObject({ ...knowing(renewed), rekeyed: [anna] });
  });

  it("notes the bundle with the certificate for an account it knew none of", async () => {
    const fresh = laptop(emptyState(pin), emptyState(pin));
    await fresh.remember(listed);
    expect(fresh.state().certificates).toEqual({ [anna]: 20 });
    expect(fresh.state().bundles).toEqual({ [anna]: certificateFingerprint(renewed) });
  });

  it("leaves two devices able to merge when only one knew the earlier bundle", async () => {
    // Both saw the renewed bundle while the server took no state; the one that knew none writes first
    const [knew, fresh] = [laptop(knowing(first)), laptop(emptyState(pin))];
    await knew.remember(listed);
    await fresh.remember(listed);
    const written = mergeStates(fresh.state(), knowing(first));
    expect(written.ok && mergeStates(knew.state(), written.value).ok).toBe(true);
  });

  it.each([
    ["the newer one first", [renewed, first]],
    ["the earlier one first", [first, renewed]],
  ])("keeps the newer of two certificates listed for one account, %s", async (_name, twice) => {
    const device = laptop(emptyState(pin), emptyState(pin));
    await device.remember(
      twice.map((certificate) => ({ ...(listed[0] as MemberView), certificate })),
    );
    const { certificates, bundles } = knowing(renewed);
    expect(device.state()).toMatchObject({ certificates, bundles });
  });

  it("changes nothing for a certificate older than the one known", async () => {
    const before = knowing(renewed);
    const knows = laptop(before, before);
    await knows.remember([{ ...(listed[0] as MemberView), certificate: first }]);
    expect(knows.state()).toBe(before);
  });

  // K-605: Jonas switches to his other company while the member list is still on its way
  it("writes nothing into another company's account that was opened meanwhile", async () => {
    const otherRoot = ed25519KeyPair(new Uint8Array(32).fill(9)).publicKey;
    const other = emptyState(rootFingerprint(otherRoot));
    for (const served of [other, undefined]) {
      const device = laptop(other, served);
      await device.remember(listed, knowing(first));
      expect(device.state()).toBe(other);
    }
  });
});
