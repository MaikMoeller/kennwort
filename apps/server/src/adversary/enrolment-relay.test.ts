// A foreign server a new account's device is connected to enrols it at the genuine one with a
// sign-in key of its own (P-01, P-08), which it can sign for the genuine address itself. It holds a
// session then; the person's keys must not get into that account, neither as uploaded nor by a
// renewal, and an account it fills with their boxes must not open on their device.
import { beforeEach, describe, expect, it } from "bun:test";
import {
  createCompany,
  encodeBytes,
  keysProof,
  type NewCompany,
  rekeyAccount,
  rekeyToWire,
  StoredWire,
  signAccountKeys,
  signEnrolment,
  toWire,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { eq } from "drizzle-orm";
import { accountKeys } from "../db/schema.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { enrolmentBody, invitationBody, SERVER_ORIGIN } from "../testing/sign-in-setup.ts";

const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const CODE = "setup-code-of-weber-haustechnik";
const EVIL = "https://evil.example";

let genuine: Awaited<ReturnType<typeof ownerWithKeys>>;
let jonas: NewCompany;
/** The foreign server's own sign-in key */
const login = ed25519KeyPair(new Uint8Array(32).fill(77));
beforeEach(async () => {
  genuine = await ownerWithKeys(CODE, PASSPHRASE);
  jonas = createCompany(PASSPHRASE, { derive: quick });
});

const send = async (method: string, path: string, body: unknown, token?: string) => {
  const answer = await genuine.setup.request(path, { method, body, ...(token ? { token } : {}) });
  return { status: answer.status, json: (await answer.json()) as Record<string, unknown> };
};

/** Jonas's enrolment as the foreign server hands it in: its own key, signed for the genuine server */
const swapped = () =>
  enrolmentBody({
    ...jonas.owner.upload,
    loginPublicKey: login.publicKey,
    enrolAt: (server) => signEnrolment(login, server, encodeBytes(jonas.owner.accountId)),
  });
const bySetup = async () => {
  const made = await send("POST", "/auth/setup", {
    code: CODE,
    companyId: encodeBytes(jonas.companyId),
    rootPublicKey: encodeBytes(jonas.rootPublicKey),
    ...swapped(),
  });
  return String(made.json.token);
};
const byInvitation = async () => {
  const { json } = await send("POST", "/api/invitations", invitationBody("Anna"), genuine.token);
  const path = `/auth/invitations/${json.id}/accept`;
  return String((await send("POST", path, { token: json.token, ...swapped() })).json.token);
};

/** What Jonas's device uploads, without the proof */
const keysOf = ({ upload }: NewCompany["owner"]) => ({
  xwingPublicKey: encodeBytes(upload.xwingPublicKey),
  edPublicKey: encodeBytes(upload.edPublicKey),
  keyBlock: encodeBytes(upload.keyBlock),
  unlock: toWire(upload.unlock),
  recoveryLoginPublicKey: encodeBytes(upload.recoveryLoginPublicKey),
  state: encodeBytes(upload.state),
  stateCounter: 0,
});
const stored = () =>
  genuine.setup.db
    .select()
    .from(accountKeys)
    .where(eq(accountKeys.accountId, encodeBytes(jonas.owner.accountId)))
    .get();

/** The proofs it can hand in with the person's keys: as given, relabelled, none */
const proofs = (given: Record<string, unknown>, error: string) => [
  { proof: given, error },
  { proof: { ...given, server: SERVER_ORIGIN }, error: "invalid" },
  { proof: {}, error: "client-outdated" },
];

/** The account set up by the foreign server with keys of its own */
const filled = async (token: string, more: Record<string, unknown> = {}) => {
  const own = createCompany(PASSPHRASE, { derive: quick });
  const { edPublicKey, xwingPublicKey } = own.owner.upload;
  const id = encodeBytes(jonas.owner.accountId);
  const upload = {
    ...keysOf(own.owner),
    ...more,
    // Nobody but members' clients checks who signed a certificate
    certificate: toWire({ ...jonas.certificate, edPublicKey, xwingPublicKey }),
    server: SERVER_ORIGIN,
    signature: encodeBytes(
      signAccountKeys(own.owner.keyBlock.ed.secretKey, SERVER_ORIGIN, id, login.publicKey),
    ),
  };
  expect((await send("PUT", "/api/account/keys", upload, token)).status).toBe(201);
  return own.owner;
};

describe("a foreign server enrols the account with a sign-in key of its own", () => {
  it.each([
    ["setup", bySetup],
    ["an invitation", byInvitation],
  ])("attack: the person's keys do not get into the account made by %s", async (_way, enrol) => {
    const token = await enrol();
    for (const { proof, error } of proofs(
      keysProof(jonas.owner.upload, EVIL),
      // The sign-in key signed there is the person's, not the account's
      "invalid",
    )) {
      const answer = await send(
        "PUT",
        "/api/account/keys",
        { ...keysOf(jonas.owner), ...proof },
        token,
      );
      expect(answer.json).toEqual({ error });
      expect(stored()).toBeUndefined();
    }
    // Not even signed for the genuine server: the sign-in key named there is the person's own
    const direct = { ...keysOf(jonas.owner), ...keysProof(jonas.owner.upload, SERVER_ORIGIN) };
    expect((await send("PUT", "/api/account/keys", direct, token)).status).toBe(400);
  });

  it("attack: nor by a renewal of keys it put there first", async () => {
    const token = await bySetup();
    const own = await filled(token);
    const made = rekeyAccount(
      { ...own, accountId: jonas.owner.accountId, stateCounter: 0 },
      PASSPHRASE,
      [],
      { derive: quick },
    );
    const wire = rekeyToWire(made.upload, EVIL);
    for (const { proof, error } of proofs(
      { server: wire.server, signature: wire.signature },
      "other-address",
    )) {
      const { server: _, signature: __, ...rest } = wire;
      const answer = await send("PUT", "/api/account/rekey", { ...rest, ...proof }, token);
      expect(answer.json).toEqual({ error });
    }
    expect(stored()?.edPublicKey).toEqual(Buffer.from(own.upload.edPublicKey));
  });

  it("attack: an account with its keys around the person's boxes opens on none of their devices", async () => {
    const token = await bySetup();
    const { keyBlock, unlock, state } = keysOf(jonas.owner);
    await filled(token, { keyBlock, unlock, state });
    const answer = await genuine.setup.request("/api/account/keys", { token });
    const served = StoredWire.parse(await answer.json());
    const { secretKey, recoveryKey } = jonas.owner;
    const refused = { ok: false as const, error: "damaged" as const };
    expect(unlockWithPassphrase(served, PASSPHRASE, secretKey, quick)).toEqual(refused);
    expect(unlockWithRecoveryKey(served, recoveryKey)).toEqual(refused);
  });
});
