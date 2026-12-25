import { describe, expect, it } from "vitest";
import { certificate, jonas } from "../sync/test/fixtures.ts";
import { b, raw } from "../sync/test/wire-cases.ts";
import { toWire } from "../sync/wire.ts";
import { PrivacyExportWire } from "./privacy-wire.ts";

const mine = certificate(jonas);
// Everything the server can keep about Jonas (K-607, docs/datenschutz.md)
const data = {
  format: "kennwort-privacy-export",
  version: 2,
  exportedAt: 1,
  account: { id: "a", companyId: "c", role: "owner", createdAt: 2 },
  keys: {
    xwingPublicKey: b(3, 1),
    edPublicKey: b(3, 2),
    certificate: toWire(mine),
    supersededCertificates: [{ certificate: toWire(mine), at: 3 }],
    sealed: {
      keyBlock: b(3, 3),
      unlockPassphrase: b(3, 4),
      unlockRecovery: b(3, 5),
      state: b(3, 6),
      stateCounter: 4,
    },
    updatedAt: 5,
  },
  devices: [
    {
      deviceIdSha256: "d",
      name: "Laptop",
      createdAt: 6,
      lastSeenAt: 7,
      ipAddress: "192.0.2.1",
      userAgent: "Firefox",
      expiresAt: 8,
    },
  ],
  knownDevices: [{ deviceIdSha256: "d", firstSeenAt: 9 }],
  passkeys: [
    {
      name: "Kennwort",
      credentialId: "p",
      deviceType: "multiDevice",
      backedUp: true,
      aaguid: "g",
      createdAt: 10,
    },
  ],
  identityProvider: { issuer: "https://sso.test", subject: "s", name: "Jonas", linkedAt: 11 },
  recoveryDeposit: { storedAt: 12 },
  failedSignIns: [13],
  notifications: {
    items: [{ id: "n", kind: "new-device", subject: "s", actor: "a", createdAt: 14, readAt: 15 }],
    prefs: { push: ["new-device"] },
    pushSubscriptions: [{ endpoint: "https://push.test", createdAt: 16 }],
  },
  vaults: [{ id: "v", createdAt: 17, createdByMe: true, role: "manage", validUntil: 0 }],
  vaultRequests: [{ vaultId: "v", requestedAt: 18 }],
  shares: [{ vaultId: "v", entryId: "e", recipient: "r", sharer: "a", validUntil: 0, time: 19 }],
  emergency: [{ grantor: "a", grantee: "r", time: 20, requestedAt: 21, releasedAt: 22 }],
  oneTimeLinks: [{ id: "l", createdAt: 23, expiresAt: 24, maxFetches: 1, remaining: 0 }],
  invitations: [
    { id: "i", label: "Max", createdBy: "a", accountId: "m", expiresAt: 25, acceptedAt: 26 },
  ],
  attachments: [
    {
      id: "f",
      vaultId: "v",
      entryId: "e",
      length: 28,
      createdAt: 29,
      claimedAt: 30,
      releasedAt: 31,
    },
  ],
  audit: [{ seq: 0, time: 27, actor: "a", action: "sign-in-locked", subject: "passphrase" }],
  entries: { export: "/export" },
};

type Path = (string | number)[];
/** The path of every field in it, the certificates as a whole (their schema has its own tests) */
const pathsIn = (value: unknown, at: Path = []): Path[] =>
  typeof value !== "object" || value === null || at.at(-1) === "certificate"
    ? []
    : Object.entries(value).flatMap(([key, field]) => {
        const path = [...at, Array.isArray(value) ? Number(key) : key];
        return [...(Array.isArray(value) ? [] : [path]), ...pathsIn(field, path)];
      });
/** A copy in which `change` rewrote the object that holds the field at `path` */
const changed = (path: Path, change: (holder: Record<string, unknown>, key: string) => void) => {
  const copy = structuredClone(data) as unknown;
  const holder = path
    .slice(0, -1)
    .reduce((at, key) => (at as Record<string | number, unknown>)[key], copy);
  change(holder as Record<string, unknown>, String(path.at(-1)));
  return copy;
};
const nullable = [
  "keys",
  "keys.xwingPublicKey",
  "keys.edPublicKey",
  "keys.certificate",
  "keys.sealed.keyBlock",
  "keys.sealed.unlockPassphrase",
  "keys.sealed.unlockRecovery",
  "keys.sealed.state",
  "devices.0.name",
  "devices.0.ipAddress",
  "devices.0.userAgent",
  "passkeys.0.name",
  "passkeys.0.aaguid",
  "passkeys.0.createdAt",
  "identityProvider",
  "identityProvider.name",
  "recoveryDeposit",
  "notifications.items.0.subject",
  "notifications.items.0.actor",
  "notifications.items.0.readAt",
  "notifications.prefs",
  "emergency.0.requestedAt",
  "emergency.0.releasedAt",
  "invitations.0.label",
  "invitations.0.createdBy",
  "invitations.0.accountId",
  "invitations.0.acceptedAt",
  "attachments.0.claimedAt",
  "attachments.0.releasedAt",
];

describe("PrivacyExportWire", () => {
  it("reads all the server keeps, down to every field", () => {
    expect(PrivacyExportWire.parse(data)).toEqual({
      ...data,
      keys: {
        xwingPublicKey: raw(3, 1),
        edPublicKey: raw(3, 2),
        certificate: mine,
        supersededCertificates: [{ certificate: mine, at: 3 }],
        sealed: {
          keyBlock: raw(3, 3),
          unlockPassphrase: raw(3, 4),
          unlockRecovery: raw(3, 5),
          state: raw(3, 6),
          stateCounter: 4,
        },
        updatedAt: 5,
      },
    });
  });

  it.each(pathsIn(data).map((path) => [path.join("."), path] as const))(
    "needs %s, and null only where there may be none",
    (name, path) => {
      const without = changed(path, (holder, key) => delete holder[key]);
      expect(PrivacyExportWire.safeParse(without).success).toBe(false);
      const none = changed(path, (holder, key) => {
        holder[key] = null;
      });
      expect(PrivacyExportWire.safeParse(none).success).toBe(nullable.includes(name));
    },
  );

  it("is this format and points to the app's own export for the entries", () => {
    expect(PrivacyExportWire.safeParse({ ...data, format: "other" }).success).toBe(false);
    expect(PrivacyExportWire.safeParse({ ...data, entries: { export: "/" } }).success).toBe(false);
  });
});
