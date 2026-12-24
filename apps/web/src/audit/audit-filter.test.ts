import type { AuditEvent } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { BUERO, chainOf, dayOf, idOf, ids, type Step, TECHNIK } from "./audit.test-kit.ts";
import { type AuditFilter, isFiltered, matching, noFilter, vaultIdIn } from "./audit-filter.ts";

// #184: period, person, action and vault, on the device over the lines it checked
const steps: Step[] = [
  { time: dayOf(1), action: "vault-created", subject: BUERO },
  { time: dayOf(2), actor: ids.anna, action: "vault-deleted", subject: TECHNIK },
  { time: dayOf(3), action: "role-changed", subject: ids.anna },
  { time: dayOf(3), action: "recovery", subject: `${ids.anna}/pairing` },
  { time: dayOf(4), action: "emergency-access", subject: `${ids.anna}/1700000000` },
  { time: dayOf(5), action: "export", subject: `csv/vault:${BUERO}/${idOf(1)}` },
  { time: dayOf(6), action: "export", subject: `kdbx/all/${idOf(2)}` },
  // A link's ID that happens to look like Anna's: about a link, not about her
  { time: dayOf(7), action: "link-created", subject: ids.anna },
];
const events = chainOf(steps);
const found = (filter: Partial<AuditFilter>) =>
  events.filter(matching({ ...noFilter, ...filter })).map((e) => e.seq);

describe("the filter of the audit log", () => {
  it("lets everything through until something is chosen", () => {
    expect(found({})).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(isFiltered(noFilter)).toBe(false);
    expect(isFiltered({ ...noFilter, vault: BUERO })).toBe(true);
  });

  it("takes whole days of the device's calendar, the last one included", () => {
    expect(found({ from: "2026-12-05" })).toEqual([5, 6, 7]);
    expect(found({ to: "2026-12-02" })).toEqual([0, 1]);
    expect(found({ from: "2026-12-03", to: "2026-12-03" })).toEqual([2, 3]);
    const at = (time: number) => ({ ...events[0], time }) as AuditEvent;
    const day = matching({ ...noFilter, from: "2026-12-03", to: "2026-12-03" });
    const start = new Date(2026, 11, 3).getTime();
    const end = new Date(2026, 11, 4).getTime();
    expect([start - 1, start, end - 1, end].map((t) => day(at(t)))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("finds a person as who did it and as whom it is about", () => {
    expect(found({ person: ids.anna })).toEqual([1, 2, 3, 4]);
    expect(found({ person: ids.max })).toEqual([]);
  });

  it("finds an action", () => {
    expect(found({ action: "export" })).toEqual([5, 6]);
  });

  it("finds a vault, with the exports that held it", () => {
    expect(found({ vault: BUERO })).toEqual([0, 5, 6]);
    expect(found({ vault: TECHNIK })).toEqual([1, 6]);
    expect(vaultIdIn(events[5] as AuditEvent)).toBe(BUERO);
    expect(vaultIdIn(events[6] as AuditEvent)).toBeUndefined();
  });

  it("takes only what fits everything chosen", () => {
    expect(found({ vault: BUERO, action: "export", to: "2026-12-05" })).toEqual([5]);
  });
});
