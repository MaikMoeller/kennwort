// #184: the audit log as a file; an auditor opens the CSV in a spreadsheet, the JSON checks itself
import { describe, expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import {
  type AuditRow,
  auditTime,
  signatureCheck,
  spreadsheetSafe,
  writeAuditCsv,
  writeAuditJson,
} from "./audit-file.ts";
import { AUDIT_GENESIS, AuditExport, chainAudit, verifyAudit } from "./chain.ts";

const event = chainAudit(AUDIT_GENESIS, {
  companyId: "weber",
  seq: 0,
  time: Date.UTC(2026, 11, 24, 8, 30),
  actor: "jonas-id",
  action: "vault-created",
  subject: "vault-id",
  signature: new Uint8Array(),
});
const second = chainAudit(event.hash, {
  ...event,
  seq: 1,
  action: "recovery",
  subject: "=1+1",
  signature: new Uint8Array([1, 2]),
});
const rows: AuditRow[] = [
  {
    event: second,
    person: "Max (unbestätigt)",
    personConfirmed: false,
    target: "=HYPERLINK(1)",
    signatureCheck: "unchecked",
  },
  {
    event,
    person: "Jonas Weber",
    personConfirmed: true,
    target: 'Büro, "Technik"',
    signatureCheck: "none",
  },
];

describe("spreadsheetSafe", () => {
  it("puts an apostrophe before what a spreadsheet takes for a formula", () => {
    for (const start of ["=", "+", "-", "@", "＝", "＋", "－", "＠"])
      expect(spreadsheetSafe(`${start}1`)).toBe(`'${start}1`);
    expect(spreadsheetSafe("\t=1")).toBe("'\t=1");
    expect(spreadsheetSafe("  \r\n=1")).toBe("'  \r\n=1");
  });

  it("attack: also after a separator another spreadsheet splits at", () => {
    for (const separator of [",", ";", "\t", "|", "\r", "\n", '"'])
      expect(spreadsheetSafe(`Max${separator}=cmd`)).toBe(`Max${separator}'=cmd`);
    expect(spreadsheetSafe("a; =1;b;+2")).toBe("a;' =1;b;'+2");
  });

  it("leaves everything else as it is", () => {
    for (const text of ["", "Jonas", "a-b", "a=b", "1+1", "a; b", "x@y", "'=1"])
      expect(spreadsheetSafe(text)).toBe(text);
  });
});

describe("auditTime", () => {
  it("writes the time in UTC, and one no calendar has as its number", () => {
    expect(auditTime(event.time)).toBe("2026-12-24T08:30:00.000Z");
    expect(auditTime(8.64e15)).toBe("+275760-09-13T00:00:00.000Z");
    expect(auditTime(8.64e15 + 1)).toBe("8640000000000001");
  });
});

describe("signatureCheck", () => {
  const signed = { seq: 4, action: "export" } as const;
  const whole = { unchecked: [3], checked: { from: 4, to: 4 } };

  it("tells a checked line, one nobody can check and one the server wrote itself", () => {
    expect(signatureCheck(signed, whole)).toBe("checked");
    expect(signatureCheck({ ...signed, seq: 3 }, whole)).toBe("unchecked");
    expect(signatureCheck({ seq: 4, action: "signed-in" }, whole)).toBe("none");
  });

  it("attack: names the wrong one, and claims nothing for lines the check never reached", () => {
    const wrong = { problem: { problem: "bad-signature", seq: 4 } } as const;
    expect(signatureCheck(signed, { unchecked: [4], ...wrong })).toBe("wrong");
    expect(signatureCheck({ ...signed, seq: 5 }, { ...whole, ...wrong })).toBe("unknown");
    expect(signatureCheck({ ...signed, seq: 2 }, { ...whole, ...wrong })).toBe("unknown");
    const gap = { problem: { problem: "gap", seq: 4 } } as const;
    expect(signatureCheck(signed, { ...whole, ...gap })).toBe("checked");
    expect(signatureCheck(signed, { unchecked: [], ...gap })).toBe("unknown");
  });
});

describe("writeAuditCsv", () => {
  it("writes one line per row in the order given, no cell a formula", () => {
    const hash = (bytes: Uint8Array) => spreadsheetSafe(encodeBytes(bytes));
    expect(writeAuditCsv(rows)).toBe(
      [
        "seq,time,actor,person,person_confirmed,action,subject,target,signature,signature_check,prev_hash,hash",
        `1,2026-12-24T08:30:00.000Z,jonas-id,Max (unbestätigt),no,recovery,'=1+1,'=HYPERLINK(1),AQI,unchecked,${hash(event.hash)},${hash(second.hash)}`,
        `0,2026-12-24T08:30:00.000Z,jonas-id,Jonas Weber,yes,vault-created,vault-id,"Büro, ""Technik""",,none,${hash(AUDIT_GENESIS)},${hash(event.hash)}`,
        "",
      ].join("\r\n"),
    );
  });

  it("writes only the head for no rows", () => {
    expect(writeAuditCsv([]).split("\r\n")).toHaveLength(2);
  });
});

describe("writeAuditJson", () => {
  const about = {
    companyId: "weber",
    exportedAt: Date.UTC(2026, 11, 24, 9),
    filter: { person: "jonas-id" },
    chain: { whole: true, checked: { from: 0, to: 1 }, unchecked: [] },
  };

  it("keeps every field of the chain, so the export of everything checks on its own", () => {
    const written = JSON.parse(writeAuditJson(rows, about));
    const oldestFirst = AuditExport.parse({ ...written, events: written.events.toReversed() });
    expect(oldestFirst.events).toEqual([event, second]);
    expect(
      verifyAudit(oldestFirst.events, { companyId: "weber", publicKeysOf: () => [] }),
    ).toMatchObject({ error: { problem: "bad-signature", seq: 1 } });
  });

  it("says what it is, what was filtered and how far the chain was checked", () => {
    const text = writeAuditJson(rows, about);
    expect(text.startsWith('{\n  "kennwort": "audit-log",')).toBe(true);
    expect(text.endsWith("}\n")).toBe(true);
    const { events, ...head } = JSON.parse(text);
    expect(head).toEqual({
      kennwort: "audit-log",
      version: 1,
      companyId: "weber",
      exportedAt: "2026-12-24T09:00:00.000Z",
      filter: { person: "jonas-id" },
      chain: about.chain,
    });
    expect(events[0]).toEqual({
      companyId: "weber",
      seq: 1,
      time: second.time,
      actor: "jonas-id",
      action: "recovery",
      // Exactly as the chain holds it: only the CSV guards against a spreadsheet
      subject: "=1+1",
      signature: "AQI",
      prevHash: encodeBytes(event.hash),
      hash: encodeBytes(second.hash),
      person: "Max (unbestätigt)",
      personConfirmed: false,
      target: "=HYPERLINK(1)",
      signatureCheck: "unchecked",
    });
  });
});
