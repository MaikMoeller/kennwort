/**
 * A new account (setup, invitation) gets a session at once, so its device signs it for this server's
 * own address (docs/sicherheitsdesign.md, F-03, P-01, P-08): first with the new sign-in key, then,
 * where an account gets its own keys, with their Ed25519 key. A foreign server a device is connected
 * to can put a sign-in key of its own into the first, but not the person's keys into the account.
 */
import { type AnswerWay, checkAnswer } from "@kennwort/core";
import type { Context } from "hono";
import { refuse } from "../web/reply.ts";
import type { ClientAddress, ClientEnv } from "./client-address.ts";
import type { SecurityEvents } from "./security-events.ts";

/** `origin` is the server's own (KENNWORT_PUBLIC_URL) */
export type ProofDeps = { origin: string; security?: SecurityEvents };
export type KeysProofDeps = ProofDeps & { address: ClientAddress };
type Proof = { server?: string | undefined; signature?: Uint8Array | undefined };
type Refusal = { error: string; status: 400 | 409 };
type Signed = Proof & {
  way: AnswerWay;
  key: Uint8Array;
  accountId: string;
  loginPublicKey: Uint8Array;
};

const refusal = (
  { origin, security }: ProofDeps,
  { way, key, accountId, loginPublicKey, server, signature }: Signed,
  address: string,
): Refusal | undefined => {
  if (server === undefined || signature === undefined)
    return { error: "client-outdated", status: 400 };
  const checked = checkAnswer(key, origin, {
    way,
    signature,
    signedFor: server,
    accountId,
    challenge: loginPublicKey,
  });
  if (checked === "ok") return undefined;
  if (checked === "denied") return { error: "invalid", status: 400 };
  security?.signedForOther({ accountId, address, signedFor: server, expected: origin });
  return { error: "other-address", status: 409 };
};

/** Why the account is not taken; asked once the code or token is right, before it is used up */
export const enrolmentRefusal = (
  deps: ProofDeps,
  account: Proof & { accountId: string; loginPublicKey: Uint8Array },
  address: string,
) => refusal(deps, { ...account, way: "enrol", key: account.loginPublicKey }, address);

/**
 * Why these keys do not become the account's, asked wherever it gets an Ed25519 key, before anything
 * is stored; `loginPublicKey` is the sign-in key it has with them
 */
export const keysRefusal = (
  c: Context,
  { address, ...deps }: KeysProofDeps,
  keys: Proof & { accountId: string; edPublicKey: Uint8Array; loginPublicKey: Uint8Array },
) => {
  const from = address(c.req.raw, c.env as ClientEnv);
  const refused = refusal(deps, { ...keys, way: "keys", key: keys.edPublicKey }, from);
  return refused && refuse(c, refused.error, refused.status);
};
