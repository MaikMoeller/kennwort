// #315: two owners give the same member a role at almost the same time. The server keeps the later
// certificate: every device that saw it would take an earlier one for played back (P-07, #247)
import { describe, expect, it } from "bun:test";
import {
  type Certificate,
  type CompanyRole,
  changeRole,
  checkMembers,
  encodeBytes,
  toWire,
} from "@kennwort/core";
import { type WeberWithAnna, weberWithAnna } from "../testing/recovery-setup.ts";
import { membersOf, rotationOf, sendRotation } from "../testing/root-setup.ts";

const NOW = Date.now();
const HOUR = 3_600_000;

/** An owner's client gives Anna a role: what it saw last, and what its clock says */
const give = (w: WeberWithAnna, seen: Certificate, role: CompanyRole, clock: number) =>
  changeRole(w.root, seen, role, () => clock);

const put = async (w: WeberWithAnna, { certificate, rootGrant }: ReturnType<typeof give>) => {
  const answer = await w.o.setup.request(`/api/members/${w.annaIdText}/role`, {
    method: "PUT",
    token: w.o.token,
    body: {
      certificate: toWire(certificate),
      ...(rootGrant ? { rootGrant: encodeBytes(rootGrant) } : {}),
    },
  });
  return { status: answer.status, body: await answer.json() };
};

const annaOf = async (w: WeberWithAnna) =>
  (await membersOf(w)).find((m) => encodeBytes(m.id) === w.annaIdText);

const stale = { status: 409, body: { error: "stale" } };

describe("PUT /api/members/:id/role by two owners at once (#315)", () => {
  it("keeps the later certificate and the root key that came with it", async () => {
    const w = await weberWithAnna();
    const first = give(w, w.annaCert, "admin", NOW);
    expect((await put(w, first)).status).toBe(200);
    // The other owner's list is from before, and their clock is an hour behind or the same
    for (const clock of [NOW - HOUR, NOW])
      expect(await put(w, give(w, w.annaCert, "member", clock))).toEqual(stale);
    const anna = await annaOf(w);
    expect([anna?.role, anna?.certificate]).toEqual(["admin", first.certificate]);
    const grant = await w.o.setup.request("/api/account/root-grant", { token: w.annaToken });
    expect(await grant.json()).toEqual({ rootGrant: encodeBytes(first.rootGrant as Uint8Array) });
    // Nobody who saw the first certificate stops trusting her
    const seen = { [w.annaIdText]: first.certificate.issuedAt };
    const views = checkMembers(w.o.company.rootPublicKey, await membersOf(w), seen);
    const view = views.find((v) => encodeBytes(v.accountId) === w.annaIdText);
    expect([view?.status, view?.role]).toEqual(["certified", "admin"]);
  });

  it("takes a role from an owner whose clock is behind, once they saw the newest", async () => {
    const w = await weberWithAnna();
    const first = give(w, w.annaCert, "admin", NOW);
    await put(w, first);
    expect((await put(w, give(w, first.certificate, "member", NOW - HOUR))).status).toBe(200);
    expect((await annaOf(w))?.role).toBe("member");
  });

  it("refuses a certificate of the root another owner replaced meanwhile, however late", async () => {
    const w = await weberWithAnna();
    const late = give(w, w.annaCert, "admin", NOW + HOUR);
    expect(await sendRotation(w, await rotationOf(w))).toBe(200);
    const before = await annaOf(w);
    expect(await put(w, late)).toEqual(stale);
    expect(await annaOf(w)).toEqual(before);
  });
});
