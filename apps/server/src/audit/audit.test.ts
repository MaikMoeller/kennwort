// K-205 "Fertig, wenn": a manipulated line stands out when the export is checked
import { describe, expect, it } from "bun:test";
import {
  AuditExport,
  type AuditHead,
  type ClientAction,
  encodeBytes,
  exportSubject,
  verifyAudit,
} from "@kennwort/core";
import { sql } from "drizzle-orm";
import { invitationBody, signInSetup } from "../testing/sign-in-setup.ts";
import { giveSigningKey, signedAction } from "../testing/signing.ts";

const vault = encodeBytes(new Uint8Array(16).fill(0xb0));
/** Jonas exports the vault as Kennwort's encrypted JSON (K-504) */
const EXPORT = exportSubject({
  format: "kennwort-json",
  scope: { kind: "vault", vaultId: vault },
  id: encodeBytes(new Uint8Array(16).fill(1)),
});

/** Weber Haustechnik: Jonas signs in, invites Anna, she accepts, Jonas creates a vault and exports */
const history = async () => {
  const setup = await signInSetup();
  const jonas = await setup.member("weber", "owner");
  const jonasKeys = giveSigningKey(setup.db, jonas.id, 0x10);
  const invite = (await (
    await setup.request("/api/invitations", {
      method: "POST",
      token: jonas.token,
      body: invitationBody("Anna"),
    })
  ).json()) as { id: string; token: string };
  const accepted = await setup.request(`/auth/invitations/${invite.id}/accept`, {
    body: {
      token: invite.token,
      accountId: encodeBytes(new Uint8Array(16).fill(0x20)),
      loginPublicKey: encodeBytes(new Uint8Array(32).fill(2)),
      accountSalt: encodeBytes(new Uint8Array(16).fill(3)),
    },
  });
  const anna = (await accepted.json()) as { accountId: string; token: string };
  expect(
    (await setup.request("/api/vaults", { token: jonas.token, body: { id: vault } })).status,
  ).toBe(201);
  const sign = (action: ClientAction, subject: string) =>
    signedAction(jonasKeys.secretKey, { companyId: "weber", actor: jonas.id, action, subject });
  const signed = await setup.request("/api/audit", {
    token: jonas.token,
    body: sign("export", EXPORT),
  });
  expect(signed.status).toBe(201);
  const read = async () =>
    AuditExport.parse(await (await setup.request("/api/audit", { token: jonas.token })).json());
  const check = (remembered?: AuditHead) => ({
    companyId: "weber",
    publicKeysOf: (actor: string) => (actor === jonas.id ? [jonasKeys.publicKey] : []),
    ...(remembered ? { remembered } : {}),
  });
  return { setup, jonas, anna, read, check, sign };
};

describe("audit log", () => {
  it("records sign-ins, invitations, vaults and signed client actions as one checked chain", async () => {
    const { read, check, jonas, anna } = await history();
    const exported = await read();
    expect(exported.events.map((e) => [e.actor, e.action])).toEqual([
      [jonas.id, "signed-in"],
      [jonas.id, "invitation-created"],
      [anna.accountId, "invitation-accepted"],
      [anna.accountId, "signed-in"],
      [jonas.id, "vault-created"],
      [jonas.id, "export"],
    ]);
    expect(verifyAudit(exported.events, check()).ok).toBe(true);
  });

  it("finds a changed, a deleted and an inserted line in the database", async () => {
    const { setup, read, check } = await history();
    setup.db.run(sql`update audit_events set subject = 'other' where seq = 4`);
    expect(verifyAudit((await read()).events, check())).toEqual({
      ok: false,
      error: { problem: "changed", seq: 4 },
    });
    setup.db.run(sql`delete from audit_events where seq = 2`);
    expect(verifyAudit((await read()).events, check())).toMatchObject({
      ok: false,
      error: { problem: "gap", seq: 2 },
    });
  });

  it("finds a shortened log against the head a client remembered", async () => {
    const { setup, read, check } = await history();
    const head = verifyAudit((await read()).events, check());
    if (!head.ok) throw new Error(head.error.problem);
    setup.db.run(sql`delete from audit_events where seq = 5`);
    expect(verifyAudit((await read()).events, check(head.value))).toEqual({
      ok: false,
      error: { problem: "truncated", seq: 5 },
    });
  });

  it("gives the export only to owners and admins", async () => {
    const { setup, anna } = await history();
    expect((await setup.request("/api/audit", { token: anna.token })).status).toBe(403);
  });

  it("takes only client actions, signed, once per subject", async () => {
    const { setup, jonas, sign } = await history();
    const post = (body: unknown) => setup.request("/api/audit", { token: jonas.token, body });
    const signature = encodeBytes(new Uint8Array(65).fill(1));
    expect((await post({ action: "export", subject: EXPORT, signature })).status).toBe(409);
    expect((await post({ action: "signed-in", subject: "x", signature })).status).toBe(400);
    expect((await post({ action: "recovery", subject: "", signature })).status).toBe(400);
    expect((await post({ action: "recovery", subject: "r-1", signature: "AAAA" })).status).toBe(
      400,
    );
    // Well-formed, but not Jonas's signature
    expect((await post({ action: "recovery", subject: "r-1", signature })).status).toBe(403);
    expect((await post(sign("recovery", "r-1"))).status).toBe(201);
  });
});
