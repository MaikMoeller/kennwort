// #181: GET /api/audit answers in pages, so a long log is never read into memory at once
import { describe, expect, it } from "bun:test";
import { encodeBytes } from "@kennwort/core";
import { syncSetup } from "../testing/sync-setup.ts";
import { AUDIT_PAGE } from "./routes.ts";

type Page = { companyId: string; events: { seq: number; action: string }[]; next: number | null };
const page = async (setup: ReturnType<typeof syncSetup>, query = "", token = "t-jonas") =>
  (await (await setup.request(`/api/audit${query}`, token)).json()) as Page;

/** Jonas creates n vaults: n events "vault-created" in Weber's log */
const withEvents = async (n: number) => {
  const setup = syncSetup({ limits: { companyVaults: 10_000, accountVaults: 10_000 } });
  for (let i = 0; i < n; i++) {
    const vault = new Uint8Array(16).fill(0xa0);
    vault.set([i >> 8, i & 0xff]);
    await setup.request("/api/vaults", "t-jonas", { body: { id: encodeBytes(vault) } });
  }
  return setup;
};

describe("GET /api/audit in pages (#181)", () => {
  it("gives the oldest events first and names where the next page starts", async () => {
    const setup = await withEvents(7);
    const first = await page(setup, "?limit=3");
    expect(first.events.map((e) => e.seq)).toEqual([0, 1, 2]);
    expect(first.next).toBe(3);
    const second = await page(setup, `?from=${first.next}&limit=3`);
    expect(second.events.map((e) => e.seq)).toEqual([3, 4, 5]);
    const last = await page(setup, `?from=${second.next}&limit=3`);
    expect(last.events.map((e) => e.seq)).toEqual([6]);
    expect(last.next).toBeNull();
    expect(last.companyId).toBe("weber");
  });

  it("ends exactly at the last event without an empty page to follow", async () => {
    const setup = await withEvents(3);
    expect((await page(setup, "?limit=3")).next).toBeNull();
    expect(await page(setup, "?from=3")).toMatchObject({ events: [], next: null });
  });

  it("attack: gives at most one page however many are asked for", async () => {
    const setup = await withEvents(AUDIT_PAGE.max + 5);
    const plain = await page(setup);
    expect(plain.events).toHaveLength(AUDIT_PAGE.max);
    expect(plain.next).toBe(AUDIT_PAGE.max);
    expect((await page(setup, "?limit=100000")).events).toHaveLength(AUDIT_PAGE.max);
  });

  it("refuses a page that is no whole number in range", async () => {
    const setup = await withEvents(1);
    for (const query of ["?limit=0", "?limit=-1", "?limit=1.5", "?limit=x", "?from=-1", "?from=x"])
      expect((await setup.request(`/api/audit${query}`, "t-jonas")).status).toBe(400);
  });

  it("stays closed to members, and to another company's events", async () => {
    const setup = await withEvents(2);
    expect((await setup.request("/api/audit", "t-anna")).status).toBe(403);
    expect((await page(setup, "", "t-petra")).events).toEqual([]);
  });
});
