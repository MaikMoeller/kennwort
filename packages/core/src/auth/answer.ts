/**
 * The answer to a server's challenge (docs/sicherheitsdesign.md, F-03, P-02, P-12, P-28): the
 * sign-in key signs the address of the server the device is connected to, the account and the
 * challenge, each way under a purpose of its own. A server that passes another one's challenge on
 * gets an answer for its own address, which the other refuses. Both sides are here, so client,
 * server and demo cannot drift apart.
 */
import { sign, verify } from "@kennwort/crypto";
import { z } from "zod";

export type AnswerWay = "passphrase" | "recovery" | "delete" | "enrol" | "keys";

/**
 * What a server that checks the address says with its challenge. A client signs for no other: the
 * purposes before it ("login", "login-recovery", "delete-account") named no server
 */
export const ANSWER_VERSION = 2;

/** The purpose per way (F-03), so an answer for one never counts for another */
export const ANSWER_PURPOSE: Record<AnswerWay, string> = {
  passphrase: "server-login",
  recovery: "server-login-recovery",
  delete: "server-delete-account",
  enrol: "server-enrol",
  keys: "server-account-keys",
};

/**
 * The one spelling of a server's address: its origin as the URL standard serializes it (lower case,
 * IDN as punycode, no default port, no path); undefined for anything but http and https
 */
export const serverAddress = (address: string): string | undefined => {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  return url?.protocol === "https:" || url?.protocol === "http:" ? url.origin : undefined;
};

/** An address on the wire: only in that one spelling; a host name has at most 253 characters */
export const ServerAddressWire = z
  .string()
  .max(300)
  .refine((address) => serverAddress(address) === address);

/** Signs for `server`, the address the device itself connected to, never one the server named */
export const answerChallenge = (
  way: AnswerWay,
  secretKey: Uint8Array,
  server: string,
  accountId: string,
  challenge: Uint8Array,
) => sign(secretKey, ANSWER_PURPOSE[way], server, accountId, challenge);

/**
 * The proof with a new account (setup, invitation): the server gives a session at once, so it has to
 * know that the device meant it. There is no challenge; the new sign-in key stands in its place, and
 * an account ID enrols only once
 */
export const signEnrolment = (
  keys: { secretKey: Uint8Array; publicKey: Uint8Array },
  server: string,
  accountId: string,
) => answerChallenge("enrol", keys.secretKey, server, accountId, keys.publicKey);

/**
 * The proof with an account's own keys (first upload, renewal): the sign-in key alone does not do,
 * since a foreign server can enrol the account with one of its own and then pass these keys on. So
 * the new Ed25519 key signs for the server and names the sign-in key the account is to have
 */
export const signAccountKeys = (
  edSecretKey: Uint8Array,
  server: string,
  accountId: string,
  loginPublicKey: Uint8Array,
) => answerChallenge("keys", edSecretKey, server, accountId, loginPublicKey);

export type Answered = {
  way: AnswerWay;
  signature: Uint8Array;
  /** The address the client says it signed for */
  signedFor: string;
  accountId: string;
  challenge: Uint8Array;
};

/**
 * Whether the answer counts at `own`, the address the server is configured with. "other-address": the
 * right key signed, but for the address the client named, so this was no wrong passphrase
 */
export const checkAnswer = (
  publicKey: Uint8Array,
  own: string,
  { way, signature, signedFor, accountId, challenge }: Answered,
): "ok" | "other-address" | "denied" => {
  const signs = (server: string) =>
    verify(publicKey, signature, ANSWER_PURPOSE[way], server, accountId, challenge);
  if (signs(own)) return "ok";
  return signs(signedFor) ? "other-address" : "denied";
};
