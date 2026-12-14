// #190: a member's name is signed with its keys (F-06 v2). A changed name is a new certificate by
// the root key, which only owners and admins hold; the server takes it from them alone, for the
// same keys and role, and no other step changes a signed name
import { describe, expect, it } from "bun:test";
import {
  type Certificate,
  CertificateWire,
  certify,
  changeRole,
  checkMembers,
  createAccount,
  emptyState,
  encodeBytes,
  grantRoot,
  isCertified,
  nameMember,
  toWire,
} from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { quick } from "../testing/owner-with-keys.ts";
import { type WeberWithAnna, weberWithAnna } from "../testing/recovery-setup.ts";
import { membersOf, rotationOf, sendRotation } from "../testing/root-setup.ts";
import { invitationBody } from "../testing/sign-in-setup.ts";

const putName = (w: WeberWithAnna, id: string, body: unknown, token = w.o.token) =>
  w.o.setup.request(`/api/members/${id}/name`, { method: "PUT", token, body });

const named = (w: WeberWithAnna, current: Certificate, name: string, issuedAt?: number) => {
  const { signature: _, ...unsigned } = current;
  return certify(w.root, { ...unsigned, name, issuedAt: issuedAt ?? current.issuedAt + 1 });
};

const storedOf = async (w: WeberWithAnna, id: string) =>
  (await membersOf(w)).find((m) => encodeBytes(m.id) === id)?.certificate ?? null;

const lastAudit = async (w: WeberWithAnna) =>
  (
    (await (await w.o.setup.request("/api/audit", { token: w.o.token })).json()) as {
      events: { action: string; subject: string; actor: string }[];
    }
  ).events.at(-1);

/** Jonas makes Anna an admin, as his client does: the new certificate and the root wrapped to her */
const makeAdmin = async (w: WeberWithAnna, current = w.annaCert) => {
  const { certificate, rootGrant } = changeRole(w.root, current, "admin");
  const answer = await w.o.setup.request(`/api/members/${w.annaIdText}/role`, {
    method: "PUT",
    token: w.o.token,
    body: { certificate: toWire(certificate), rootGrant: encodeBytes(rootGrant as Uint8Array) },
  });
  expect(answer.status).toBe(200);
  return certificate;
};

describe("PUT /api/members/:id/name (#190)", () => {
  it("takes a member's signed name from an owner and hands it out with the certificate", async () => {
    const w = await weberWithAnna();
    const certificate = named(w, w.annaCert, "Anna Weber");
    expect((await putName(w, w.annaIdText, toWire(certificate))).status).toBe(200);
    const stored = await storedOf(w, w.annaIdText);
    expect(stored?.name).toBe("Anna Weber");
    expect(stored && isCertified(w.o.company.rootPublicKey, stored)).toBe(true);
    expect(await lastAudit(w)).toMatchObject({
      action: "member-renamed",
      subject: w.annaIdText,
      actor: encodeBytes(w.o.owner.accountId),
    });
    // Anna's own devices get it with her keys
    const keys = (await (
      await w.o.setup.request("/api/account/keys", { token: w.annaToken })
    ).json()) as { certificate: unknown };
    expect(CertificateWire.parse(keys.certificate).name).toBe("Anna Weber");
  });

  it("takes the name the way a client makes it: nameMember on the checked list", async () => {
    const w = await weberWithAnna();
    const views = checkMembers(w.o.company.rootPublicKey, await membersOf(w));
    const anna = views.find((v) => encodeBytes(v.accountId) === w.annaIdText);
    expect(anna).toMatchObject({ name: null, unconfirmedName: "Anna", status: "certified" });
    if (!anna) throw new Error("Anna is listed");
    const certificate = nameMember(w.root, anna, "Anna Weber", Math.floor(Date.now() / 1000), 0);
    if (!certificate) throw new Error("a certified member can be named");
    expect((await putName(w, w.annaIdText, toWire(certificate))).status).toBe(200);
    const after = checkMembers(w.o.company.rootPublicKey, await membersOf(w));
    expect(after.find((v) => encodeBytes(v.accountId) === w.annaIdText)).toMatchObject({
      name: "Anna Weber",
      unconfirmedName: null,
      status: "certified",
    });
  });

  it("lets an owner name himself and change a name again, each time later", async () => {
    const w = await weberWithAnna();
    const jonasId = encodeBytes(w.o.owner.accountId);
    const first = named(w, w.o.company.certificate, "Jonas Weber");
    expect((await putName(w, jonasId, toWire(first))).status).toBe(200);
    const second = named(w, first, "Jonas W.");
    expect((await putName(w, jonasId, toWire(second))).status).toBe(200);
    expect((await storedOf(w, jonasId))?.name).toBe("Jonas W.");
    // The earlier name does not come back, nor the same time again
    expect((await putName(w, jonasId, toWire(first))).status).toBe(400);
    const sameTime = named(w, second, "Jonas", second.issuedAt);
    expect((await putName(w, jonasId, toWire(sameTime))).status).toBe(400);
    expect((await storedOf(w, jonasId))?.name).toBe("Jonas W.");
  });

  it("takes a name from an admin, and none from a member, not even the own", async () => {
    const w = await weberWithAnna();
    const asMember = named(w, w.annaCert, "Anna Weber");
    expect((await putName(w, w.annaIdText, toWire(asMember), w.annaToken)).status).toBe(403);
    const jonasId = encodeBytes(w.o.owner.accountId);
    const jonas = named(w, w.o.company.certificate, "Jonas Weber");
    expect((await putName(w, jonasId, toWire(jonas), w.annaToken)).status).toBe(403);
    expect(await storedOf(w, w.annaIdText)).toEqual(w.annaCert);

    const admin = await makeAdmin(w);
    // An admin holds the root (P-07): Anna names Jonas, and herself
    expect((await putName(w, jonasId, toWire(jonas), w.annaToken)).status).toBe(200);
    const own = named(w, admin, "Anna Weber");
    expect((await putName(w, w.annaIdText, toWire(own), w.annaToken)).status).toBe(200);
    expect(await lastAudit(w)).toMatchObject({ action: "member-renamed", actor: w.annaIdText });
  });

  it("refuses a certificate that is not the same one with a name", async () => {
    const w = await weberWithAnna();
    const good = named(w, w.annaCert, "Anna Weber");
    const wire = toWire(good);
    const { name: _, ...unnamed } = wire;
    const evil = ed25519KeyPair(new Uint8Array(32).fill(0x66));
    const { signature: __, ...unsigned } = good;
    const cases: unknown[] = [
      { nonsense: true },
      unnamed,
      { ...wire, name: "Max Kaya" },
      { ...wire, name: "" },
      toWire(named(w, w.annaCert, "Anna Weber", w.annaCert.issuedAt)),
      toWire(certify(w.root, { ...unsigned, role: "admin" })),
      toWire(certify(w.root, { ...unsigned, accountId: w.o.owner.accountId })),
      toWire(certify(w.root, { ...unsigned, companyId: new Uint8Array(16) })),
      toWire(certify(w.root, { ...unsigned, edPublicKey: new Uint8Array(32) })),
      toWire(certify(w.root, { ...unsigned, xwingPublicKey: new Uint8Array(1216) })),
      toWire(certify(evil.secretKey, unsigned)),
    ];
    for (const body of cases) expect((await putName(w, w.annaIdText, body)).status).toBe(400);
    expect(await storedOf(w, w.annaIdText)).toEqual(w.annaCert);
    expect((await putName(w, "nobody", wire)).status).toBe(404);
    expect((await putName(w, w.annaIdText, wire, "no-session")).status).toBe(401);
  });

  it("names nobody who has no certificate yet, and nobody who left", async () => {
    const w = await weberWithAnna();
    // Max accepted an invitation, but nobody certified him yet
    const made = await w.o.setup.request("/api/invitations", {
      token: w.o.token,
      body: invitationBody("Max"),
    });
    const { id, token } = (await made.json()) as { id: string; token: string };
    const max = createAccount("Max Rohr Zange Muffe", emptyState(new Uint8Array(32)), {
      derive: quick,
    });
    const accepted = await w.o.setup.request(`/auth/invitations/${id}/accept`, {
      body: {
        token,
        accountId: encodeBytes(max.accountId),
        loginPublicKey: encodeBytes(max.upload.loginPublicKey),
        accountSalt: encodeBytes(max.upload.accountSalt),
      },
    });
    expect(accepted.status).toBe(201);
    const forMax = certify(w.root, {
      ...w.o.company.certificate,
      accountId: max.accountId,
      xwingPublicKey: max.upload.xwingPublicKey,
      edPublicKey: max.upload.edPublicKey,
      role: "member",
      name: "Max Kaya",
    });
    expect((await putName(w, encodeBytes(max.accountId), toWire(forMax))).status).toBe(409);

    const left = await w.o.setup.request(`/api/members/${w.annaIdText}`, {
      method: "DELETE",
      token: w.o.token,
    });
    expect(left.status).toBe(200);
    const certificate = named(w, w.annaCert, "Anna Weber");
    expect((await putName(w, w.annaIdText, toWire(certificate))).status).toBe(409);
    expect(await storedOf(w, w.annaIdText)).toEqual(w.annaCert);
  });
});

describe("a signed name stays through every other certificate (#190)", () => {
  it("a new role keeps it: the server refuses one that changes or drops it", async () => {
    const w = await weberWithAnna();
    const withName = named(w, w.annaCert, "Anna Weber");
    expect((await putName(w, w.annaIdText, toWire(withName))).status).toBe(200);
    const role = (certificate: Certificate) =>
      w.o.setup.request(`/api/members/${w.annaIdText}/role`, {
        method: "PUT",
        token: w.o.token,
        body: {
          certificate: toWire(certificate),
          rootGrant: encodeBytes(grantRoot(w.root, certificate)),
        },
      });
    const { signature: _, ...unsigned } = withName;
    const later = { ...unsigned, role: "admin" as const, issuedAt: withName.issuedAt + 1 };
    const { name: __, ...dropped } = later;
    expect((await role(certify(w.root, { ...later, name: "Max Kaya" }))).status).toBe(400);
    expect((await role(certify(w.root, dropped))).status).toBe(400);
    expect((await storedOf(w, w.annaIdText))?.role).toBe("member");
    expect((await role(certify(w.root, later))).status).toBe(200);
    expect(await storedOf(w, w.annaIdText)).toMatchObject({ role: "admin", name: "Anna Weber" });
  });

  it("a new role gives no name to a certificate that had none", async () => {
    const w = await weberWithAnna();
    const { signature: _, ...unsigned } = w.annaCert;
    const sneaked = certify(w.root, {
      ...unsigned,
      role: "admin",
      name: "Anna Weber",
      issuedAt: w.annaCert.issuedAt + 1,
    });
    const answer = await w.o.setup.request(`/api/members/${w.annaIdText}/role`, {
      method: "PUT",
      token: w.o.token,
      body: { certificate: toWire(sneaked), rootGrant: encodeBytes(grantRoot(w.root, sneaked)) },
    });
    expect(answer.status).toBe(400);
  });

  it("a new company root keeps it: the server refuses a rotation that changes a name", async () => {
    const w = await weberWithAnna();
    expect(
      (await putName(w, w.annaIdText, toWire(named(w, w.annaCert, "Anna Weber")))).status,
    ).toBe(200);
    const rotation = await rotationOf(w);
    expect(rotation.certificates.map((c) => c.name).sort()).toEqual(["Anna Weber", undefined]);
    const renamed = {
      ...rotation,
      certificates: rotation.certificates.map((c) => {
        const { signature: _, ...unsigned } = c;
        return certify(rotation.rootSecretKey, { ...unsigned, name: "Max Kaya" });
      }),
    };
    expect(await sendRotation(w, renamed)).toBe(400);
    expect(await sendRotation(w, rotation)).toBe(200);
    expect((await storedOf(w, w.annaIdText))?.name).toBe("Anna Weber");
  });
});
