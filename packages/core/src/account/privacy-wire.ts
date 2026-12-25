/**
 * GET /api/account/export: what the server keeps about an account, for the person to download
 * (K-607, Art. 15 and 20 GDPR). No client reads more than that it is an object, so a field that is
 * missing here would go unseen; the server's answer is typed by this (privacy-export.ts).
 */
import { z } from "zod";
import { NotificationKind, NotificationPrefs } from "../notifications/wire.ts";
import { bytes } from "../sync/bytes.ts";
import { CertificateWire, LogEntryWire } from "../sync/wire.ts";

/** A time in ms, or in seconds where a signature covers it, as the server keeps it */
const time = z.number();
const id = z.string();
const sealed = bytes().nullable();

const keys = z.object({
  xwingPublicKey: sealed,
  edPublicKey: sealed,
  certificate: CertificateWire.nullable(),
  supersededCertificates: z.array(z.object({ certificate: CertificateWire, at: time })),
  sealed: z.object({
    keyBlock: sealed,
    unlockPassphrase: sealed,
    unlockRecovery: sealed,
    state: sealed,
    stateCounter: z.number(),
  }),
  updatedAt: time,
});

const device = z.object({
  deviceIdSha256: z.string(),
  name: z.string().nullable(),
  createdAt: time,
  lastSeenAt: time,
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  expiresAt: time,
});

const passkey = z.object({
  name: z.string().nullable(),
  credentialId: z.string(),
  deviceType: z.string(),
  backedUp: z.boolean(),
  aaguid: z.string().nullable(),
  createdAt: time.nullable(),
});

const notification = z.object({
  id,
  kind: NotificationKind,
  subject: id.nullable(),
  actor: id.nullable(),
  createdAt: time,
  readAt: time.nullable(),
});

export const PrivacyExportWire = z.object({
  format: z.literal("kennwort-privacy-export"),
  version: z.number(),
  exportedAt: time,
  account: z.object({ id, companyId: id, role: CertificateWire.shape.role, createdAt: time }),
  keys: keys.nullable(),
  devices: z.array(device),
  knownDevices: z.array(z.object({ deviceIdSha256: z.string(), firstSeenAt: time })),
  passkeys: z.array(passkey),
  identityProvider: z
    .object({
      issuer: z.string(),
      subject: z.string(),
      name: z.string().nullable(),
      linkedAt: time,
    })
    .nullable(),
  recoveryDeposit: z.object({ storedAt: time }).nullable(),
  failedSignIns: z.array(time),
  notifications: z.object({
    items: z.array(notification),
    prefs: NotificationPrefs.nullable(),
    pushSubscriptions: z.array(z.object({ endpoint: z.string(), createdAt: time })),
  }),
  vaults: z.array(
    z.object({
      id,
      createdAt: time,
      createdByMe: z.boolean(),
      role: LogEntryWire.shape.role,
      validUntil: time,
    }),
  ),
  vaultRequests: z.array(z.object({ vaultId: id, requestedAt: time })),
  shares: z.array(
    z.object({
      vaultId: id,
      entryId: id,
      recipient: id,
      sharer: id,
      validUntil: time,
      time,
    }),
  ),
  emergency: z.array(
    z.object({
      grantor: id,
      grantee: id,
      time,
      requestedAt: time.nullable(),
      releasedAt: time.nullable(),
    }),
  ),
  oneTimeLinks: z.array(
    z.object({
      id,
      createdAt: time,
      expiresAt: time,
      maxFetches: z.number(),
      remaining: z.number(),
    }),
  ),
  invitations: z.array(
    z.object({
      id,
      label: z.string().nullable(),
      createdBy: id.nullable(),
      accountId: id.nullable(),
      expiresAt: time,
      acceptedAt: time.nullable(),
    }),
  ),
  attachments: z.array(
    z.object({
      id,
      vaultId: id,
      entryId: id,
      length: z.number(),
      createdAt: time,
      claimedAt: time.nullable(),
      releasedAt: time.nullable(),
    }),
  ),
  audit: z.array(
    z.object({ seq: z.number(), time, actor: id, action: z.string(), subject: z.string() }),
  ),
  entries: z.object({ export: z.literal("/export") }),
});
