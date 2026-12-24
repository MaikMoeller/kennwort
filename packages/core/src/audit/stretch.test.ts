// #184: the page „Protokoll“ loads the log in pages, newest first, and checks the chain itself
import { describe, expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import { anna, jonas } from "../sync/test/fixtures.ts";
import {
  AUDIT_GENESIS,
  type AuditEvent,
  type AuditFields,
  chainAudit,
  firstReplay,
  signAudit,
  verifyAuditPart,
} from "./chain.ts";
import {
  type AuditStretch,
  addNewer,
  addOlder,
  compareSeen,
  emptyStretch,
  headOf,
  isWhole,
} from "./stretch.ts";

const company = "weber";
const ids = { jonas: encodeBytes(jonas.id), anna: encodeBytes(anna.id) };
const check = {
  companyId: company,
  publicKeysOf: (actor: string) => (actor === ids.jonas ? [jonas.ed.publicKey] : []),
  currentOf: (actor: string) =>
    actor === ids.jonas ? { key: jonas.ed.publicKey, since: Number.NEGATIVE_INFINITY } : undefined,
};

const chain = (list: Omit<AuditFields, "seq">[]) => {
  const out: AuditEvent[] = [];
  for (const [seq, fields] of list.entries())
    out.push(chainAudit(out.at(-1)?.hash ?? AUDIT_GENESIS, { ...fields, seq }));
  return out;
};
const plain = (subject: string, time = 1): Omit<AuditFields, "seq"> => ({
  companyId: company,
  time,
  actor: ids.jonas,
  action: "vault-created",
  subject,
  signature: new Uint8Array(),
});
const signed = (subject: string, by = jonas, actor = ids.jonas): Omit<AuditFields, "seq"> => {
  const event = { companyId: company, actor, action: "export" as const, subject };
  return { ...event, time: 1, signature: signAudit(by.ed.secretKey, event) };
};

/** Ten events; the fourth and the ninth are signed exports */
const fields = Array.from({ length: 10 }, (_, i) =>
  i === 3 || i === 8 ? signed(`export-${i}`) : plain(`vault-${i}`),
);
const log = chain(fields);
/** What the page does: the newest three, then three more each time */
const load = (events: AuditEvent[], size = 3): AuditStretch =>
  Array.from({ length: Math.ceil(events.length / size) }).reduce<AuditStretch>(
    (stretch, _, page) =>
      addOlder(
        stretch,
        events.slice(Math.max(0, events.length - (page + 1) * size), events.length - page * size),
        check,
      ),
    emptyStretch,
  );

describe("the log checked page by page", () => {
  it("checks the newest page on its own and says how far it goes", () => {
    const newest = addOlder(emptyStretch, log.slice(7), check);
    expect(newest).toEqual({
      events: log.slice(7),
      unchecked: [],
      checked: { from: 7, to: 9 },
    });
    expect(isWhole(newest)).toBe(false);
  });

  it("joins older pages down to the first event", () => {
    const whole = load(log);
    expect(whole).toEqual({ events: log, unchecked: [], checked: { from: 0, to: 9 } });
    expect(isWhole(whole)).toBe(true);
    expect(isWhole(emptyStretch)).toBe(false);
    // Checked down to the first event, and then a newer line did not hold
    expect(isWhole({ ...whole, problem: { problem: "changed", seq: 10 } })).toBe(false);
  });

  it("joins newer events, and none at all changes nothing", () => {
    const some = addOlder(emptyStretch, log.slice(0, 6), check);
    expect(addNewer(some, [], check)).toEqual(some);
    expect(addNewer(some, log.slice(6), check)).toEqual({
      events: log,
      unchecked: [],
      checked: { from: 0, to: 9 },
    });
    // The first event of a log that was empty before
    expect(addNewer(emptyStretch, log.slice(0, 1), check).checked).toEqual({ from: 0, to: 0 });
  });

  it("takes an empty log as nothing checked and nothing wrong", () => {
    expect(addOlder(emptyStretch, [], check)).toEqual({ events: [], unchecked: [] });
  });

  it("attack: finds a line left out inside a page", () => {
    const without = log.filter((e) => e.seq !== 5);
    const found = load(without);
    expect(found.problem).toEqual({ problem: "gap", seq: 5 });
    // The lines still show, and the part checked before stays named as checked
    expect(found.events).toEqual(without);
    expect(found.checked).toEqual({ from: 7, to: 9 });
  });

  it("attack: finds a line left out exactly between two pages, older and newer", () => {
    const newest = addOlder(emptyStretch, log.slice(7), check);
    expect(addOlder(newest, log.slice(3, 6), check).problem).toEqual({ problem: "gap", seq: 6 });
    const oldest = addOlder(emptyStretch, log.slice(0, 5), check);
    expect(addNewer(oldest, log.slice(6), check).problem).toEqual({ problem: "gap", seq: 5 });
  });

  it("attack: finds an end served before the first event", () => {
    const newest = addOlder(emptyStretch, log.slice(7), check);
    const ended = addOlder(newest, [], check);
    expect(ended.problem).toEqual({ problem: "gap", seq: 6 });
    expect(ended.events).toEqual(newest.events);
  });

  it("takes an empty page after the first event as the end it is", () => {
    const whole = load(log);
    expect(addOlder(whole, [], check)).toEqual(whole);
  });

  it("attack: finds pages of two chains put together, the numbers fixed", () => {
    const other = chain(fields.map((f, i) => (i === 2 ? plain("vault-x") : f)));
    const newest = addOlder(emptyStretch, log.slice(6), check);
    expect(addOlder(newest, other.slice(3, 6), check).problem).toEqual({
      problem: "broken-chain",
      seq: 6,
    });
    const oldest = addOlder(emptyStretch, other.slice(0, 6), check);
    expect(addNewer(oldest, log.slice(6), check).problem).toEqual({
      problem: "broken-chain",
      seq: 6,
    });
  });

  it("attack: finds a changed line and a first event that hangs on another", () => {
    const changed = log.map((e) => (e.seq === 4 ? { ...e, subject: "other" } : e));
    expect(load(changed).problem).toEqual({ problem: "changed", seq: 4 });
    const [first] = log as [AuditEvent];
    const hung = chainAudit(new Uint8Array(32).fill(7), first);
    expect(addOlder(emptyStretch, [hung], check).problem).toEqual({
      problem: "broken-chain",
      seq: 0,
    });
  });

  it("attack: finds a signed event played again on another page, at its later place", () => {
    const again = chain([...fields, signed("export-3")]);
    expect(load(again).problem).toEqual({ problem: "replayed", seq: 10 });
    const oldest = addOlder(emptyStretch, again.slice(0, 5), check);
    expect(addNewer(oldest, again.slice(5), check).problem).toEqual({
      problem: "replayed",
      seq: 10,
    });
    expect(firstReplay(log)).toBeUndefined();
    // The server's own events may repeat
    expect(firstReplay(chain([plain("same"), plain("same")]))).toBeUndefined();
  });

  it("checks nothing more after a problem, but keeps the lines and the first problem", () => {
    const changed = log.map((e) => (e.seq === 8 || e.seq === 1 ? { ...e, time: 99 } : e));
    const found = load(changed);
    expect(found.problem).toEqual({ problem: "changed", seq: 8 });
    expect(found.checked).toBeUndefined();
    expect(found.events).toEqual(changed);
    const more = addNewer(addOlder(emptyStretch, changed.slice(7, 9), check), log.slice(9), check);
    expect(more.problem).toEqual({ problem: "changed", seq: 8 });
    expect(more.events.map((e) => e.seq)).toEqual([7, 8, 9]);
  });

  it("drops lines a page repeats, so a server cannot keep a client loading", () => {
    const newest = addOlder(emptyStretch, log.slice(7), check);
    const repeated = addOlder(newest, log.slice(7), check);
    expect(repeated.events).toEqual(newest.events);
    expect(repeated.problem).toEqual({ problem: "gap", seq: 6 });
    const newer = addNewer(newest, log.slice(8), check);
    expect(newer).toEqual(newest);
  });
});

describe("signatures nobody can check", () => {
  const byAnna = chain([plain("a"), signed("export-a", anna, ids.anna), plain("b"), plain("c")]);

  it("names the line of an account without a confirmed key once, and goes on", () => {
    const stretch = addOlder(
      addOlder(emptyStretch, byAnna.slice(1), check),
      byAnna.slice(0, 1),
      check,
    );
    expect(stretch.unchecked).toEqual([1]);
    expect(stretch.problem).toBeUndefined();
    expect(stretch.checked).toEqual({ from: 0, to: 3 });
    const newer = addNewer(
      addOlder(emptyStretch, byAnna.slice(0, 2), check),
      byAnna.slice(2),
      check,
    );
    expect(newer.unchecked).toEqual([1]);
  });

  it("still finds a wrong signature of an account whose keys are confirmed", () => {
    const forged = chain([signed("export-f", anna, ids.jonas)]);
    expect(addOlder(emptyStretch, forged, check).problem).toEqual({
      problem: "bad-signature",
      seq: 0,
    });
  });

  it("checks no lines as fine", () => {
    expect(verifyAuditPart([], check)).toEqual({ unchecked: [] });
  });
});

describe("the head this account saw before", () => {
  const seenAt = (length: number) => headOf({ ...emptyStretch, events: log.slice(0, length) });
  const newest = addOlder(emptyStretch, log.slice(6), check);

  it("is the number of events and the last hash; none of an empty or a broken log", () => {
    expect(headOf(newest)).toEqual({ length: 10, hash: log[9]?.hash });
    expect(headOf(emptyStretch)).toBeUndefined();
    expect(headOf({ ...newest, problem: { problem: "gap", seq: 1 } })).toBeUndefined();
  });

  it("joins once the event it names is loaded", () => {
    expect(compareSeen(newest, undefined)).toEqual({ reached: true });
    expect(compareSeen(newest, seenAt(6))).toEqual({ reached: false });
    expect(compareSeen(newest, seenAt(7))).toEqual({ reached: true });
    expect(compareSeen(newest, seenAt(10))).toEqual({ reached: true });
  });

  it("attack: finds an end cut off, down to an empty log", () => {
    const cut = addOlder(emptyStretch, log.slice(0, 9), check);
    expect(compareSeen(cut, seenAt(10))).toEqual({
      reached: true,
      problem: { problem: "truncated", seq: 9 },
    });
    expect(compareSeen(emptyStretch, seenAt(1))).toEqual({
      reached: true,
      problem: { problem: "truncated", seq: 0 },
    });
  });

  it("attack: finds a chain computed anew", () => {
    const other = chain(fields.map((f, i) => (i === 2 ? plain("vault-x") : f)));
    const loaded = addOlder(emptyStretch, other.slice(6), check);
    expect(compareSeen(loaded, seenAt(8))).toEqual({
      reached: true,
      problem: { problem: "forked", seq: 7 },
    });
  });

  it("attack: a head that does not fit hides no changed line on an older page", () => {
    const changed = log.map((e) => (e.seq === 2 ? { ...e, time: 99 } : e));
    const longer = { length: 20, hash: AUDIT_GENESIS };
    const stretch = load(changed);
    expect(stretch.problem).toEqual({ problem: "changed", seq: 2 });
    expect(compareSeen(stretch, longer)).toEqual({
      reached: true,
      problem: { problem: "truncated", seq: 10 },
    });
    expect(compareSeen(stretch, { length: 8, hash: AUDIT_GENESIS }).problem).toEqual({
      problem: "forked",
      seq: 7,
    });
  });

  it("goes by the numbers in a broken log: a line left out is the chain's problem", () => {
    const without = addOlder(
      emptyStretch,
      log.slice(5).filter((e) => e.seq !== 7),
      check,
    );
    expect(without.problem).toEqual({ problem: "gap", seq: 7 });
    expect(compareSeen(without, seenAt(8))).toEqual({ reached: true });
    expect(compareSeen(without, seenAt(6))).toEqual({ reached: true });
    expect(compareSeen(without, seenAt(5))).toEqual({ reached: false });
  });
});
