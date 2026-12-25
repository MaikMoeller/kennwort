import { describe, expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import { certificate, jonas } from "../sync/test/fixtures.ts";
import { around, needsAllOf, refuses } from "../sync/test/wire-cases.ts";
import { toWire } from "../sync/wire.ts";
import { AccountKeysWire, InvitationCreatedWire, SetupWire } from "./answers.ts";
import {
  AnnouncedWire,
  DevicesWire,
  InvitedWire,
  OpenInvitationsWire,
  PairingKeyWire,
  PollWire,
  RootGrantWire,
  SessionWire,
  StaleWire,
  StoredWire,
} from "./wire.ts";

const b = (length: number, fill = 1) => encodeBytes(new Uint8Array(length).fill(fill));
const stored = {
  accountId: b(16),
  accountSalt: b(16, 2),
  keyBlock: b(40, 3),
  state: b(40, 4),
  stateCounter: 0,
  unlock: { passphrase: b(72, 5), recovery: b(72, 6) },
};

describe("StoredWire", () => {
  it("keeps each passkey's credential and sealed box", () => {
    const passkeys = [{ credentialId: b(16, 7), sealed: b(72, 8) }];
    const parsed = StoredWire.parse({ ...stored, unlock: { ...stored.unlock, passkeys } });
    expect(parsed.unlock.passkeys).toEqual([
      { credentialId: new Uint8Array(16).fill(7), sealed: new Uint8Array(72).fill(8) },
    ]);
  });

  it("reads what GET /api/account/keys answers, as bytes", () => {
    const parsed = StoredWire.parse(stored);
    expect(parsed.accountId).toEqual(new Uint8Array(16).fill(1));
    expect(parsed.unlock.recovery).toEqual(new Uint8Array(72).fill(6));
    expect(parsed.stateCounter).toBe(0);
  });

  it("refuses an answer that lacks any part or has the wrong lengths", () => {
    for (const key of Object.keys(stored)) {
      const { [key as keyof typeof stored]: _, ...rest } = stored;
      expect(StoredWire.safeParse(rest).success).toBe(false);
    }
    for (const key of ["passphrase", "recovery"] as const) {
      const { [key]: _, ...unlock } = stored.unlock;
      expect(StoredWire.safeParse({ ...stored, unlock }).success).toBe(false);
    }
    expect(StoredWire.safeParse({ ...stored, accountId: b(15) }).success).toBe(false);
    expect(StoredWire.safeParse({ ...stored, stateCounter: -1 }).success).toBe(false);
  });
});

describe("SessionWire", () => {
  it("reads account ID and token, and refuses an empty or missing token", () => {
    expect(SessionWire.parse({ accountId: "a", token: "tok" })).toEqual({
      accountId: "a",
      token: "tok",
    });
    expect(SessionWire.safeParse({ accountId: "a", token: "" }).success).toBe(false);
    expect(SessionWire.safeParse({ token: "tok" }).success).toBe(false);
    expect(SessionWire.safeParse({ accountId: "a" }).success).toBe(false);
  });
});

describe("the pairing answers", () => {
  it("read what the server sends and refuse what it must not", () => {
    expect(AnnouncedWire.parse({ id: "i", pollToken: "t" })).toEqual({ id: "i", pollToken: "t" });
    for (const bad of [
      { id: "", pollToken: "t" },
      { id: "i", pollToken: "" },
      { id: "i" },
      { pollToken: "t" },
    ])
      expect(AnnouncedWire.safeParse(bad).success).toBe(false);
    expect(PollWire.parse({ state: "waiting" })).toEqual({ state: "waiting" });
    // Before the confirmation: the comparison code, and no package (issue 175)
    expect(PollWire.parse({ state: "answered", code: "012345" })).toEqual({
      state: "answered",
      code: "012345",
    });
    expect(PollWire.parse({ state: "answered", code: "012345", package: b(3) })).not.toHaveProperty(
      "package",
    );
    expect(PollWire.parse({ state: "confirmed", package: b(3), token: "t" })).toMatchObject({
      token: "t",
    });
    for (const bad of [
      { state: "confirmed", package: b(3), token: "" },
      { state: "confirmed", package: b(3) },
      { state: "package", package: b(3) },
      { state: "answered" },
      { state: "answered", code: "12345" },
      { state: "answered", code: "1234567" },
      { state: "answered", code: "12345a" },
      { state: "other" },
    ])
      expect(PollWire.safeParse(bad).success).toBe(false);
    expect(PairingKeyWire.parse({ publicKey: b(1216) }).publicKey).toHaveLength(1216);
    expect(PairingKeyWire.safeParse({ publicKey: b(1215) }).success).toBe(false);
  });
});

describe("the device list", () => {
  it("reads devices with or without a name and refuses what is not one", () => {
    const device = {
      id: "s1",
      name: "Firefox · Linux",
      signedInAt: 1,
      lastSeenAt: 2,
      current: true,
    };
    expect(
      DevicesWire.parse({ devices: [device, { ...device, name: null }] }).devices,
    ).toHaveLength(2);
    for (const bad of [
      { ...device, id: "" },
      { ...device, name: 3 },
      { ...device, signedInAt: "1" },
      { ...device, lastSeenAt: undefined },
      { ...device, current: "ja" },
    ])
      expect(DevicesWire.safeParse({ devices: [bad] }).success).toBe(false);
    expect(DevicesWire.safeParse({}).success).toBe(false);
  });
});

describe("invitations and the account state", () => {
  it("reads an invitation's token and refuses one without", () => {
    expect(InvitedWire.parse({ token: "t", expiresAt: 5 })).toEqual({ token: "t", expiresAt: 5 });
    expect(InvitedWire.safeParse({ token: "", expiresAt: 5 }).success).toBe(false);
    expect(InvitedWire.safeParse({ token: "t" }).success).toBe(false);
  });

  it("reads a stale answer with the server's counter, and nothing else as stale", () => {
    expect(StaleWire.parse({ error: "stale", stateCounter: 3 }).stateCounter).toBe(3);
    expect(StaleWire.safeParse({ error: "not-found", stateCounter: 3 }).success).toBe(false);
    expect(StaleWire.safeParse({ error: "stale", stateCounter: 1.5 }).success).toBe(false);
    expect(StaleWire.safeParse({ error: "stale" }).success).toBe(false);
  });
});

describe("the open invitations", () => {
  const id = new Uint8Array(16).fill(7);
  const listed = { id: encodeBytes(id), label: "Max", createdAt: 10, expiresAt: 20 };

  it("reads who each is for and until when, the ID as 16 bytes", () => {
    expect(OpenInvitationsWire.parse({ invitations: [listed] })).toEqual({
      invitations: [{ id, label: "Max", createdAt: 10, expiresAt: 20 }],
    });
    expect(OpenInvitationsWire.parse({ invitations: [] })).toEqual({ invitations: [] });
  });

  it("refuses a list with an ID that is none, or without a name or a time", () => {
    const bad = [
      { ...listed, id: "../members" },
      { ...listed, id: encodeBytes(new Uint8Array(15)) },
      { ...listed, label: 5 },
      { ...listed, createdAt: "10" },
      { ...listed, expiresAt: undefined },
    ];
    for (const invitation of bad)
      expect(OpenInvitationsWire.safeParse({ invitations: [invitation] }).success).toBe(false);
    expect(OpenInvitationsWire.safeParse({}).success).toBe(false);
  });
});

describe("the root grant", () => {
  it("reads the wrapped key and nothing else", () => {
    expect(RootGrantWire.parse({ rootGrant: "AQID" }).rootGrant).toEqual(Uint8Array.of(1, 2, 3));
    expect(RootGrantWire.safeParse({ rootGrant: 3 }).success).toBe(false);
    expect(RootGrantWire.safeParse({}).success).toBe(false);
  });
});

// Issue #169: some answers carry more than the client reads; the server is held to all of it
describe("the answers in full", () => {
  it("give the account's public keys and its certificate, if it has one", () => {
    const mine = certificate(jonas);
    const full = {
      ...stored,
      xwingPublicKey: b(1216, 7),
      edPublicKey: b(32, 8),
      certificate: toWire(mine),
    };
    const read = AccountKeysWire.parse(full);
    expect(read).toEqual({
      ...StoredWire.parse(stored),
      xwingPublicKey: new Uint8Array(1216).fill(7),
      edPublicKey: new Uint8Array(32).fill(8),
      certificate: mine,
    });
    expect(AccountKeysWire.parse({ ...full, certificate: null }).certificate).toBeNull();
    needsAllOf(AccountKeysWire, full);
    refuses(AccountKeysWire, full, {
      xwingPublicKey: around(1216),
      edPublicKey: around(32),
      certificate: [{}],
    });
  });

  it("name the company of a setup, the invitation made and whose session a pairing gave", () => {
    const setup = { accountId: "a", token: "t", companyId: "c" };
    expect(SetupWire.parse(setup)).toEqual(setup);
    needsAllOf(SetupWire, setup);
    const invitation = { token: "t", expiresAt: 5, id: "i" };
    expect(InvitationCreatedWire.parse(invitation)).toEqual(invitation);
    needsAllOf(InvitationCreatedWire, invitation);
    const confirmed = { state: "confirmed", package: b(3), token: "t", accountId: "a" };
    expect(PollWire.parse(confirmed)).toEqual({
      ...confirmed,
      package: new Uint8Array(3).fill(1),
    });
    needsAllOf(PollWire, confirmed, ["accountId"]);
  });
});
