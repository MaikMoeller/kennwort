/**
 * What a client sends about its account: setting up, enrolling, signing in, its keys and their changes, and a
 * pairing (P-02 to P-08, P-12). The server parses each body with these; the client's calls are
 * typed by them, so a body that lacks a field or has a wrong one does not compile.
 */
import { z } from "zod";
import { ServerAddressWire } from "../auth/answer.ts";
import { PolicyWire } from "../membership/policy.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { WRAPPED_VAULT_KEY_LENGTH } from "../sync/log-append-wire.ts";
import { CertificateWire } from "../sync/wire.ts";

/** A sealed AK or invitation secret: version, nonce, 32 bytes and the tag (F-01) */
export const SEALED_SECRET_LENGTH = 1 + 24 + 32 + 16;
/** A sealed key block: version, nonce, three 32-byte keys each with its length, and the tag (F-01) */
export const SEALED_KEY_BLOCK_LENGTH = 1 + 24 + 3 * (4 + 32) + 16;

/** Bytes the server keeps as the text they came in, once it has checked them */
const checkedText = (length: number) => bytes(length).transform((value) => encodeBytes(value));

/**
 * The address the device signed for and its signature (answer.ts). Optional only so that the server
 * can tell a client from before to update; it takes no account and no keys without them
 */
const signedFor = { server: ServerAddressWire.optional(), signature: bytes(65).optional() };

/** The device picks its account ID (16 random bytes), so it can derive its sign-in key for it first */
const enrolment = {
  accountId: checkedText(16),
  loginPublicKey: bytes(32),
  accountSalt: bytes(16),
};

/** POST /auth/setup */
export const SetupRequest = z.object({
  code: z.string().max(256),
  companyId: checkedText(16),
  ...enrolment,
  rootPublicKey: bytes(32),
  /** The first policy, in which the root signed the company's name (#178); absent from older apps */
  policy: PolicyWire.optional(),
  ...signedFor,
});

/** POST /auth/invitations/:id/accept */
export const AcceptRequest = z.object({
  token: z.string().min(1).max(128),
  ...enrolment,
  ...signedFor,
});

/** POST /auth/oidc/ticket: the one-time ticket the callback handed to the app (K-604) */
export const TicketRequest = z.object({ ticket: z.string().min(1).max(128) });
/** POST /auth/oidc/enrol */
export const OidcEnrolRequest = TicketRequest.extend(enrolment);

/**
 * POST /api/invitations. The creating client picks the ID, so it can seal the invitation secret to
 * it before asking (P-08)
 */
export const InvitationRequest = z.object({
  id: checkedText(16),
  sealedSecret: bytes(SEALED_SECRET_LENGTH),
  /** Who it is for, shown in the member list; plain text the server sees, like any account data */
  label: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((text) => !/\p{Cc}/u.test(text)),
});

/** PUT /api/account/keys: the account's own ciphertexts, once after it is made */
export const KeysUpload = z.object({
  xwingPublicKey: bytes(1216),
  edPublicKey: bytes(32),
  keyBlock: bytes(),
  unlock: z.object({ passphrase: bytes(), recovery: bytes() }),
  recoveryLoginPublicKey: bytes(32),
  state: bytes(),
  stateCounter: z.literal(0),
  certificate: CertificateWire.optional(),
  /** An invited member's MAC over its bundle (P-08), for the inviting admin's client to check */
  inviteMac: bytes(64).optional(),
  ...signedFor,
});

const sealedUnlock = z.object({
  passphrase: bytes(SEALED_SECRET_LENGTH),
  recovery: bytes(SEALED_SECRET_LENGTH),
});

const UnlockUpdate = z.object({
  accountSalt: bytes(16),
  loginPublicKey: bytes(32),
  recoveryLoginPublicKey: bytes(32),
  unlock: sealedUnlock,
  proof: bytes(65),
});

/** PUT /api/account/state: the sealed account state under the next counter (P-03) */
export const StateUpdate = z.object({ state: bytes(), stateCounter: z.number().int().positive() });

/**
 * PUT /api/account/unlock: new unlock ways, with the account state after the Recovery Key (P-12),
 * without it after company recovery (P-13)
 */
export const Renewal = z.union([UnlockUpdate.extend(StateUpdate.shape), UnlockUpdate]);
export type Renewal = z.infer<typeof Renewal>;

/** PUT /api/account/passphrase (issue #185) */
export const PassphraseChange = z.object({
  accountSalt: bytes(16),
  loginPublicKey: bytes(32),
  unlockPassphrase: bytes(SEALED_SECRET_LENGTH),
  state: bytes(),
  stateCounter: z.number().int().positive(),
  proof: bytes(65),
});

/** PUT /api/account/rekey: new account keys and every vault key wrapped anew to them (P-12) */
export const RekeyBody = z.object({
  accountSalt: bytes(16),
  loginPublicKey: bytes(32),
  recoveryLoginPublicKey: bytes(32),
  xwingPublicKey: bytes(1216),
  edPublicKey: bytes(32),
  keyBlock: bytes(),
  state: bytes(),
  stateCounter: z.number().int().positive(),
  unlock: sealedUnlock,
  vaultKeys: z.array(
    z.object({
      vaultId: bytes(16),
      epoch: z.number().int().nonnegative(),
      wrapped: bytes(WRAPPED_VAULT_KEY_LENGTH),
    }),
  ),
  proof: bytes(65),
  ...signedFor,
});

/** PUT /api/account/key-block: the block written anew after a root change (key-block-proof.ts) */
export const KeyBlockUpdate = z.object({
  keyBlock: bytes(SEALED_KEY_BLOCK_LENGTH),
  proof: bytes(65),
});

/** A WebAuthn credential ID: at most 1023 bytes (WebAuthn Level 3, 5.1) */
export const CredentialIdText = z.string().regex(/^[A-Za-z0-9_-]{1,1364}$/);
/** PUT /api/account/unlock-passkeys: AK sealed under the key the passkey's PRF output gives */
export const UnlockPasskeyUpload = z.object({
  credentialId: CredentialIdText,
  sealed: bytes(SEALED_SECRET_LENGTH),
});

/** POST /auth/pairings/:id/poll and …/cancel: the poll token is the new device's proof (P-04) */
export const PollRequest = z.object({ pollToken: z.string().min(1).max(128) });
/** PUT /api/pairings/:id */
export const PairingAnswer = z.object({
  package: bytes(),
  /** The member an owner recovers (P-13); absent for a device of the answering account */
  accountId: z.string().min(1).max(64).optional(),
});

/** Which key signs in: the passphrase's, or the Recovery Key's (P-12) */
export const SignInWay = z.enum(["passphrase", "recovery"]);
export type SignInWay = z.infer<typeof SignInWay>;

/** POST /auth/login-key/challenge */
export const ChallengeRequest = z.object({
  accountId: z.string().min(1).max(64),
  way: SignInWay.default("passphrase"),
});

/** POST /auth/login-key/verify and DELETE /api/account: the signature that answers a challenge */
export const ChallengeAnswer = z.object({
  challengeId: z.string().min(1).max(64),
  signature: bytes(65),
  /** The address the device signed for; a client from before sends none, and is refused */
  server: ServerAddressWire.optional(),
});
