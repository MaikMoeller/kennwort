import { ed25519KeyPair, signRootChange, xwingKeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import { type Certificate, certify } from "./certificate.ts";
import { earlierRoots, withEarlierCertificates } from "./earlier-roots.ts";
import { checkMembers } from "./members.ts";
import { CLOCK_SKEW_SECONDS } from "./verify-log.ts";

// Weber Haustechnik (#184): Petra became an admin after the root changed, so her account state knows
// no replaced root. The change itself names it, and the root Petra confirmed signed that change
const key = (byte: number) => ed25519KeyPair(new Uint8Array(32).fill(byte));
const [first, second, third, leavers] = [key(1), key(2), key(3), key(9)];
const company = new Uint8Array(16).fill(0xc0);
const companyId = encodeBytes(company);
const change = (from = first, to = second, time = 50, at = company) =>
  signRootChange(from.secretKey, to.secretKey, at, time);
const rootsOf = (root: typeof first, changes: ReturnType<typeof change>[] | undefined) =>
  earlierRoots(root.publicKey, companyId, changes);

describe("the roots before the confirmed one (earlierRoots)", () => {
  it("are those whose change the confirmed root signed, step by step, served in any order", () => {
    expect(rootsOf(second, [change()])).toEqual([{ publicKey: first.publicKey, until: 50 }]);
    expect(rootsOf(third, [change(), change(second, third, 80)])).toEqual([
      { publicKey: second.publicKey, until: 80 },
      { publicKey: first.publicKey, until: 50 },
    ]);
    expect(rootsOf(first, [change()])).toEqual([]);
    expect(rootsOf(first, undefined)).toEqual([]);
  });

  it("attack: count for no other company and not without both signatures", () => {
    expect(rootsOf(second, [change(first, second, 50, new Uint8Array(16).fill(1))])).toEqual([]);
    const real = change();
    expect(rootsOf(second, [{ ...real, newSignature: real.oldSignature }])).toEqual([]);
    // Someone who left cannot name their own key as the root before
    const own = change(leavers, leavers);
    expect(rootsOf(second, [{ ...own, newRootPublicKey: second.publicKey }])).toEqual([]);
  });

  it("attack: a root kept by someone who left buys no time by a later change into it", () => {
    expect(rootsOf(third, [change(second, third, 80), change(leavers, second, 900)])).toEqual([
      { publicKey: second.publicKey, until: 80 },
      { publicKey: leavers.publicKey, until: 80 },
    ]);
  });

  it("attack: end with changes that go round in a circle", () => {
    expect(rootsOf(first, [change(second, first), change(first, second)])).toHaveLength(2);
  });
});

const person = (seed: number) => ({
  id: new Uint8Array(16).fill(seed),
  xwing: xwingKeyPair(new Uint8Array(32).fill(seed)).publicKey,
  ed: key(seed).publicKey,
});
const anna = person(0x20);
const sandra = person(0x40);
type Person = ReturnType<typeof person>;
const cert = (p: Person, root: typeof first, issuedAt: number): Certificate =>
  certify(root.secretKey, {
    accountId: p.id,
    xwingPublicKey: p.xwing,
    edPublicKey: p.ed,
    companyId: company,
    role: "admin",
    issuedAt,
  });
const row = (p: Person, certificate: Certificate | null, previous?: Certificate[]) => ({
  id: p.id,
  role: "admin" as const,
  name: null,
  xwingPublicKey: p.xwing,
  edPublicKey: p.ed,
  certificate,
  invitation: null,
  ...(previous ? { previous } : {}),
});
const roots = [
  { publicKey: first.publicKey, until: 50 },
  { publicKey: third.publicKey, until: 20 },
];
const earlier = (rows: ReturnType<typeof row>[], seen: Record<string, number> = {}) =>
  withEarlierCertificates(checkMembers(second.publicKey, rows, seen), rows, roots, seen).map(
    (view) => view.earlier,
  );

describe("certificates under those roots (withEarlierCertificates)", () => {
  it("stand beside the view, which trusts nobody more than before", () => {
    const rows = [
      row(anna, cert(anna, second, 60), [cert(anna, first, 10)]),
      row(sandra, cert(sandra, first, 20)),
      row(sandra, null),
    ];
    const views = checkMembers(second.publicKey, rows);
    const all = withEarlierCertificates(views, rows, roots, {});
    expect(all.map(({ earlier: _, ...view }) => view)).toEqual(views);
    expect(all.map((view) => view.earlier)).toEqual([
      [cert(anna, first, 10)],
      [cert(sandra, first, 20)],
      [],
    ]);
  });

  it("attack: count only for the account they name, by a proven root and from before its change", () => {
    const late = 50 + CLOCK_SKEW_SECONDS;
    const rows = [
      row(anna, cert(anna, second, 900), [
        cert(sandra, first, 10),
        cert(anna, leavers, 10),
        cert(anna, first, late),
        cert(anna, first, late - 1),
      ]),
    ];
    expect(earlier(rows)).toEqual([[cert(anna, first, late - 1)]]);
  });

  it("attack: count for nothing when the server hides the newer certificate this account saw", () => {
    const rows = [row(anna, null, [cert(anna, first, 10)])];
    const id = encodeBytes(anna.id);
    expect(earlier(rows, { [id]: 11 })).toEqual([[]]);
    expect(earlier(rows, { [id]: 10 })).toEqual([[cert(anna, first, 10)]]);
    // An older one beside the newest it saw is history
    const two = [cert(anna, third, 5), cert(anna, first, 10)];
    expect(earlier([row(anna, null, two)], { [id]: 10 })).toEqual([two]);
    // Beside a current certificate that checks out they count, however old
    const both = [row(anna, cert(anna, second, 60), [cert(anna, first, 10)])];
    expect(earlier(both, { [id]: 60 })).toEqual([[cert(anna, first, 10)]]);
  });
});
