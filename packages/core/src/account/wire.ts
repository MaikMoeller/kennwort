/** The account's answers from the server (K-303), parsed before the client unlocks anything */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";
import { CertificateWire } from "../sync/wire.ts";

export const StoredWire = z.object({
  accountId: bytes(16),
  accountSalt: bytes(16),
  keyBlock: bytes(),
  state: bytes(),
  stateCounter: z.number().int().nonnegative(),
  unlock: z.object({
    passphrase: bytes(),
    recovery: bytes(),
    passkeys: z.array(z.object({ credentialId: bytes(), sealed: bytes() })).optional(),
  }),
});

/** GET /api/account/keys in full: the public keys and the certificate too, for other clients */
export const AccountKeysWire = StoredWire.extend({
  xwingPublicKey: bytes(1216),
  edPublicKey: bytes(32),
  certificate: CertificateWire.nullable(),
});

export const SessionWire = z.object({ accountId: z.string(), token: z.string().min(1) });
/** The answer to a setup names the new company as well */
export const SetupWire = SessionWire.extend({ companyId: z.string() });

/** Adding a device (P-04): what the server answers the new device and the unlocked one */
export const AnnouncedWire = z.object({ id: z.string().min(1), pollToken: z.string().min(1) });
/**
 * Before the unlocked device confirmed, the new device hears only that an answer is there and the
 * comparison code the server computed over it; the package itself comes with the confirmation
 * (issue 175): a pairing someone announced to fish for a package gets none on a mere answer.
 */
export const PollWire = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({ state: z.literal("answered"), code: z.string().regex(/^\d{6}$/) }),
  z.object({
    state: z.literal("confirmed"),
    package: bytes(),
    token: z.string().min(1),
    /** Whose session it is; the device takes the account from the package it opens */
    accountId: z.string().optional(),
  }),
]);
export type PollAnswer = z.infer<typeof PollWire>;
/** An X-Wing public key (F-02): announced by the new device, loaded by the unlocked one */
export const PairingKeyWire = z.object({ publicKey: bytes(1216) });

/** The device list (K-303): sessions of the account, the one asking marked */
export const DevicesWire = z.object({
  devices: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().nullable(),
      signedInAt: z.number(),
      lastSeenAt: z.number(),
      current: z.boolean(),
    }),
  ),
});
export type DeviceEntry = z.infer<typeof DevicesWire>["devices"][number];

/** An invitation made (K-304): the one-time token for the link; the server keeps only its hash */
export const InvitedWire = z.object({ token: z.string().min(1), expiresAt: z.number() });
/** The answer to it in full: the ID too, which the creating client picked itself */
export const InvitationCreatedWire = InvitedWire.extend({ id: z.string() });

/**
 * The company's open invitations (P-08), for its owners and admins: who each is for and until
 * when. Neither the token nor the secret: the link exists only where it was made.
 */
export const OpenInvitationsWire = z.object({
  invitations: z.array(
    z.object({
      id: bytes(16),
      label: z.string(),
      createdAt: z.number(),
      expiresAt: z.number(),
    }),
  ),
});
export type OpenInvitation = z.infer<typeof OpenInvitationsWire>["invitations"][number];

/** Another device wrote the account state first: its counter, to merge and try again */
export const StaleWire = z.object({ error: z.literal("stale"), stateCounter: z.number().int() });

/** The root key wrapped to this account (K-304 part 3), for its client to open and check */
export const RootGrantWire = z.object({ rootGrant: bytes() });
