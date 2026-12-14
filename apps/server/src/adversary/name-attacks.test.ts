// #190 on the wire, as in the ETH study's malicious server: the real server behind a fetch that
// lies, and the check of packages/core that every client runs on its answer. Jonas, the owner,
// signed the names of Weber Haustechnik into the certificates (F-06 v2); the server then swaps the
// names of two confirmed accounts, so that "share with Anna" would wrap to Jonas's keys.
import { afterAll, describe, expect, it } from "bun:test";
import {
  certify,
  checkMembers,
  encodeBytes,
  MembersWire,
  type MemberView,
  toWire,
} from "@kennwort/core";
import { lyingFetch, type Rewrite } from "@kennwort/core/adversary";
import { weberWithAnna } from "../testing/recovery-setup.ts";

const w = await weberWithAnna();
const jonasId = encodeBytes(w.o.owner.accountId);
// What Anna's device saw of each account before any name was signed
const before = { [jonasId]: w.o.company.certificate.issuedAt, [w.annaIdText]: w.annaCert.issuedAt };

const name = async (id: string, current: typeof w.annaCert, signed: string) => {
  const { signature: _, ...unsigned } = current;
  const certificate = certify(w.root, {
    ...unsigned,
    name: signed,
    issuedAt: current.issuedAt + 1,
  });
  const answer = await w.o.setup.request(`/api/members/${id}/name`, {
    method: "PUT",
    token: w.o.token,
    body: toWire(certificate),
  });
  expect(answer.status).toBe(200);
  return certificate;
};

const server = Bun.serve({
  port: 0,
  fetch: (request) => w.o.setup.app.fetch(request, { address: "192.0.2.1" }),
});
afterAll(() => server.stop(true));
type Row = Record<string, unknown> & { id: string; name: string | null; certificate: unknown };
type Listed = { members: Row[] };

/** Anna's client loads the member list through the lying server and checks it under her root */
const annaSees = async (lie: (rows: Row[]) => Row[], seen: Record<string, number> = {}) => {
  const rewrite: Rewrite = (_url, _method, body) => ({ members: lie((body as Listed).members) });
  const answer = await lyingFetch(fetch, rewrite)(`http://localhost:${server.port}/api/members`, {
    headers: { authorization: `Bearer ${w.annaToken}` },
  });
  const views = checkMembers(
    w.o.company.rootPublicKey,
    MembersWire.parse(await answer.json()).members,
    seen,
  );
  const by = (id: string) => views.find((v) => encodeBytes(v.accountId) === id) as MemberView;
  return { jonas: by(jonasId), anna: by(w.annaIdText) };
};
const honest = (rows: Row[]) => rows;
/** The certificate each account had before its name was signed */
const old = (row: Row) =>
  row.id === jonasId ? toWire(w.o.company.certificate) : toWire(w.annaCert);
const swap = <K extends keyof Row>(rows: Row[], field: K) => {
  const [a, b] = [rows.find((r) => r.id === jonasId), rows.find((r) => r.id === w.annaIdText)];
  if (!a || !b) throw new Error("both are listed");
  return rows.map((r) =>
    r === a ? { ...a, [field]: b[field] } : r === b ? { ...b, [field]: a[field] } : r,
  );
};
/** What a share to this person would be wrapped to, with the name the dialog shows for it */
const target = (view: MemberView) => ({
  name: view.name,
  unconfirmed: view.unconfirmedName ?? null,
  key: view.certificate ? encodeBytes(view.certificate.xwingPublicKey) : null,
});
const jonasKey = encodeBytes(w.o.owner.keyBlock.xwing.publicKey);
const annaKey = encodeBytes(w.anna.upload.xwingPublicKey);

// Asked before any name is signed; the describe blocks below only compare
const unsignedHonest = await annaSees(honest);
const unsignedSwapped = await annaSees((rows) => swap(rows, "name"));
const jonasCert = await name(jonasId, w.o.company.certificate, "Jonas Weber");
const annaCert = await name(w.annaIdText, w.annaCert, "Anna Weber");
const seen = { [jonasId]: jonasCert.issuedAt, [w.annaIdText]: annaCert.issuedAt };

describe("before names are signed, the server's names are only its word (#190)", () => {
  it("shows them as unconfirmed, also when it swaps them", () => {
    expect(target(unsignedHonest.anna)).toEqual({ name: null, unconfirmed: "Anna", key: annaKey });
    expect(target(unsignedHonest.jonas)).toEqual({ name: null, unconfirmed: null, key: jonasKey });
    // The swap shows, but marked as unconfirmed: no client presents it as the name of the key
    expect(target(unsignedSwapped.jonas)).toEqual({
      name: null,
      unconfirmed: "Anna",
      key: jonasKey,
    });
    expect(unsignedSwapped.jonas.status).toBe("certified");
  });
});

describe("the server swaps the names of two members whose names are signed (#190)", () => {
  it("the honest list shows each signed name with its own key", async () => {
    const told = await annaSees(honest);
    expect(target(told.jonas)).toEqual({ name: "Jonas Weber", unconfirmed: null, key: jonasKey });
    expect(target(told.anna)).toEqual({ name: "Anna Weber", unconfirmed: null, key: annaKey });
  });

  it("swapping the names it lists changes nothing the client shows", async () => {
    const lied = await annaSees((rows) => swap(rows, "name"));
    expect(target(lied.jonas)).toEqual({ name: "Jonas Weber", unconfirmed: null, key: jonasKey });
    expect(target(lied.anna)).toEqual({ name: "Anna Weber", unconfirmed: null, key: annaKey });
  });

  it("swapping the names inside the certificates leaves no key to wrap to", async () => {
    const lied = await annaSees((rows) => {
      const names = new Map(rows.map((r) => [r.id, (r.certificate as { name?: string }).name]));
      return rows.map((r) => ({
        ...r,
        certificate: {
          ...(r.certificate as object),
          name: names.get(r.id === jonasId ? w.annaIdText : jonasId),
        },
      }));
    });
    for (const view of [lied.jonas, lied.anna]) {
      expect(view.status).toBe("invalid");
      expect(target(view)).toEqual({ name: null, unconfirmed: null, key: null });
    }
  });

  it("swapping the certificates, with or without the keys, leaves none either", async () => {
    const certificates = await annaSees((rows) => swap(rows, "certificate"));
    const withKeys = await annaSees((rows) =>
      swap(swap(swap(rows, "certificate"), "xwingPublicKey"), "edPublicKey"),
    );
    for (const view of [certificates.jonas, certificates.anna, withKeys.jonas, withKeys.anna]) {
      expect(view.status).toBe("invalid");
      expect(target(view)).toEqual({ name: null, unconfirmed: null, key: null });
    }
  });

  it("playing back the certificates from before, with swapped names, counts for nothing", async () => {
    const old = new Map([
      [jonasId, toWire(w.o.company.certificate)],
      [w.annaIdText, toWire(w.annaCert)],
    ]);
    const lie = (rows: Row[]) =>
      swap(
        rows.map((r) => ({ ...r, certificate: old.get(r.id) ?? r.certificate })),
        "name",
      );
    // A device that saw the signed names: the older certificates are a rollback
    const lied = await annaSees(lie, seen);
    for (const view of [lied.jonas, lied.anna]) {
      expect(view.status).toBe("invalid");
      expect(target(view)).toEqual({ name: null, unconfirmed: null, key: null });
    }
    // A device that never saw them gets no name it could take for signed (rest risk of P-07)
    const fresh = await annaSees(lie, before);
    expect(target(fresh.jonas)).toEqual({ name: null, unconfirmed: "Anna", key: jonasKey });
    expect(target(fresh.anna).name).toBeNull();
  });

  it("a hidden or direction-changing character in a name it lists shows nothing", async () => {
    const lied = await annaSees(
      (rows) =>
        rows.map((r) => ({
          ...r,
          name: "Anna Weber‮",
          certificate: old(r),
        })),
      before,
    );
    expect(target(lied.jonas)).toEqual({ name: null, unconfirmed: null, key: jonasKey });
  });
});
