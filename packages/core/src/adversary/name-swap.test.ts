/**
 * #190: a server that swaps the names of two confirmed accounts, so that "share with Anna" wraps
 * the entry key to someone else in the company. The name a client shows comes from the certificate
 * the pinned root signed (F-06 v2); what the server says beside it never counts as a name.
 */
import { ed25519KeyPair, xwingKeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { type Certificate, certify } from "../membership/certificate.ts";
import { checkMembers, type MembersWire } from "../membership/members.ts";
import { nameMember } from "../membership/naming.ts";
import { encodeBytes } from "../sync/bytes.ts";

type Row = z.infer<typeof MembersWire>["members"][number];

const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const company = new Uint8Array(16).fill(0xc0);
const person = (seed: number) => ({
  id: new Uint8Array(16).fill(seed),
  xwing: xwingKeyPair(new Uint8Array(32).fill(seed)).publicKey,
  ed: ed25519KeyPair(new Uint8Array(32).fill(seed)).publicKey,
});
const anna = person(0x20);
const max = person(0x30);
const cert = (p: ReturnType<typeof person>, name?: string, issuedAt = 10): Certificate =>
  certify(root.secretKey, {
    accountId: p.id,
    xwingPublicKey: p.xwing,
    edPublicKey: p.ed,
    companyId: company,
    role: "member",
    issuedAt,
    ...(name === undefined ? {} : { name }),
  });
const row = (p: ReturnType<typeof person>, name: string | null, certificate: Certificate): Row => ({
  id: p.id,
  role: "member",
  name,
  xwingPublicKey: p.xwing,
  edPublicKey: p.ed,
  certificate,
  invitation: null,
});
const shown = (rows: Row[], seen: Record<string, number> = {}) =>
  checkMembers(root.publicKey, rows, seen).map((view) => ({
    account: encodeBytes(view.accountId),
    key: view.certificate ? encodeBytes(view.certificate.xwingPublicKey) : null,
    name: view.name,
    unconfirmed: view.unconfirmedName,
    status: view.status,
  }));

const annaCert = cert(anna, "Anna Weber");
const maxCert = cert(max, "Max Kaya");
const honest = [row(anna, "Anna Weber", annaCert), row(max, "Max Kaya", maxCert)];

describe("a server that swaps the names of two members (#190)", () => {
  it("changes nothing by swapping the names it lists: the signed names stay with their keys", () => {
    const lying = [row(anna, "Max Kaya", annaCert), row(max, "Anna Weber", maxCert)];
    expect(shown(lying)).toEqual(shown(honest));
    expect(shown(lying)).toEqual([
      {
        account: encodeBytes(anna.id),
        key: encodeBytes(anna.xwing),
        name: "Anna Weber",
        unconfirmed: null,
        status: "certified",
      },
      {
        account: encodeBytes(max.id),
        key: encodeBytes(max.xwing),
        name: "Max Kaya",
        unconfirmed: null,
        status: "certified",
      },
    ]);
  });

  it("gets both accounts called invalid by swapping the names inside the certificates", () => {
    const lying = [
      row(anna, "Max Kaya", { ...annaCert, name: "Max Kaya" }),
      row(max, "Anna Weber", { ...maxCert, name: "Anna Weber" }),
    ];
    for (const view of shown(lying))
      expect(view).toMatchObject({ name: null, unconfirmed: null, key: null, status: "invalid" });
  });

  it("gets nowhere by handing each account the other's certificate", () => {
    const lying = [row(anna, "Max Kaya", maxCert), row(max, "Anna Weber", annaCert)];
    for (const view of shown(lying)) expect(view).toMatchObject({ name: null, status: "invalid" });
    // nor by moving the keys along with it: the certificate names the account
    const moved = [
      { ...row(anna, "Max Kaya", maxCert), xwingPublicKey: max.xwing, edPublicKey: max.ed },
      { ...row(max, "Anna Weber", annaCert), xwingPublicKey: anna.xwing, edPublicKey: anna.ed },
    ];
    for (const view of shown(moved)) expect(view).toMatchObject({ name: null, status: "invalid" });
  });

  it("shows a name it only claims as unconfirmed: certificates without a name sign none", () => {
    const old = [row(anna, "Anna Weber", cert(anna)), row(max, "Max Kaya", cert(max))];
    const swapped = [row(anna, "Max Kaya", cert(anna)), row(max, "Anna Weber", cert(max))];
    expect(shown(old).map((v) => [v.name, v.unconfirmed, v.status])).toEqual([
      [null, "Anna Weber", "certified"],
      [null, "Max Kaya", "certified"],
    ]);
    // The swap shows, but marked: no client presents these as the names of the keys
    expect(shown(swapped).map((v) => [v.name, v.unconfirmed])).toEqual([
      [null, "Max Kaya"],
      [null, "Anna Weber"],
    ]);
  });

  it("cannot go back to the certificate without a name once the client saw the named one", () => {
    const before = cert(anna, undefined, 5);
    const seen = { [encodeBytes(anna.id)]: annaCert.issuedAt };
    expect(shown([row(anna, "Max Kaya", before)], seen)).toEqual([
      {
        account: encodeBytes(anna.id),
        key: null,
        name: null,
        unconfirmed: null,
        status: "invalid",
      },
    ]);
  });

  it("cannot play back the name an owner or admin changed", () => {
    const [view] = checkMembers(root.publicKey, [row(anna, null, annaCert)]);
    if (!view) throw new Error("Anna is listed");
    const renamed = nameMember(root.secretKey, view, "Anna Kaya", 20, annaCert.issuedAt);
    if (!renamed) throw new Error("a certified member can be named");
    const seen = { [encodeBytes(anna.id)]: renamed.issuedAt };
    expect(shown([row(anna, null, renamed)], seen)[0]?.name).toBe("Anna Kaya");
    expect(shown([row(anna, null, annaCert)], seen)[0]).toMatchObject({
      name: null,
      status: "invalid",
    });
  });

  it("slips no invisible or direction-changing character into a name it claims", () => {
    for (const name of ["Max Kaya‮", "Anna​ Weber", "⁦Anna Weber⁩", "A\nB"])
      expect(shown([row(anna, name, cert(anna))])[0]).toMatchObject({
        name: null,
        unconfirmed: null,
      });
  });
});
