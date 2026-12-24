import { ed25519KeyPair, xwingKeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { emptyState, mergeStates } from "../account/state.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { CertificateWire, toWire } from "../sync/wire.ts";
import { type Certificate, certify, isCertified } from "./certificate.ts";
import { type Certifier, certifyInvited, invitationMac, newInvitation } from "./invitation.ts";
import { certifyEnrolled, certifyRenewed, checkMembers, type MemberView } from "./members.ts";
import { isNameTaken, nameMember } from "./naming.ts";
import { standardPolicy } from "./policy.ts";
import { changeRole } from "./root-grant.ts";
import { rotateRoot } from "./root-rotation.ts";

// #190: the name of a member is signed with its keys (F-06 v2); every step that issues a
// certificate anew carries it, and only an owner's or admin's step changes it
const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const company = new Uint8Array(16).fill(0xc0);
const person = (seed: number) => ({
  id: new Uint8Array(16).fill(seed),
  xwing: xwingKeyPair(new Uint8Array(32).fill(seed)).publicKey,
  ed: ed25519KeyPair(new Uint8Array(32).fill(seed)).publicKey,
});
const anna = person(0x20);
const max = person(0x30);
const cert = (
  p: ReturnType<typeof person>,
  extra: Partial<Pick<Certificate, "name" | "issuedAt" | "role">> = {},
  key = root.secretKey,
) =>
  certify(key, {
    accountId: p.id,
    xwingPublicKey: p.xwing,
    edPublicKey: p.ed,
    companyId: company,
    role: "member",
    issuedAt: 10,
    ...extra,
  });
type Row = Parameters<typeof checkMembers>[1][number];
const row = (p: ReturnType<typeof person>, extra: Partial<Row> = {}): Row => ({
  id: p.id,
  role: "member",
  name: null,
  xwingPublicKey: p.xwing,
  edPublicKey: p.ed,
  certificate: null,
  invitation: null,
  ...extra,
});
const viewOf = (member: Row, seen: Record<string, number> = {}, retired?: never[]) =>
  checkMembers(root.publicKey, [member], seen, retired)[0] as MemberView;
const annaNamed = cert(anna, { name: "Anna Weber" });

describe("the name a client shows for a member", () => {
  it("is the one in the certificate, whatever the server lists beside it", () => {
    for (const name of [null, "Anna Weber", "Max Kaya"])
      expect(viewOf(row(anna, { name, certificate: annaNamed }))).toMatchObject({
        name: "Anna Weber",
        unconfirmedName: null,
        status: "certified",
      });
  });

  it("is unconfirmed for a certificate from before names were signed", () => {
    expect(viewOf(row(anna, { name: "Anna Weber", certificate: cert(anna) }))).toMatchObject({
      name: null,
      unconfirmedName: "Anna Weber",
      status: "certified",
    });
    expect(viewOf(row(anna, { certificate: cert(anna) }))).toMatchObject({
      name: null,
      unconfirmedName: null,
    });
  });

  it("is unconfirmed, and cleaned, while the account has no certificate", () => {
    expect(viewOf(row(anna, { name: "  Anna   Weber " }))).toMatchObject({
      name: null,
      unconfirmedName: "Anna Weber",
      status: "waiting",
    });
    expect(viewOf(row(anna, { name: "Anna‮" })).unconfirmedName).toBeNull();
    expect(viewOf(row(anna, { name: "" })).unconfirmedName).toBeNull();
  });

  it("is none at all for an account that does not check out", () => {
    const evil = ed25519KeyPair(new Uint8Array(32).fill(0x66));
    const forged = cert(anna, { name: "Anna Weber" }, evil.secretKey);
    expect(viewOf(row(anna, { name: "Anna Weber", certificate: forged }))).toMatchObject({
      name: null,
      unconfirmedName: null,
      status: "invalid",
    });
  });

  it("is unconfirmed under a root the company replaced: whoever kept it can backdate any name", () => {
    const retired = [{ publicKey: root.publicKey, until: 100 }];
    const next = ed25519KeyPair(new Uint8Array(32).fill(9));
    // Max's account with a certificate of the old root that calls him Anna Weber
    const backdated = cert(max, { name: "Anna Weber" });
    const [former] = checkMembers(
      next.publicKey,
      [row(max, { certificate: backdated })],
      {},
      retired,
    );
    expect(former).toMatchObject({
      name: null,
      unconfirmedName: "Anna Weber",
      status: "former",
    });
    // The same as an earlier certificate of a renewed bundle: the new certificate signs no such name
    const fresh = person(0x31);
    const [renewed] = checkMembers(
      next.publicKey,
      [row(max, { xwingPublicKey: fresh.xwing, edPublicKey: fresh.ed, previous: [backdated] })],
      {},
      retired,
    );
    expect(renewed).toMatchObject({ name: null, unconfirmedName: "Anna Weber", status: "renewed" });
    const certificate = renewed && certifyRenewed(next.secretKey, renewed, company, 200, 0);
    expect(certificate).toBeDefined();
    expect(certificate && "name" in certificate).toBe(false);
  });

  it("is the newest earlier certificate's while a renewed bundle waits for its own", () => {
    const fresh = person(0x21);
    const previous = [cert(anna, { name: "Anna Alt", issuedAt: 5 }), annaNamed];
    const renewed = row(anna, {
      name: "Max Kaya",
      xwingPublicKey: fresh.xwing,
      edPublicKey: fresh.ed,
      previous,
    });
    expect(viewOf(renewed)).toMatchObject({
      name: "Anna Weber",
      unconfirmedName: null,
      status: "renewed",
    });
    expect(viewOf({ ...renewed, previous: [...previous].reverse() }).name).toBe("Anna Weber");
    const sameTime = [annaNamed, cert(anna, { name: "Anna Alt" })];
    expect(viewOf({ ...renewed, previous: sameTime }).name).toBe("Anna Weber");
    const unnamed = viewOf({ ...renewed, previous: [cert(anna)] });
    expect(unnamed).toMatchObject({ name: null, unconfirmedName: "Max Kaya", status: "renewed" });
  });
});

describe("nameMember", () => {
  const view = viewOf(
    row(anna, { name: "Anna", role: "admin", certificate: cert(anna, { role: "admin" }) }),
  );

  it("signs the cleaned name for the same account, keys, company and role", () => {
    const named = nameMember(root.secretKey, view, "  Anna   Weber ", 50, 0);
    expect(named).toMatchObject({
      accountId: anna.id,
      xwingPublicKey: anna.xwing,
      edPublicKey: anna.ed,
      companyId: company,
      role: "admin",
      name: "Anna Weber",
      issuedAt: 50,
    });
    expect(named && isCertified(root.publicKey, named)).toBe(true);
  });

  it("issues later than the certificate it replaces and than every one seen", () => {
    expect(nameMember(root.secretKey, view, "Anna", 3, 0)?.issuedAt).toBe(11);
    expect(nameMember(root.secretKey, view, "Anna", 3, 40)?.issuedAt).toBe(41);
    expect(nameMember(root.secretKey, view, "Anna", 41, 40)?.issuedAt).toBe(41);
  });

  it("changes a signed name the same way", () => {
    const before = viewOf(row(anna, { certificate: annaNamed }));
    expect(nameMember(root.secretKey, before, "Anna Kaya", 50, 10)?.name).toBe("Anna Kaya");
  });

  it("signs nothing for a name that cannot be one", () => {
    for (const name of ["", "   ", "Anna‮", "An​na", "a".repeat(65)])
      expect(nameMember(root.secretKey, view, name, 50, 0)).toBeUndefined();
  });

  it("signs nothing for a member the root does not confirm, or who left", () => {
    expect(nameMember(root.secretKey, viewOf(row(anna)), "Anna", 50, 0)).toBeUndefined();
    expect(
      nameMember(root.secretKey, { ...view, status: "former" }, "Anna", 50, 0),
    ).toBeUndefined();
    const { certificate: _, ...bare } = view;
    expect(nameMember(root.secretKey, bare, "Anna", 50, 0)).toBeUndefined();
    expect(nameMember(root.secretKey, { ...view, leftAt: 1 }, "Anna", 50, 0)).toBeUndefined();
    expect(nameMember(root.secretKey, { ...view, leftAt: null }, "Anna", 50, 0)).toBeDefined();
  });
});

describe("isNameTaken", () => {
  const views = checkMembers(root.publicKey, [
    row(anna, { certificate: annaNamed }),
    row(max, { name: "Max Kaya", certificate: cert(max) }),
  ]);

  it("finds a name another member has signed, however it is written", () => {
    expect(isNameTaken(views, max.id, "Anna Weber")).toBe(true);
    expect(isNameTaken(views, max.id, "anna  WEBER")).toBe(true);
    expect(isNameTaken(views, max.id, "Anna Kaya")).toBe(false);
  });

  it("lets a member keep its own name, and ignores names nobody signed", () => {
    expect(isNameTaken(views, anna.id, "Anna Weber")).toBe(false);
    expect(isNameTaken(views, anna.id, "Max Kaya")).toBe(false);
  });

  it("frees the name of whoever left the company", () => {
    const left = views.map((v) => ({ ...v, leftAt: 1 }));
    expect(isNameTaken(left, max.id, "Anna Weber")).toBe(false);
  });
});

describe("certificates issued anew keep the signed name", () => {
  it("with a new role", () => {
    const { certificate } = changeRole(root.secretKey, annaNamed, "admin", () => 50_000);
    expect(certificate).toMatchObject({ name: "Anna Weber", role: "admin" });
    expect(isCertified(root.publicKey, certificate)).toBe(true);
    expect(changeRole(root.secretKey, cert(anna), "admin").certificate.name).toBeUndefined();
  });

  it("under a new company root", () => {
    const views = checkMembers(root.publicKey, [
      row(anna, { name: "Max Kaya", certificate: annaNamed }),
      row(max, { name: "Anna Weber", certificate: cert(max) }),
    ]);
    const rotation = rotateRoot({
      rootSecretKey: root.secretKey,
      companyId: company,
      views,
      policy: standardPolicy(company),
      now: 100,
      seen: {},
      newRootSecretKey: new Uint8Array(32).fill(9),
    });
    expect(rotation.certificates.map((c) => c.name)).toEqual(["Anna Weber", undefined]);
    const next = ed25519KeyPair(new Uint8Array(32).fill(9)).publicKey;
    for (const c of rotation.certificates) expect(isCertified(next, c)).toBe(true);
  });

  it("for a renewed bundle, from the earlier certificate and never from the server", () => {
    const fresh = person(0x21);
    const view = viewOf(
      row(anna, {
        name: "Max Kaya",
        xwingPublicKey: fresh.xwing,
        edPublicKey: fresh.ed,
        previous: [annaNamed],
      }),
    );
    const renewed = certifyRenewed(root.secretKey, view, company, 50, 0);
    expect(renewed).toMatchObject({ name: "Anna Weber", xwingPublicKey: fresh.xwing });
    expect(renewed && isCertified(root.publicKey, renewed)).toBe(true);
    const unnamed = viewOf(
      row(anna, {
        name: "Max Kaya",
        xwingPublicKey: fresh.xwing,
        edPublicKey: fresh.ed,
        previous: [cert(anna)],
      }),
    );
    expect(certifyRenewed(root.secretKey, unnamed, company, 50, 0)?.name).toBeUndefined();
  });
});

describe("a member's first certificate", () => {
  const jonas: Certifier = {
    accountKey: new Uint8Array(32).fill(0x11),
    accountId: new Uint8Array(16).fill(0xa1),
    companyId: company,
    rootSecretKey: root.secretKey,
    certified: {},
  };
  const bundle = { accountId: anna.id, xwingPublicKey: anna.xwing, edPublicKey: anna.ed };
  const invitation = newInvitation(jonas.accountKey, jonas.accountId);
  const pending = {
    ...bundle,
    invitation: {
      id: invitation.id,
      sealedSecret: invitation.sealedSecret,
      mac: invitationMac(invitation.secret, invitation.id, bundle),
    },
  };
  const id = encodeBytes(invitation.id);

  it("signs the name the inviter remembered for the invitation, cleaned", () => {
    const made = certifyInvited({ ...jonas, names: { [id]: " Anna  Weber" } }, pending);
    expect(made.ok && made.value.name).toBe("Anna Weber");
    expect(made.ok && isCertified(root.publicKey, made.value)).toBe(true);
  });

  it("signs no name for an invitation without one, or with one that cannot be a name", () => {
    for (const names of [undefined, {}, { other: "Max" }, { [id]: "" }, { [id]: "Anna‮" }]) {
      const made = certifyInvited({ ...jonas, ...(names ? { names } : {}) }, pending);
      expect(made.ok && "name" in made.value).toBe(false);
      expect(made.ok && isCertified(root.publicKey, made.value)).toBe(true);
    }
  });

  const enrolled = viewOf(row(anna, { name: "Anna vom Anmeldedienst", oidc: true }));

  it("signs the name the owner or admin gave an enrolled account, not the provider's", () => {
    const made = certifyEnrolled(root.secretKey, enrolled, company, 50, " Anna  Weber ");
    expect(made).toMatchObject({ name: "Anna Weber", role: "member", issuedAt: 50 });
    expect(made && isCertified(root.publicKey, made)).toBe(true);
    expect(certifyEnrolled(root.secretKey, enrolled, company, 50)).toBeDefined();
    expect(certifyEnrolled(root.secretKey, enrolled, company, 50)?.name).toBeUndefined();
  });

  it("certifies no enrolled account under a name that cannot be one", () => {
    expect(certifyEnrolled(root.secretKey, enrolled, company, 50, "Anna‮")).toBeUndefined();
    expect(certifyEnrolled(root.secretKey, enrolled, company, 50, "")).toBeUndefined();
  });
});

describe("the name on the wire and in the account state", () => {
  it("goes over the wire and back with the certificate, and stays away in v1", () => {
    const back = CertificateWire.parse(JSON.parse(JSON.stringify(toWire(annaNamed))));
    expect(back).toEqual(annaNamed);
    expect(isCertified(root.publicKey, back)).toBe(true);
    const old = CertificateWire.parse(JSON.parse(JSON.stringify(toWire(cert(anna)))));
    expect("name" in old).toBe(false);
  });

  it("is refused on the wire when empty or too long", () => {
    const wire = toWire(annaNamed);
    expect(CertificateWire.safeParse({ ...wire, name: "" }).success).toBe(false);
    expect(CertificateWire.safeParse({ ...wire, name: "a".repeat(64) }).success).toBe(true);
    expect(CertificateWire.safeParse({ ...wire, name: "a".repeat(65) }).success).toBe(false);
    expect(CertificateWire.safeParse({ ...wire, name: 7 }).success).toBe(false);
  });

  it("merges the names remembered for invitations from both devices, the own one first", () => {
    const fingerprint = new Uint8Array(32).fill(1);
    const mine = { ...emptyState(fingerprint), invitationNames: { a: "Anna", b: "Ben" } };
    const theirs = { ...emptyState(fingerprint), invitationNames: { b: "Bea", c: "Cem" } };
    const merged = mergeStates(mine, theirs);
    expect(merged.ok && merged.value.invitationNames).toEqual({ a: "Anna", b: "Ben", c: "Cem" });
    expect(emptyState(fingerprint).invitationNames).toEqual({});
  });
});
