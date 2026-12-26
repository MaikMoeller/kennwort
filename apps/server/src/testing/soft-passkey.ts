// A passkey in software for tests of the passkey sign-in (WebAuthn Level 3, §6.1 authenticator
// data, §7.2 verifying an assertion): a P-256 key the test registers in the database and signs
// Better Auth's challenge with, as a browser's authenticator would
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { authPasskey } from "../db/schema.ts";
import { SERVER_ORIGIN, type signInSetup } from "./sign-in-setup.ts";

type Setup = Awaited<ReturnType<typeof signInSetup>>;

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** The public key as COSE_Key (RFC 9053): EC2, ES256, P-256, x and y */
const coseKey = (x: Buffer, y: Buffer) =>
  Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);

/** Registers a passkey for the account, as if its device had made one in the settings */
export const softPasskey = (setup: Setup, accountId: string) => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credentialId = b64url(crypto.getRandomValues(new Uint8Array(16)));
  setup.db
    .insert(authPasskey)
    .values({
      id: crypto.randomUUID(),
      name: "Soft",
      publicKey: coseKey(
        Buffer.from(jwk.x ?? "", "base64url"),
        Buffer.from(jwk.y ?? "", "base64url"),
      ).toString("base64"),
      userId: accountId,
      credentialID: credentialId,
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
      createdAt: new Date(1),
    })
    .run();
  let counter = 0;
  /** Signs in with the passkey from a device that sends these headers; the answer of the verify */
  const signIn = async (headers: Record<string, string> = {}) => {
    const asked = await setup.request("/auth/passkey/generate-authenticate-options", { headers });
    const { challenge } = (await asked.json()) as { challenge: string };
    const cookie = asked.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
    counter += 1;
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge,
        origin: SERVER_ORIGIN,
        crossOrigin: false,
      }),
    );
    const authenticatorData = Buffer.concat([
      createHash("sha256").update("localhost").digest(),
      // User present and verified
      Buffer.from([0x05]),
      Buffer.from([0, 0, 0, counter]),
    ]);
    const signature = sign(
      "sha256",
      Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]),
      { key: privateKey, dsaEncoding: "der" }, // i18n-ignore: the encoding DER, not a word
    );
    return setup.request("/auth/passkey/verify-authentication", {
      headers: { ...headers, cookie, origin: SERVER_ORIGIN },
      body: {
        response: {
          id: credentialId,
          rawId: credentialId,
          type: "public-key",
          clientExtensionResults: {},
          response: {
            clientDataJSON: b64url(clientDataJSON),
            authenticatorData: b64url(authenticatorData),
            signature: b64url(signature),
          },
        },
      },
    });
  };
  return { credentialId, signIn };
};
