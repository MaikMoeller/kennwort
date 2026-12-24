/** The sign-in on the wire (docs/sicherheitsdesign.md, P-02): challenge, signature, token */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";

/** Which key signs in: the passphrase's, or the Recovery Key's (P-12) */
export const SignInWay = z.enum(["passphrase", "recovery"]);
export type SignInWay = z.infer<typeof SignInWay>;

/** POST /auth/login-key/challenge */
export const ChallengeRequest = z.object({
  accountId: z.string().min(1).max(64),
  way: SignInWay.default("passphrase"),
});

/** The challenge, for a sign-in and for confirming a deletion (P-28) */
export const ChallengeWire = z.object({
  challengeId: z.string(),
  challenge: bytes(32),
  accountSalt: bytes(16),
});

/** POST /auth/login-key/verify and DELETE /api/account: the signature that answers a challenge */
export const ChallengeAnswer = z.object({
  challengeId: z.string().min(1).max(64),
  signature: bytes(65),
});

/** The session of a sign-in */
export const TokenWire = z.object({ token: z.string().min(1) });
