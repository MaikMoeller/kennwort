// #184, P-20: a signature that fits no known key is a forgery only where the right key is known.
// Honest logs hold signatures by keys without a certificate: renewed twice before anyone confirmed
// them, or certified by a root this account never saw
import { describe, expect, it } from "vitest";
import { CLOCK_SKEW_SECONDS } from "../membership/verify-log.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { anna, jonas, person } from "../sync/test/fixtures.ts";
import { AUDIT_GENESIS, type AuditEvent, chainAudit, signAudit, signerOf } from "./chain.ts";
import { forgedLine } from "./evidence.ts";
import { addNewer, addOlder, emptyStretch } from "./stretch.ts";

const actor = encodeBytes(anna.id);
/** Anna's first key, the one nobody certified, the current one, and one that was never hers */
const [k1, k2, k3, foreign] = [anna, person(0x21), person(0x22), person(0x23)];
type Keys = typeof anna;
type Line = { by?: Keys; time?: number; actor?: string };
const SKEW = CLOCK_SKEW_SECONDS * 1000;
const SINCE = 1_000_000;

const chain = (lines: Line[]) => {
  const out: AuditEvent[] = [];
  for (const [seq, line] of lines.entries()) {
    const event = {
      companyId: "weber",
      actor: line.actor ?? actor,
      action: line.by ? ("export" as const) : ("signed-in" as const),
      subject: `s-${seq}`,
    };
    const signature = line.by
      ? signAudit(line.by.ed.secretKey, { ...event, action: "export" })
      : new Uint8Array();
    out.push(
      chainAudit(out.at(-1)?.hash ?? AUDIT_GENESIS, {
        ...event,
        seq,
        time: line.time ?? 1,
        signature,
      }),
    );
  }
  return out;
};
const known = (keys: Keys[], current?: Keys, since = SINCE) => ({
  companyId: "weber",
  publicKeysOf: (id: string) => (id === actor ? keys.map((k) => k.ed.publicKey) : []),
  currentOf: (id: string) =>
    id === actor && current ? { key: current.ed.publicKey, since } : undefined,
});
const check = known([k1, k3], k3);
const load = (lines: Line[], by = check) => addOlder(emptyStretch, chain(lines), by);
const forged = (seq: number) => ({ problem: "bad-signature", seq });

describe("a signature that fits no known key", () => {
  it("is unchecked where the account may have had another key: renewed twice before confirmed", () => {
    const stretch = load([{ by: k1 }, { by: k2 }, { by: k3 }]);
    expect(stretch.problem).toBeUndefined();
    expect(stretch.unchecked).toEqual([1]);
    // An account nobody confirmed, and one nobody knows
    expect(load([{ by: k2, time: SINCE * 9 }], known([])).unchecked).toEqual([0]);
  });

  it("attack: is forged once the log is past the current key's certificate", () => {
    const late = SINCE + SKEW;
    expect(load([{ by: foreign, time: late }]).problem).toEqual(forged(0));
    expect(load([{ by: foreign, time: late - 1 }]).unchecked).toEqual([0]);
    // The server puts an early time on it: the line before already stands later
    expect(load([{ time: late }, { by: foreign }]).problem).toEqual(forged(1));
    // Another line after it says nothing about it
    expect(load([{ by: foreign }, { time: late }]).problem).toBeUndefined();
  });

  it("attack: is forged after a line of the current key, whatever the times say", () => {
    expect(load([{ by: k3 }, {}, { by: foreign }]).problem).toEqual(forged(2));
    expect(load([{}, { by: k3 }, { by: foreign }]).problem).toEqual(forged(2));
  });

  it("attack: is forged between two lines of one earlier key", () => {
    expect(load([{ by: k1 }, { by: foreign }, { by: k1 }]).problem).toEqual(forged(1));
    // Also where the current key is not confirmed yet
    expect(load([{ by: k1 }, { by: foreign }, { by: k1 }], known([k1])).problem).toEqual(forged(1));
    expect(load([{ by: k1 }, { by: foreign }], known([k1])).unchecked).toEqual([1]);
    expect(load([{ by: foreign }, { by: k1 }], known([k1])).unchecked).toEqual([0]);
    expect(load([{ by: foreign }, { by: foreign }]).unchecked).toEqual([0, 1]);
  });

  it("goes by the lines of the same account and by its signed ones only", () => {
    const other = encodeBytes(jonas.id);
    const keys = {
      ...check,
      publicKeysOf: () => [k1, k3].map((k) => k.ed.publicKey),
      currentOf: (id: string) => (id === actor ? check.currentOf(id) : undefined),
    };
    expect(load([{ by: k3, actor: other }, { by: foreign }], keys).unchecked).toEqual([1]);
    const between = [{ by: k1 }, { by: foreign }, { by: k1, actor: other }];
    expect(load(between, keys).unchecked).toEqual([1]);
  });

  it("attack: names the first forged line when older and newer pages bring the evidence", () => {
    const events = chain([{ by: k3 }, { by: foreign }, { by: foreign }, {}]);
    const newest = addOlder(emptyStretch, events.slice(1), check);
    expect(newest.unchecked).toEqual([1, 2]);
    expect(newest.problem).toBeUndefined();
    expect(addOlder(newest, events.slice(0, 1), check).problem).toEqual(forged(1));
    const sandwich = chain([{ by: k1 }, { by: foreign }, { by: k1 }]);
    const oldest = addOlder(emptyStretch, sandwich.slice(0, 2), check);
    expect(oldest.unchecked).toEqual([1]);
    expect(addNewer(oldest, sandwich.slice(2), check).problem).toEqual(forged(1));
  });

  it("counts as checked once the key is known", () => {
    const events = chain([{ by: k2 }, { by: k3 }]);
    const before = addOlder(emptyStretch, events.slice(0, 1), check);
    expect(before.unchecked).toEqual([0]);
    expect(addNewer(before, events.slice(1), known([k1, k2, k3], k3))).toEqual({
      events,
      unchecked: [],
      checked: { from: 0, to: 1 },
    });
  });

  it("keeps what is still unchecked when newer lines come", () => {
    const events = chain([{ by: k2 }, {}, { by: k3 }]);
    const before = addOlder(emptyStretch, events.slice(0, 2), check);
    expect(addNewer(before, events.slice(2), check).unchecked).toEqual([0]);
  });

  it("finds nothing where nothing is unchecked, or no current key is asked for", () => {
    expect(forgedLine(chain([{ by: k3 }]), [], check)).toBeUndefined();
    const { currentOf: _, ...withoutCurrent } = check;
    expect(forgedLine(chain([{ by: k2, time: SINCE * 9 }]), [0], withoutCurrent)).toBeUndefined();
  });

  it("names no signer of an event the server writes itself, whatever stands in its signature", () => {
    const [event] = chain([{ by: k3 }]) as [AuditEvent];
    expect(signerOf(event, check)).toEqual(check.publicKeysOf(actor)[1]);
    const action = "signed-in" as const;
    const signature = signAudit(k3.ed.secretKey, { ...event, action: action as never });
    expect(signerOf({ ...event, action, signature }, check)).toBeUndefined();
  });
});
