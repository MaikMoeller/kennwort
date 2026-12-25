import { describe, expect, it } from "vitest";
import { policyToWire, signPolicy, standardPolicy } from "../membership/policy.ts";
import { certificate, jonas, root } from "../sync/test/fixtures.ts";
import { around, b, needsAllOf, raw, refuses } from "../sync/test/wire-cases.ts";
import { toWire } from "../sync/wire.ts";
import {
  AcceptRequest,
  CredentialIdText,
  InvitationRequest,
  KeyBlockUpdate,
  KeysUpload,
  OidcEnrolRequest,
  PairingAnswer,
  PassphraseChange,
  PollRequest,
  RekeyBody,
  Renewal,
  SEALED_KEY_BLOCK_LENGTH,
  SEALED_SECRET_LENGTH,
  SetupRequest,
  StateUpdate,
  TicketRequest,
  UnlockPasskeyUpload,
} from "./requests.ts";

// What the server takes from a client (issue #169): the lengths of F-01 and F-02 to the byte
const enrolment = { accountId: b(16, 2), loginPublicKey: b(32, 3), accountSalt: b(16, 4) };
const enrolmentRead = {
  accountId: b(16, 2),
  loginPublicKey: raw(32, 3),
  accountSalt: raw(16, 4),
};
const enrolmentBad = {
  accountId: around(16),
  loginPublicKey: around(32),
  accountSalt: around(16),
};
const counters = [0, -1, 1.5, "1"];

it("a sealed secret is 73 bytes long, a sealed key block 149", () => {
  expect(SEALED_SECRET_LENGTH).toBe(73);
  expect(SEALED_KEY_BLOCK_LENGTH).toBe(149);
});

describe("setting up and enrolling", () => {
  it("reads a setup, the IDs checked but kept as text, with the first policy or without", () => {
    const body = { code: "c", companyId: b(16, 1), ...enrolment, rootPublicKey: b(32, 5) };
    const read = { ...body, ...enrolmentRead, rootPublicKey: raw(32, 5) };
    expect(SetupRequest.parse(body)).toEqual(read);
    const policy = signPolicy(root.secretKey, { ...standardPolicy(raw(16, 1)), version: 1 });
    const named = { ...body, policy: policyToWire(policy) };
    expect(SetupRequest.parse(named)).toEqual({ ...read, policy });
    needsAllOf(SetupRequest, named, ["policy"]);
    refuses(SetupRequest, named, {
      policy: [{}, null],
      code: ["x".repeat(257), 1],
      companyId: around(16),
      rootPublicKey: around(32),
      ...enrolmentBad,
    });
    // The empty code is a wrong code, not a malformed request
    for (const code of ["", "x".repeat(256)])
      expect(SetupRequest.safeParse({ ...body, code }).success).toBe(true);
  });

  it("reads the answer to an invitation", () => {
    const body = { token: "t", ...enrolment };
    expect(AcceptRequest.parse(body)).toEqual({ token: "t", ...enrolmentRead });
    needsAllOf(AcceptRequest, body);
    refuses(AcceptRequest, body, { token: ["", "x".repeat(129)], ...enrolmentBad });
    expect(AcceptRequest.safeParse({ ...body, token: "x".repeat(128) }).success).toBe(true);
  });

  it("reads a ticket and the enrolment with it", () => {
    expect(TicketRequest.parse({ ticket: "t" })).toEqual({ ticket: "t" });
    refuses(TicketRequest, { ticket: "x".repeat(128) }, { ticket: ["", "x".repeat(129), 1] });
    const body = { ticket: "t", ...enrolment };
    expect(OidcEnrolRequest.parse(body)).toEqual({ ticket: "t", ...enrolmentRead });
    needsAllOf(OidcEnrolRequest, body);
    refuses(OidcEnrolRequest, body, { ticket: [""], ...enrolmentBad });
  });

  it("reads an invitation with a name of 1 to 64 characters, without control characters", () => {
    const body = { id: b(16, 1), sealedSecret: b(73, 2), label: "  Anna Weber " };
    expect(InvitationRequest.parse(body)).toEqual({
      id: b(16, 1),
      sealedSecret: raw(73, 2),
      label: "Anna Weber",
    });
    needsAllOf(InvitationRequest, body);
    refuses(InvitationRequest, body, {
      id: around(16),
      sealedSecret: around(73),
      label: ["", "   ", "x".repeat(65), "Anna\nWeber", "Anna\u0007"],
    });
    expect(InvitationRequest.safeParse({ ...body, label: "x".repeat(64) }).success).toBe(true);
    expect(InvitationRequest.safeParse({ ...body, label: "x" }).success).toBe(true);
  });
});

describe("the account's own ciphertexts", () => {
  const unlock = { passphrase: b(73, 5), recovery: b(73, 6) };
  const keys = {
    xwingPublicKey: b(1216, 1),
    edPublicKey: b(32, 2),
    keyBlock: b(3, 3),
    unlock: { passphrase: b(4, 5), recovery: b(5, 6) },
    recoveryLoginPublicKey: b(32, 4),
    state: b(6, 7),
    stateCounter: 0,
  };

  it("reads the first upload, with a certificate or an invitation MAC or neither", () => {
    const read = {
      xwingPublicKey: raw(1216, 1),
      edPublicKey: raw(32, 2),
      keyBlock: raw(3, 3),
      unlock: { passphrase: raw(4, 5), recovery: raw(5, 6) },
      recoveryLoginPublicKey: raw(32, 4),
      state: raw(6, 7),
      stateCounter: 0,
    };
    expect(KeysUpload.parse(keys)).toEqual(read);
    const mine = certificate(jonas);
    const full = { ...keys, certificate: toWire(mine), inviteMac: b(64, 8) };
    expect(KeysUpload.parse(full)).toEqual({
      ...read,
      certificate: mine,
      inviteMac: raw(64, 8),
    });
    needsAllOf(KeysUpload, full, ["certificate", "inviteMac"]);
    refuses(KeysUpload, full, {
      xwingPublicKey: around(1216),
      edPublicKey: around(32),
      recoveryLoginPublicKey: around(32),
      stateCounter: [1, "0"],
      certificate: [{}, null],
      inviteMac: around(64),
      unlock: [{ passphrase: b(4) }, { recovery: b(4) }],
    });
  });

  it("reads new unlock ways", () => {
    const body = {
      accountSalt: b(16, 1),
      loginPublicKey: b(32, 2),
      recoveryLoginPublicKey: b(32, 3),
      unlock,
      proof: b(65, 4),
    };
    const read = {
      accountSalt: raw(16, 1),
      loginPublicKey: raw(32, 2),
      recoveryLoginPublicKey: raw(32, 3),
      unlock: { passphrase: raw(73, 5), recovery: raw(73, 6) },
      proof: raw(65, 4),
    };
    expect(Renewal.parse(body)).toEqual(read);
    needsAllOf(Renewal, body);
    refuses(Renewal, body, {
      accountSalt: around(16),
      loginPublicKey: around(32),
      recoveryLoginPublicKey: around(32),
      unlock: [
        { passphrase: b(73) },
        { recovery: b(73) },
        ...around(73).flatMap((bad) => [
          { ...unlock, passphrase: bad },
          { ...unlock, recovery: bad },
        ]),
      ],
      proof: around(65),
    });
    // After the Recovery Key the account state comes with them, under its counter (issue #248)
    const next = { ...body, state: b(3, 7), stateCounter: 1 };
    expect(Renewal.parse(next)).toEqual({ ...read, state: raw(3, 7), stateCounter: 1 });
  });

  it("reads the state under a counter from 1 on", () => {
    const body = { state: b(3, 1), stateCounter: 1 };
    expect(StateUpdate.parse(body)).toEqual({ state: raw(3, 1), stateCounter: 1 });
    needsAllOf(StateUpdate, body);
    refuses(StateUpdate, body, { stateCounter: counters });
  });

  it("reads a new passphrase", () => {
    const body = {
      accountSalt: b(16, 1),
      loginPublicKey: b(32, 2),
      unlockPassphrase: b(73, 3),
      state: b(3, 4),
      stateCounter: 1,
      proof: b(65, 5),
    };
    expect(PassphraseChange.parse(body)).toEqual({
      accountSalt: raw(16, 1),
      loginPublicKey: raw(32, 2),
      unlockPassphrase: raw(73, 3),
      state: raw(3, 4),
      stateCounter: 1,
      proof: raw(65, 5),
    });
    needsAllOf(PassphraseChange, body);
    refuses(PassphraseChange, body, {
      accountSalt: around(16),
      loginPublicKey: around(32),
      unlockPassphrase: around(73),
      stateCounter: counters,
      proof: around(65),
    });
  });

  it("reads renewed keys with every vault key wrapped anew", () => {
    const vaultKey = { vaultId: b(16, 1), epoch: 0, wrapped: b(1194, 2) };
    const body = {
      accountSalt: b(16, 1),
      loginPublicKey: b(32, 2),
      recoveryLoginPublicKey: b(32, 3),
      xwingPublicKey: b(1216, 4),
      edPublicKey: b(32, 5),
      keyBlock: b(3, 6),
      state: b(3, 7),
      stateCounter: 1,
      unlock,
      vaultKeys: [vaultKey],
      proof: b(65, 8),
    };
    expect(RekeyBody.parse(body)).toEqual({
      accountSalt: raw(16, 1),
      loginPublicKey: raw(32, 2),
      recoveryLoginPublicKey: raw(32, 3),
      xwingPublicKey: raw(1216, 4),
      edPublicKey: raw(32, 5),
      keyBlock: raw(3, 6),
      state: raw(3, 7),
      stateCounter: 1,
      unlock: { passphrase: raw(73, 5), recovery: raw(73, 6) },
      vaultKeys: [{ vaultId: raw(16, 1), epoch: 0, wrapped: raw(1194, 2) }],
      proof: raw(65, 8),
    });
    needsAllOf(RekeyBody, body);
    refuses(RekeyBody, body, {
      accountSalt: around(16),
      loginPublicKey: around(32),
      recoveryLoginPublicKey: around(32),
      xwingPublicKey: around(1216),
      edPublicKey: around(32),
      stateCounter: counters,
      vaultKeys: [
        ...around(16).map((vaultId) => [{ ...vaultKey, vaultId }]),
        ...[-1, 0.5].map((epoch) => [{ ...vaultKey, epoch }]),
        ...around(1194).map((wrapped) => [{ ...vaultKey, wrapped }]),
      ],
      proof: around(65),
    });
  });

  it("reads a key block written anew", () => {
    const body = { keyBlock: b(149, 1), proof: b(65, 2) };
    expect(KeyBlockUpdate.parse(body)).toEqual({ keyBlock: raw(149, 1), proof: raw(65, 2) });
    needsAllOf(KeyBlockUpdate, body);
    refuses(KeyBlockUpdate, body, { keyBlock: around(149), proof: around(65) });
  });

  it("reads a passkey's sealed key under a credential ID of 1 to 1364 characters", () => {
    const body = { credentialId: "aZ0_-", sealed: b(73, 1) };
    expect(UnlockPasskeyUpload.parse(body)).toEqual({ credentialId: "aZ0_-", sealed: raw(73, 1) });
    needsAllOf(UnlockPasskeyUpload, body);
    refuses(UnlockPasskeyUpload, body, { credentialId: ["", "a/b"], sealed: around(73) });
    expect(CredentialIdText.safeParse("a".repeat(1364)).success).toBe(true);
    for (const id of ["a".repeat(1365), "ab ", " ab", "a.b"])
      expect(CredentialIdText.safeParse(id).success).toBe(false);
  });
});

describe("a pairing", () => {
  it("is polled with a token of 1 to 128 characters", () => {
    expect(PollRequest.parse({ pollToken: "t" })).toEqual({ pollToken: "t" });
    refuses(
      PollRequest,
      { pollToken: "x".repeat(128) },
      { pollToken: ["", "x".repeat(129), undefined] },
    );
  });

  it("is answered with a package, and the member's ID in a recovery", () => {
    expect(PairingAnswer.parse({ package: b(3, 1) })).toEqual({ package: raw(3, 1) });
    const body = { package: b(3, 1), accountId: "a" };
    expect(PairingAnswer.parse(body)).toEqual({ package: raw(3, 1), accountId: "a" });
    needsAllOf(PairingAnswer, body, ["accountId"]);
    refuses(PairingAnswer, body, { accountId: ["", "x".repeat(65)] });
    expect(PairingAnswer.safeParse({ ...body, accountId: "x".repeat(64) }).success).toBe(true);
  });
});
