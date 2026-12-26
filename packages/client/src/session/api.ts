/**
 * The calls the web app makes for accounts (K-303): set up a company, accept an invitation,
 * upload and read the account's ciphertexts, sign in with the passphrase or the Recovery Key and
 * replace the unlock ways after it. Only IDs, public keys
 * and ciphertexts go out; every answer is parsed before it is used.
 */
import {
  type AcceptRequest,
  type AccountUpload,
  type Certificate,
  type Derive,
  encodeBytes,
  type KeysUpload,
  keysProof,
  OtherAddressWire,
  type Policy,
  type Post,
  policyToWire,
  postTo,
  type Renewal,
  type RenewalUpload,
  SessionWire,
  type SetupRequest,
  type SignInBody,
  type Stored,
  StoredWire,
  serverAddress,
  signInWithLoginKey,
  signInWithPassphrase,
  signInWithRecoveryKey,
  toWire,
  type UnlockUpload,
  unlockToWire,
  type WireInput,
  type WireSchema,
} from "@kennwort/core";
import { auditCalls } from "./audit-api.ts";
import type { DeviceIdentity } from "./device-identity.ts";
import { deviceCalls } from "./devices-api.ts";
import { emergencyCalls } from "./emergency-api.ts";
import { linkCalls } from "./links-api.ts";
import { memberCalls } from "./members-api.ts";
import { notificationCalls } from "./notifications-api.ts";
import { oidcCalls } from "./oidc-api.ts";
import { pairingCalls } from "./pairing-api.ts";
import { passphraseCalls } from "./passphrase-api.ts";
import { policyCalls } from "./policy-api.ts";
import { privacyCalls } from "./privacy-api.ts";
import { pwnedCalls } from "./pwned-api.ts";
import { recoveryCalls } from "./recovery-api.ts";
import { renewalCalls } from "./renewal-api.ts";
import { shareCalls } from "./shares-api.ts";
import { requestCalls, vaultCalls } from "./vaults-api.ts";
export type ApiError =
  | "other-address"
  | "wrong-code"
  | "invalid-invitation"
  | "too-many-requests"
  | "unexpected";
type Answer<T> = { ok: true; value: T } | { ok: false; error: ApiError };

const errorOf = (status: number, json: unknown): ApiError =>
  status === 401
    ? "wrong-code"
    : status === 409 && OtherAddressWire.safeParse(json).success
      ? "other-address"
      : status === 410
        ? "invalid-invitation"
        : status === 429
          ? "too-many-requests"
          : "unexpected";

const enrolment = (upload: AccountUpload) => ({
  accountId: encodeBytes(upload.accountId),
  loginPublicKey: encodeBytes(upload.loginPublicKey),
  accountSalt: encodeBytes(upload.accountSalt),
});

const keysBody = (
  upload: AccountUpload,
  server: string,
  certificate?: Certificate,
  inviteMac?: Uint8Array,
) => ({
  ...keysProof(upload, server),
  xwingPublicKey: encodeBytes(upload.xwingPublicKey),
  edPublicKey: encodeBytes(upload.edPublicKey),
  keyBlock: encodeBytes(upload.keyBlock),
  unlock: {
    passphrase: encodeBytes(upload.unlock.passphrase),
    recovery: encodeBytes(upload.unlock.recovery),
  },
  recoveryLoginPublicKey: encodeBytes(upload.recoveryLoginPublicKey),
  state: encodeBytes(upload.state),
  stateCounter: upload.stateCounter,
  ...(certificate ? { certificate: toWire(certificate) } : {}),
  ...(inviteMac ? { inviteMac: encodeBytes(inviteMac) } : {}),
});

/** Signed for the server the device is connected to: no other one takes the new account (P-01) */
const signedEnrolment = (upload: AccountUpload, address: string) => {
  const server = serverAddress(address);
  return server === undefined
    ? enrolment(upload)
    : { ...enrolment(upload), server, signature: encodeBytes(upload.enrolAt(server)) };
};

/**
 * One request. A call with a body names the schema the server reads it with, so a missing field or
 * a wrong type does not compile (issue #169); without a schema there is no body to give.
 */
export type Call = <S extends WireSchema = never>(
  method: string,
  path: string,
  body?: WireInput<S>,
  token?: string,
) => Promise<{ status: number; json: unknown }>;

/** The body of a request that says everything in its path */
export type EmptyBody = WireSchema<Record<string, never>>;

/** Every request names the device (K-303, device list): one session per device on the server */
const identityHeaders = (identity: DeviceIdentity | undefined): Record<string, string> =>
  identity
    ? {
        "x-kennwort-device": identity.id,
        "x-kennwort-device-name": encodeURIComponent(identity.name),
      }
    : {};

/** Status 0 when the server cannot be reached: errors are values here too (review of K-303) */
export const callerOf =
  (send: typeof fetch, identity: DeviceIdentity | undefined): Call =>
  async (method, path, body, token) => {
    const response = await send(path, {
      method,
      headers: {
        "content-type": "application/json",
        ...identityHeaders(identity),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => undefined);
    if (!response) return { status: 0, json: undefined };
    return { status: response.status, json: await response.json().catch(() => undefined) };
  };

/** The session token of a sign-up answer (setup or invitation), or why there is none */
const session = (answer: { status: number; json: unknown }): Answer<string> => {
  const parsed = SessionWire.safeParse(answer.json);
  return answer.status === 201 && parsed.success
    ? { ok: true, value: parsed.data.token }
    : { ok: false, error: errorOf(answer.status, answer.json) };
};

/** The account's own keys and ciphertexts: uploaded once, signed for the server (P-01), and read */
const keysCalls = (call: Call, server: string) => ({
  /** The owner's keys come with a certificate, an invitee's with the invitation MAC (P-08) */
  uploadKeys: async (
    token: string,
    upload: AccountUpload,
    certificate?: Certificate,
    inviteMac?: Uint8Array,
  ) =>
    (
      await call<typeof KeysUpload>(
        "PUT",
        "/api/account/keys",
        keysBody(upload, server, certificate, inviteMac),
        token,
      )
    ).status === 201,
  keys: async (token: string): Promise<Stored | undefined> => {
    const parsed = StoredWire.safeParse(
      (await call("GET", "/api/account/keys", undefined, token)).json,
    );
    return parsed.success ? parsed.data : undefined;
  },
});

const signInCalls = (post: Post) => ({
  signIn: (accountId: Uint8Array, passphrase: string, secretKey: Uint8Array, derive?: Derive) =>
    signInWithPassphrase(post, accountId, passphrase, secretKey, derive),
  /** Signing in with the sign-in key kept after unlocking offline (K-308 part b) */
  signInWithLoginKey: (accountId: Uint8Array, loginKey: Uint8Array) =>
    signInWithLoginKey(post, accountId, loginKey),
  /** Signing in with the Recovery Key alone (P-12) */
  signInWithRecovery: (accountId: Uint8Array, recoveryKey: Uint8Array) =>
    signInWithRecoveryKey(post, accountId, recoveryKey),
});

/**
 * `server` is the address `send` really connects to: the page's own origin in the web app, the
 * connected server elsewhere. Sign-in signatures count there only (P-02), so it never comes from
 * an answer of the server.
 */
export const createApi = (send: typeof fetch, server: string, identity?: DeviceIdentity) => {
  const call = callerOf(send, identity);
  const post = postTo(server, (path, body) => call<WireSchema<SignInBody>>("POST", path, body));
  /** fetch for the sync (K-306): every request names the device, as the API's own calls do */
  const syncFetch: typeof fetch = (input, init = {}) =>
    send(input, {
      ...init,
      headers: { ...Object.fromEntries(new Headers(init.headers)), ...identityHeaders(identity) },
    });
  return {
    syncFetch,
    server,
    ...pairingCalls(call),
    ...deviceCalls(call),
    ...memberCalls(call),
    ...policyCalls(call),
    ...recoveryCalls(call),
    ...auditCalls(call),
    ...vaultCalls(call),
    ...requestCalls(call),
    ...shareCalls(call),
    ...emergencyCalls(call),
    ...renewalCalls(call, server),
    ...passphraseCalls(call),
    ...linkCalls(call),
    ...notificationCalls(call),
    ...pwnedCalls(call),
    ...privacyCalls(call),
    ...oidcCalls(call),
    /** The root key's public half goes along, for every member to check certificates (P-07) */
    setup: async (
      code: string,
      companyId: Uint8Array,
      upload: AccountUpload,
      rootPublicKey: Uint8Array,
      /** The first policy, which signs the company's name (F-07 v2, #178) */
      policy?: Policy,
    ) =>
      session(
        await call<typeof SetupRequest>("POST", "/auth/setup", {
          code,
          companyId: encodeBytes(companyId),
          ...signedEnrolment(upload, server),
          rootPublicKey: encodeBytes(rootPublicKey),
          ...(policy ? { policy: policyToWire(policy) } : {}),
        }),
      ),
    accept: async (invitationId: string, token: string, upload: AccountUpload) =>
      session(
        await call<typeof AcceptRequest>(
          "POST",
          `/auth/invitations/${encodeURIComponent(invitationId)}/accept`,
          { token, ...signedEnrolment(upload, server) },
        ),
      ),
    ...keysCalls(call, server),
    ...signInCalls(post),
    /**
     * New passphrase and Recovery Key after the old Recovery Key was used (P-12) or after company
     * recovery (P-13); "stale" when another device wrote the account state meanwhile (P-12),
     * "unreachable" when it is open whether the server took them: no answer, or only a proxy's (#322)
     */
    replaceUnlock: async (token: string, upload: RenewalUpload | UnlockUpload) => {
      const body = unlockToWire(upload);
      const { status } = await call<typeof Renewal>("PUT", "/api/account/unlock", body, token);
      if (status === 200) return "ok" as const;
      if (status === 409) return "stale" as const;
      return status === 0 || status >= 500 ? ("unreachable" as const) : ("failed" as const);
    },
  };
};

export type { RekeyAnswer } from "./renewal-api.ts";

export type Api = ReturnType<typeof createApi>;
/**
 * What the session needs: all but the pairing calls (P-04), the renewal (account/renewal.ts) and
 * the change of the passphrase (account/passphrase.ts)
 */
export type AccountApi = Omit<
  Api,
  | "syncFetch"
  | "server"
  | "rekey"
  | "changePassphrase"
  | keyof ReturnType<typeof pairingCalls>
  | keyof ReturnType<typeof deviceCalls>
  | keyof ReturnType<typeof memberCalls>
  | keyof ReturnType<typeof policyCalls>
  | keyof ReturnType<typeof recoveryCalls>
  | keyof ReturnType<typeof auditCalls>
  | keyof ReturnType<typeof vaultCalls>
  | keyof ReturnType<typeof requestCalls>
  | keyof ReturnType<typeof shareCalls>
  | keyof ReturnType<typeof emergencyCalls>
  | keyof ReturnType<typeof linkCalls>
  | keyof ReturnType<typeof notificationCalls>
  | keyof ReturnType<typeof pwnedCalls>
  | keyof ReturnType<typeof privacyCalls>
  | Exclude<keyof ReturnType<typeof oidcCalls>, "enrolOidc">
>;
