// P-20, P-12: who renewed the keys because of a stolen kit expects the old ones to be worth nothing.
// The old key with a hostile server signs nothing new that passes as checked; an honest log, whatever
// the clocks of its server and admins say, raises no alarm
import { describe, expect, it } from "vitest";
import { CLOCK_SKEW_SECONDS } from "../membership/verify-log.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { anna, jonas, person } from "../sync/test/fixtures.ts";
import {
  AUDIT_GENESIS,
  type AuditEvent,
  type AuditPartCheck,
  chainAudit,
  signAudit,
  signerOf,
} from "./chain.ts";
import { doubtfulLines, replacedLine } from "./replaced-key.ts";
import { addNewer, addOlder, emptyStretch } from "./stretch.ts";

const [actor, admin] = [encodeBytes(anna.id), encodeBytes(jonas.id)];
/** Anna's keys, each certified later than the one before, and one nobody certified */
const [k1, k2, k3, unknown] = [anna, person(0x21), person(0x22), person(0x23)];
type Keys = typeof anna;
/** Signed by a key, or a server's line: an account's keys confirmed, its role changed, a sign-in */
type Line = { by?: Keys; confirms?: string; role?: string; time?: number; actor?: string };
const SKEW = CLOCK_SKEW_SECONDS * 1000;
const [SINCE_2, SINCE_3] = [1_000_000, 9_000_000];

const chain = (lines: Line[]) => {
  const out: AuditEvent[] = [];
  for (const [seq, line] of lines.entries()) {
    const about = line.confirms ? ("member-certified" as const) : ("role-changed" as const);
    const subject = line.confirms ?? line.role;
    const event = {
      companyId: "weber",
      actor: line.actor ?? (subject ? admin : actor),
      action: line.by ? ("export" as const) : subject ? about : ("signed-in" as const),
      subject: subject ?? `s-${seq}`,
    };
    const signature = line.by
      ? signAudit(line.by.ed.secretKey, { ...event, action: "export" })
      : new Uint8Array();
    const prev = out.at(-1)?.hash ?? AUDIT_GENESIS;
    out.push(chainAudit(prev, { ...event, seq, time: line.time ?? 1, signature }));
  }
  return out;
};

const since = new Map([
  [k1, 0],
  [k2, SINCE_2],
  [k3, SINCE_3],
]);
/** What a client knows of Anna: these keys, the last one the current */
const known = (...keys: Keys[]) => {
  const history = keys.map((k) => ({ key: k.ed.publicKey, since: since.get(k) as number }));
  return {
    companyId: "weber",
    publicKeysOf: (id: string) => (id === actor ? history.map((h) => h.key) : []),
    currentOf: (id: string) => (id === actor ? history.at(-1) : undefined),
    historyOf: (id: string) => (id === actor ? history : []),
  };
};
const load = (lines: Line[], by: AuditPartCheck = known(k1, k2)) =>
  addOlder(emptyStretch, chain(lines), by);
const wrong = (seq: number) => ({ problem: "bad-signature", seq });
const confirmed = { confirms: actor };

describe("a signature by a key the account replaced", () => {
  it("attack: is wrong after a line with the current key, whatever the times say", () => {
    expect(load([{ by: k1 }, { by: k2 }, {}, { by: k1 }]).problem).toEqual(wrong(3));
    expect(load([{ by: k2 }, { by: k1 }, { by: k1 }]).problem).toEqual(wrong(1));
    // A confirmation the server makes up behind it does not help
    expect(load([{ by: k2 }, { by: k1 }, confirmed]).problem).toEqual(wrong(1));
  });

  it("attack: is found across pages, whichever comes first", () => {
    const events = chain([{ by: k1 }, { by: k2 }, {}, { by: k1 }, {}]);
    const newest = addOlder(emptyStretch, events.slice(2), known(k1, k2));
    expect(newest.problem).toBeUndefined();
    const whole = addOlder(newest, events.slice(0, 2), known(k1, k2));
    expect(whole.problem).toEqual(wrong(3));
    expect(whole.events).toEqual(events);
    const oldest = addOlder(emptyStretch, events.slice(0, 3), known(k1, k2));
    expect(oldest.problem).toBeUndefined();
    expect(addNewer(oldest, events.slice(3), known(k1, k2)).problem).toEqual(wrong(3));
  });

  it("attack: is wrong once the log passed the time of the next certificate, also put back", () => {
    const late = SINCE_2 + SKEW;
    expect(load([{ by: k1, time: late }]).problem).toEqual(wrong(0));
    expect(load([{ by: k1, time: late - 1 }]).problem).toBeUndefined();
    expect(load([{ time: late }, { by: k1 }]).problem).toEqual(wrong(1));
    expect(load([confirmed, { time: late }, { by: k1 }]).problem).toEqual(wrong(2));
    // A later line says nothing about the one before it
    expect(load([{ by: k1 }, { time: late }]).problem).toBeUndefined();
  });

  it("attack: a further renewal does not turn the forged line into a checked one", () => {
    const keys = known(k1, k2, k3);
    expect(load([{ by: k1 }, { by: k2 }, { by: k1 }, { by: k3 }], keys).problem).toEqual(wrong(2));
    // By the times: only the third key's confirmation follows, the second's came before
    const late = SINCE_2 + SKEW;
    expect(load([confirmed, { by: k1, time: late }, confirmed], keys).problem).toEqual(wrong(1));
  });

  it("names the first of several wrong lines, and before a replayed one", () => {
    const late = SINCE_2 + SKEW;
    const lines = [{ by: unknown, time: late }, { by: k1 }];
    expect(load(lines).problem).toEqual(wrong(0));
    expect(load(lines.toReversed().map((l) => ({ ...l, time: late }))).problem).toEqual(wrong(0));
  });
});

describe("a replaced key behind a line nobody can check", () => {
  // The server names no certificate of the second key, so only the unknown line hints at it
  const hidden = known(k1, k3);

  it("attack: does not pass as checked", () => {
    const stretch = load([{ by: k1 }, { by: k2 }, {}, { by: k1 }, { by: k3 }], hidden);
    expect(stretch.problem).toEqual(wrong(1));
    const alone = load([{ by: k2 }, {}, { by: k1 }, { by: k1 }, { by: k3 }], hidden);
    expect(alone.problem).toBeUndefined();
    expect(alone.unchecked).toEqual([0, 2, 3]);
    // Named in the order of the log, whatever the reason
    const mixed = [{ by: k2 }, { by: k1 }, { by: unknown }, { by: k3 }];
    expect(load(mixed, hidden).unchecked).toEqual([0, 1, 2]);
    // Nor while the newest key waits for its certificate: then every known one is replaced
    const waiting = { ...known(k1), currentOf: () => undefined };
    expect(load([{ by: k2 }, { by: k1 }], waiting).unchecked).toEqual([0, 1]);
  });

  it("attack: does not either where the unknown line comes with an older page", () => {
    const events = chain([{ by: k2 }, { by: k1 }, { by: k3 }]);
    const newest = addOlder(emptyStretch, events.slice(1), hidden);
    expect(newest.unchecked).toEqual([]);
    expect(addOlder(newest, events.slice(0, 1), hidden).unchecked).toEqual([0, 1]);
    const oldest = addOlder(emptyStretch, events.slice(0, 2), hidden);
    expect(addNewer(oldest, events.slice(2), hidden).unchecked).toEqual([0, 1]);
  });

  it("still tells a forged line, also one it could not check before", () => {
    // Two lines by the first key say that the unknown one between them is forged
    const events = chain([{ by: k2 }, { by: k1 }, { by: unknown }, { by: k1 }]);
    const newest = addOlder(emptyStretch, events.slice(0, 2), hidden);
    expect(newest.unchecked).toEqual([0, 1]);
    expect(addNewer(newest, events.slice(2), hidden).problem).toEqual(wrong(2));
    // Also where the first of the two comes last
    const older = chain([{ by: k1 }, { by: k2 }, { by: k1 }]);
    const two = addOlder(emptyStretch, older.slice(1), hidden);
    expect(two.unchecked).toEqual([1, 2]);
    expect(addOlder(two, older.slice(0, 1), hidden).problem).toEqual(wrong(1));
    // And the times say it of a line by the replaced key
    const late = SINCE_3 + SKEW;
    const lines = [{ by: k2 }, { by: k1, time: late }, { by: k3, time: late }];
    expect(load(lines, hidden).problem).toEqual(wrong(1));
  });

  it("attack: nor where newer people lack the later key that signed a line loaded before", () => {
    const events = chain([{ by: k2 }, {}, { by: k1 }, {}, {}]);
    const before = addOlder(emptyStretch, events.slice(0, 2), known(k1, k2));
    expect(before.unchecked).toEqual([]);
    const less = { ...known(k1), currentOf: () => undefined };
    const after = addNewer(before, events.slice(2, 4), less);
    expect(after.unchecked).toEqual([0, 2]);
    // Nor once they lack the old key as well
    expect(addNewer(after, events.slice(4), known()).unchecked).toEqual([0, 2]);
  });

  it("honest: stays checked where the unknown key was replaced before this one was confirmed", () => {
    // The second key was never confirmed, the third was, and a fourth followed: that is `foreign`
    const k4 = { key: unknown.ed.publicKey, since: SINCE_3 * 9 };
    const history = [...known(k1, k3).historyOf(actor), k4];
    const four = {
      companyId: "weber",
      publicKeysOf: () => history.map((h) => h.key),
      currentOf: () => k4,
      historyOf: () => history,
    };
    const at = (time: number) =>
      chain([
        { by: k1 },
        { by: k2, time },
        { by: k3, time: SINCE_3 + 1 },
        { by: unknown, time: SINCE_3 + 2 },
      ]);
    const early = at(SINCE_3 - SKEW - 1);
    expect(addOlder(emptyStretch, early, four)).toMatchObject({ unchecked: [1] });
    expect(addOlder(emptyStretch, early, four).problem).toBeUndefined();
    // Too close to its certificate to tell, by what clocks may differ
    expect(addOlder(emptyStretch, at(SINCE_3 - SKEW), four).unchecked).toEqual([1, 2]);
    // The first key was confirmed long before: behind the unknown line it stays doubtful
    expect(load([{ by: k2, time: SINCE_3 }, { by: k1 }, { by: k3 }], hidden).unchecked).toEqual([
      0, 1,
    ]);
  });

  it("attack: an early time on the unknown line does not help", () => {
    const later = {
      ...hidden,
      historyOf: () =>
        [k1, k3].map((k, i) => ({ key: k.ed.publicKey, since: SINCE_2 + i * SINCE_3 })),
    };
    const passed = chain([{ time: SINCE_2 }, { by: k2, time: 0 }, { by: k1 }, { by: k3 }]);
    expect(addOlder(emptyStretch, passed, later).unchecked).toEqual([1, 2]);
    // The lines that say how late it was may not be loaded yet
    expect(addOlder(emptyStretch, passed.slice(1), later).unchecked).toEqual([1, 2]);
    expect(doubtfulLines([], [], later)).toEqual([]);
  });

  it("is checked again once the key in between is known", () => {
    const all = known(k1, k2, k3);
    const waiting = { ...known(k1), currentOf: () => undefined };
    const honest = chain([{ by: k1 }, { by: k2 }, { by: k3 }]);
    const before = addOlder(emptyStretch, honest.slice(0, 2), waiting);
    const after = addNewer(before, honest.slice(2), all);
    expect([before.unchecked, after.unchecked]).toEqual([[1], []]);
    // And then it says that the line behind it is forged
    const forged = chain([{ by: k2 }, { by: k1 }, { by: k3 }]);
    const doubtful = addOlder(emptyStretch, forged.slice(0, 2), waiting);
    expect(doubtful.unchecked).toEqual([0, 1]);
    expect(addNewer(doubtful, forged.slice(2), all).problem).toEqual(wrong(1));
  });

  it("leaves checked what an honest log holds: before it, with the current key, by others", () => {
    const lines = [{ by: k1 }, { by: k2 }, { by: k3 }];
    expect(load(lines, hidden).unchecked).toEqual([1]);
    const both = { ...hidden, publicKeysOf: () => [k1, k3].map((k) => k.ed.publicKey) };
    expect(load([{ by: k2, actor: admin }, { by: k1 }], both).unchecked).toEqual([0]);
    // Nor is anything said without certificates that order the keys
    const { historyOf: _none, ...unordered } = hidden;
    expect(load([{ by: k2 }, { by: k1 }], unordered).unchecked).toEqual([0]);
    const { currentOf: _current, ...ordered } = hidden;
    expect(doubtfulLines(chain([{ by: k2 }, { by: k1 }]), [0], ordered)).toEqual([1]);
    // Without the current key every unknown signature is forged, and nothing is unchecked
    expect(load([{ by: k2 }, { by: k1 }], ordered).problem).toEqual(wrong(0));
  });
});

describe("lines loaded with other keys known", () => {
  const waiting = { ...known(k1), currentOf: () => undefined };

  it("honest: a key confirmed before the older page loads raises no alarm", () => {
    const events = chain([{ by: k1 }, { by: k2 }, { by: k2 }]);
    const newest = addOlder(emptyStretch, events.slice(2), waiting);
    expect(newest.unchecked).toEqual([2]);
    const whole = addOlder(newest, events.slice(0, 2), known(k1, k2));
    expect([whole.problem, whole.unchecked]).toEqual([undefined, []]);
  });

  it("names a line once", () => {
    const events = chain([{}, {}, { by: k2 }]);
    const newest = addOlder(emptyStretch, events.slice(2), waiting);
    const renewed = { ...known(k1, k2), currentOf: () => undefined };
    expect(addOlder(newest, events.slice(1, 2), renewed).unchecked).toEqual([]);
    expect(addOlder(newest, events.slice(1, 2), waiting).unchecked).toEqual([2]);
  });

  it("attack: people without her keys for one newer page do not hide a forged line", () => {
    const events = chain([{ by: k1 }, { by: k2 }, { by: k1 }, {}, {}]);
    const newest = addOlder(emptyStretch, events.slice(2, 4), waiting);
    const less = addNewer(newest, events.slice(4), known());
    expect(less.unchecked).toEqual([2]);
    expect(addOlder(less, events.slice(0, 2), waiting).problem).toEqual(wrong(1));
  });
});

describe("the key of a line", () => {
  const [event] = chain([{ by: k1 }]) as [AuditEvent];
  const asked = (...keys: Uint8Array[]) => ({ publicKeysOf: () => keys });

  it("is found once and remembered, and still has to be one of the known ones", () => {
    expect(signerOf(event, asked(k2.ed.publicKey, k1.ed.publicKey))).toEqual(k1.ed.publicKey);
    // Nothing reads the signature again
    event.signature.fill(0);
    expect(signerOf(event, asked(k2.ed.publicKey))).toBeUndefined();
    expect(signerOf(event, asked(k2.ed.publicKey, k1.ed.publicKey))).toEqual(k1.ed.publicKey);
  });

  it("is not remembered while unknown: the key may become known later", () => {
    const [later] = chain([{ by: k2 }]) as [AuditEvent];
    expect(signerOf(later, asked(k1.ed.publicKey))).toBeUndefined();
    expect(signerOf(later, asked(k1.ed.publicKey, k2.ed.publicKey))).toEqual(k2.ed.publicKey);
  });
});

describe("an honest log", () => {
  it("stays checked over two renewals", () => {
    const lines = [
      { by: k1 },
      confirmed,
      { by: k1, time: 2 },
      { by: k2, time: SINCE_2 - 1 },
      { ...confirmed, time: SINCE_2 },
      { by: k2, time: SINCE_3 - 1 },
      { by: k3, time: SINCE_3 - 1 },
      { ...confirmed, time: SINCE_3 },
      { by: k3, time: SINCE_3 * 2 },
    ];
    const stretch = load(lines, known(k1, k2, k3));
    expect(stretch.problem).toBeUndefined();
    expect(stretch.unchecked).toEqual([]);
    // Also while the third is not confirmed: the second counts on, the third is not checkable
    const waiting = { ...known(k1, k2), currentOf: () => undefined };
    const before = load(lines.slice(0, 7), waiting);
    expect(before.problem).toBeUndefined();
    expect(before.unchecked).toEqual([6]);
  });

  it("raises no alarm where the admin's clock was slow: the confirmation still follows", () => {
    // Issued an hour early by the admin's clock, so the old key's line stands after its time
    const late = SINCE_2 + 3_600_000;
    const renewed = [
      { by: k1, time: late },
      { by: k2, time: late + 1 },
      { ...confirmed, time: late + 2 },
    ];
    expect(load(renewed).problem).toBeUndefined();
    // Nor where the server's clock once ran ahead and was set back
    expect(load([{ time: late * 9 }, { by: k1 }, confirmed]).problem).toBeUndefined();
    // Two renewals, both confirmations still to come
    const twice = [
      { by: k1, time: SINCE_3 * 2 },
      { by: k2, time: SINCE_3 * 2 },
    ];
    const both = [twice[0] as Line, confirmed, twice[1] as Line, confirmed];
    expect(load(both, known(k1, k2, k3)).problem).toBeUndefined();
  });

  it("goes by the same account's lines and confirmations only", () => {
    const keys = known(k1, k2);
    const all = { ...keys, publicKeysOf: () => [k1, k2].map((k) => k.ed.publicKey) };
    const both = { ...all, historyOf: () => keys.historyOf(actor) };
    expect(load([{ by: k2, actor: admin }, { by: k1 }], both).problem).toBeUndefined();
    const late = SINCE_2 + SKEW;
    expect(load([{ by: k1, time: late }, { confirms: admin }]).problem).toEqual(wrong(0));
    // Another line about the account is no confirmation, before or after
    const role = { role: actor };
    expect(load([{ by: k1, time: late }, role]).problem).toEqual(wrong(0));
    expect(load([role, { by: k1, time: late }, confirmed]).problem).toBeUndefined();
  });

  it("says nothing without certificates that order the keys, nor of a line nobody can check", () => {
    const { historyOf: _, ...unordered } = known(k1, k2);
    const events = chain([{ by: k2 }, { by: k1 }]);
    expect(addOlder(emptyStretch, events, unordered).problem).toBeUndefined();
    expect(replacedLine(events, [], unordered)).toBeUndefined();
    const empty = { ...known(k1, k2), historyOf: () => [] };
    expect(replacedLine(events, [], empty)).toBeUndefined();
    expect(replacedLine(chain([{ by: unknown }]), [], known(k1, k2))).toBeUndefined();
    // A line already named as unchecked is not looked at again
    expect(replacedLine(events, [1], known(k1, k2))).toBeUndefined();
    // A known key whose place in the order is not
    const partly = { ...known(k1, k2), historyOf: () => known(k2).historyOf(actor) };
    expect(replacedLine(events, [], partly)).toBeUndefined();
  });
});
