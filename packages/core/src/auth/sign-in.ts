/**
 * The client's side of the notweg sign-in (docs/sicherheitsdesign.md, P-02): from passphrase and
 * Secret Key the device derives the Ed25519 sign-in key (F-05) and answers the server's challenge.
 * What goes over the wire is the account ID, the public key at enrolment and one signature per
 * sign-in; the passphrase, Secret Key and every key derived from them stay on the device. Who forgot
 * the passphrase signs in with the key the Recovery Key gives (P-12), under a purpose of its own.
 */
import { ed25519KeyPair, passphraseKeys, recoveryLoginSeed } from "@kennwort/crypto";
import type { z } from "zod";
import type { ChallengeAnswer, ChallengeRequest, SignInWay } from "../account/requests.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { ANSWER_VERSION, answerChallenge, serverAddress } from "./answer.ts";
import { ChallengeWire, OtherAddressWire, TokenWire } from "./sign-in-wire.ts";

export type SignInBody = z.input<typeof ChallengeRequest | typeof ChallengeAnswer>;
type Send = (path: string, body: SignInBody) => Promise<{ status: number; json: unknown }>;
/** Posts to one server and says which: what the device signs names the address it is connected to */
export type Post = Send & { readonly server: string };
/** The address as the device connected to it, never as the server names itself (answer.ts) */
export const postTo = (server: string, post: Send): Post =>
  Object.assign((path: string, body: SignInBody) => post(path, body), { server });
export type Derive = typeof passphraseKeys;

/** The sign-in key pair of an account, derived with its 16-byte ID as F-05 says (`konto-ID`) */
export const loginKeyPair = (
  passphrase: string,
  accountSalt: Uint8Array,
  secretKey: Uint8Array,
  accountId: Uint8Array,
  derive: Derive = passphraseKeys,
) => ed25519KeyPair(derive(passphrase, accountSalt, secretKey, accountId).login);

/** The sign-in key pair the Recovery Key gives (P-12) */
export const recoveryLoginKeyPair = (recoveryKey: Uint8Array, accountId: Uint8Array) =>
  ed25519KeyPair(recoveryLoginSeed(recoveryKey, accountId));

export type SignInResult =
  | { ok: true; token: string }
  | {
      ok: false;
      error:
        | "denied"
        | "locked"
        | "too-many-requests"
        | "unreachable"
        | "unexpected"
        /** The server is configured with another address than the one the device is connected to */
        | "other-address"
        /** The server cannot check for which server an answer is, so it gets none */
        | "server-outdated";
    };

const failure = (status: number): SignInResult => ({
  ok: false,
  // Status 0: no answer at all, so a device may unlock from its offline copy (K-308 part b)
  error:
    status === 0
      ? "unreachable"
      : status === 423
        ? "locked"
        : status === 429
          ? "too-many-requests"
          : status === 401
            ? "denied"
            : "unexpected",
});

/** The secret key that answers this challenge */
type KeyFor = (challenge: z.infer<typeof ChallengeWire>) => Uint8Array;

/** Challenge, signature, token: the same for both ways, only the key and purpose differ */
const signIn = async (
  post: Post,
  accountId: Uint8Array,
  way: SignInWay,
  keyFor: KeyFor,
): Promise<SignInResult> => {
  // On the wire and in the signature the ID is its base64url text, as the server keeps it
  const wireId = encodeBytes(accountId);
  const server = serverAddress(post.server);
  if (server === undefined) return { ok: false, error: "unexpected" };
  const started = await post("/auth/login-key/challenge", { accountId: wireId, way });
  const challenge = ChallengeWire.safeParse(started.json);
  if (started.status !== 200 || !challenge.success) return failure(started.status);
  // Nothing is signed for a server of before: an answer without an address works at any server
  if (challenge.data.version !== ANSWER_VERSION) return { ok: false, error: "server-outdated" };
  const { challengeId, challenge: asked } = challenge.data;
  const signature = answerChallenge(way, keyFor(challenge.data), server, wireId, asked);
  const verified = await post("/auth/login-key/verify", {
    challengeId,
    signature: encodeBytes(signature),
    server,
  });
  const token = TokenWire.safeParse(verified.json);
  if (OtherAddressWire.safeParse(verified.json).success)
    return { ok: false, error: "other-address" };
  return verified.status === 200 && token.success
    ? { ok: true, token: token.data.token }
    : failure(verified.status);
};

export const signInWithPassphrase = (
  post: Post,
  accountId: Uint8Array,
  passphrase: string,
  secretKey: Uint8Array,
  derive: Derive = passphraseKeys,
): Promise<SignInResult> =>
  signIn(
    post,
    accountId,
    "passphrase",
    ({ accountSalt }) =>
      loginKeyPair(passphrase, accountSalt, secretKey, accountId, derive).secretKey,
  );

/**
 * The same sign-in with a sign-in key derived earlier: a device that unlocked from its offline
 * copy (K-308 part b) keeps only this key in memory, never the passphrase, to sign in once the
 * server answers again. A server that changed the account salt meanwhile denies it.
 */
export const signInWithLoginKey = (
  post: Post,
  accountId: Uint8Array,
  loginSecretKey: Uint8Array,
): Promise<SignInResult> => signIn(post, accountId, "passphrase", () => loginSecretKey);

/** Signing in without the passphrase, with the Recovery Key alone (P-12) */
export const signInWithRecoveryKey = (
  post: Post,
  accountId: Uint8Array,
  recoveryKey: Uint8Array,
): Promise<SignInResult> =>
  signIn(post, accountId, "recovery", () => recoveryLoginKeyPair(recoveryKey, accountId).secretKey);
