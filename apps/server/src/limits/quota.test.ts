// #181: what a member, or whoever stole a session, can store is bounded per company and account,
// so one of them cannot fill the disk for every company on the server.
import { describe, expect, it } from "bun:test";
import { encodeBytes, recordToWire, sealRecord, sealTombstone } from "@kennwort/core";
import { anna, bank, contextFor, id, jonas, withField } from "@kennwort/core/testing";
import { entryRecords } from "../db/schema.ts";
import { signedAction } from "../testing/signing.ts";
import { syncSetup, vaultId } from "../testing/sync-setup.ts";
import { AUDIT_EVENTS_PER_DAY, USAGE_MAX_AGE_MS, usageMeter } from "./limits.ts";

const records = `/api/vaults/${vaultId}/records`;
const vault = (n: number) => encodeBytes(id(n));
const sealedBy = (person: typeof jonas, entry: number, version: number) =>
  sealRecord(
    contextFor(person).author,
    contextFor(person).ring,
    id(entry),
    version,
    withField(bank, "password", `Neu-${version}`),
    new Uint8Array(),
  );
const recordBy = (person: typeof jonas, entry: number, version: number) =>
  recordToWire(sealedBy(person, entry, version));
type Setup = ReturnType<typeof syncSetup>;
const answer = async (response: Response | Promise<Response>) => {
  const r = await response;
  return [r.status, await r.json()];
};
const create = (setup: Setup, token: string, n: number) =>
  answer(setup.request("/api/vaults", token, { body: { id: vault(n) } }));
const put = (setup: Setup, token: string, body: unknown) =>
  answer(setup.request(records, token, { method: "PUT", body }));
const count = async (setup: Setup, token: string) =>
  ((await (await setup.request(records, token)).json()) as unknown[]).length;

describe("vaults per company and account (#181)", () => {
  it("attack: a company gets no more vaults than its limit, whoever asks", async () => {
    const setup = syncSetup({ limits: { companyVaults: 2 } });
    expect(await create(setup, "t-jonas", 1)).toEqual([201, { id: vault(1) }]);
    expect(await create(setup, "t-anna", 2)).toEqual([201, { id: vault(2) }]);
    expect(await create(setup, "t-max", 3)).toEqual([403, { error: "limit", limit: "vaults" }]);
    expect(await create(setup, "t-jonas", 3)).toEqual([403, { error: "limit", limit: "vaults" }]);
    // Another company on the same server has its own count
    expect(await create(setup, "t-petra", 3)).toEqual([201, { id: vault(3) }]);
  });

  it("attack: one account creates no more vaults than its limit, the others still can", async () => {
    const setup = syncSetup({ limits: { accountVaults: 2 } });
    expect((await create(setup, "t-anna", 1))[0]).toBe(201);
    expect((await create(setup, "t-anna", 2))[0]).toBe(201);
    expect(await create(setup, "t-anna", 3)).toEqual([
      403,
      { error: "limit", limit: "account-vaults" },
    ]);
    expect((await create(setup, "t-jonas", 3))[0]).toBe(201);
  });

  it("a taken ID is still told as taken at the limit", async () => {
    const setup = syncSetup({ limits: { companyVaults: 1 } });
    expect((await create(setup, "t-jonas", 1))[0]).toBe(201);
    expect(await create(setup, "t-jonas", 1)).toEqual([409, { error: "taken" }]);
  });
});

describe("versions of an entry (#181)", () => {
  it("attack: an entry gets no more versions than the limit; other entries go on", async () => {
    const setup = syncSetup({ limits: { entryVersions: 3 } });
    await setup.openBuero();
    for (const version of [1, 2, 3])
      expect(await put(setup, "t-jonas", recordBy(jonas, 0xe1, version))).toEqual([
        200,
        { stored: true },
      ]);
    expect(await put(setup, "t-jonas", recordBy(jonas, 0xe1, 4))).toEqual([
      403,
      { error: "limit", limit: "versions" },
    ]);
    expect(await put(setup, "t-anna", recordBy(anna, 0xe1, 4))).toEqual([
      403,
      { error: "limit", limit: "versions" },
    ]);
    expect((await put(setup, "t-anna", recordBy(anna, 0xe2, 1)))[0]).toBe(200);
    const versions = await setup.request(
      `/api/vaults/${vaultId}/entries/${encodeBytes(id(0xe1))}/versions`,
      "t-jonas",
    );
    expect((await versions.json()) as unknown[]).toHaveLength(3);
  });

  it("a version that is not the next one is a conflict as before, not a limit", async () => {
    const setup = syncSetup({ limits: { entryVersions: 3 } });
    await setup.openBuero();
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1)))[0]).toBe(200);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1)))[0]).toBe(409);
  });
});

describe("storage per company (#181)", () => {
  // What the server counts of a record: its ciphertexts and the signature
  const { entryKey, content, lastSeen, signature } = sealedBy(jonas, 0xe1, 1);
  const one = entryKey.length + content.length + lastSeen.length + signature.length;
  /** Room for two records of this size, not for three */
  const limits = { companyBytes: 3 * one - 1 };

  it("attack: records beyond the company's storage are refused and not stored", async () => {
    const setup = syncSetup({ limits });
    await setup.openBuero();
    expect(one).toBeGreaterThan(300);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1)))[0]).toBe(200);
    expect((await put(setup, "t-anna", recordBy(anna, 0xe2, 1)))[0]).toBe(200);
    expect(await put(setup, "t-jonas", recordBy(jonas, 0xe3, 1))).toEqual([
      403,
      { error: "limit", limit: "storage" },
    ]);
    expect(await put(setup, "t-anna", recordBy(anna, 0xe1, 2))).toEqual([
      403,
      { error: "limit", limit: "storage" },
    ]);
    expect(await count(setup, "t-jonas")).toBe(2);
  });

  it("counts what is in the database, also after a restart of the server", async () => {
    const first = syncSetup({ limits });
    await first.openBuero();
    await put(first, "t-jonas", recordBy(jonas, 0xe1, 1));
    await put(first, "t-jonas", recordBy(jonas, 0xe2, 1));
    const restarted = syncSetup({ limits, db: first.db });
    expect((await put(restarted, "t-jonas", recordBy(jonas, 0xe3, 1)))[0]).toBe(403);
  });

  // Review of #181: an erased account takes its vaults along (K-607); the count follows within
  // ten minutes, and until then it is too high, never too low
  it("measures anew after ten minutes, so room freed in the database is room again", async () => {
    const setup = syncSetup({ limits });
    await setup.openBuero();
    await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1));
    await put(setup, "t-jonas", recordBy(jonas, 0xe2, 1));
    setup.db.delete(entryRecords).run();
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe3, 1)))[0]).toBe(403);
    setup.advance(USAGE_MAX_AGE_MS);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe3, 1)))[0]).toBe(200);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe4, 1)))[0]).toBe(200);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe5, 1)))[0]).toBe(403);
  });

  it("does not count another company's records", async () => {
    const setup = syncSetup({ limits });
    await setup.openBuero();
    await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1));
    await put(setup, "t-jonas", recordBy(jonas, 0xe2, 1));
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe3, 1)))[0]).toBe(403);
    // Petra's company is empty: its vault takes the request up to the membership check
    expect((await create(setup, "t-petra", 9))[0]).toBe(201);
    const hers = await setup.request(`/api/vaults/${vault(9)}/records`, "t-petra", {
      method: "PUT",
      body: recordBy(jonas, 0xe1, 1),
    });
    expect(hers.status).toBe(404);
  });

  it("a conflict is still answered as a conflict when the storage is full", async () => {
    const setup = syncSetup({ limits });
    await setup.openBuero();
    await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1));
    await put(setup, "t-jonas", recordBy(jonas, 0xe2, 1));
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1)))[0]).toBe(409);
  });

  it("attack: an oversized tombstone does not bypass the storage limit, while a normal one frees space", async () => {
    const setup = syncSetup({ limits });
    await setup.openBuero();
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe1, 1)))[0]).toBe(200);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe2, 1)))[0]).toBe(200);
    // Stuffed lastSeen: validly signed tombstone that is far larger than the record it deletes
    const bloated = recordToWire(
      sealTombstone(
        contextFor(jonas).author,
        contextFor(jonas).ring,
        id(0xe1),
        2,
        new Uint8Array(100_000).fill(1),
      ),
    );
    expect(await put(setup, "t-jonas", bloated)).toEqual([
      403,
      { error: "limit", limit: "storage" },
    ]);
    // A normal tombstone frees space and lets another entry be stored
    const normal = recordToWire(
      sealTombstone(
        contextFor(jonas).author,
        contextFor(jonas).ring,
        id(0xe1),
        2,
        new Uint8Array(),
      ),
    );
    expect(await put(setup, "t-jonas", normal)).toEqual([200, { stored: true }]);
    expect((await put(setup, "t-jonas", recordBy(jonas, 0xe3, 1)))[0]).toBe(200);
  });

  it("usageMeter.add does not double-count or go negative when the cache expires between read and add", () => {
    let time = 0;
    let stored = 1000;
    const meter = usageMeter(
      () => stored,
      () => time,
    );
    expect(meter.bytes("c1")).toBe(1000);
    // Write happens right as the 10-minute cache expires: DB already holds the new total
    time = USAGE_MAX_AGE_MS;
    stored = 1500;
    meter.add("c1", 500);
    expect(meter.bytes("c1")).toBe(1500);
    // Same for a tombstone deletion: must not subtract dropped bytes a second time into negative
    time = 2 * USAGE_MAX_AGE_MS;
    stored = 100;
    meter.add("c1", -1400);
    expect(meter.bytes("c1")).toBe(100);
  });
});

describe("audit events of clients per account and day (#181)", () => {
  const event = (setup: Setup, who: typeof anna, n: number) =>
    answer(
      setup.request("/api/audit", who === anna ? "t-anna" : "t-jonas", {
        body: signedAction(who.ed.secretKey, {
          companyId: "weber",
          actor: encodeBytes(who.id),
          action: "recovery",
          subject: `geraet-${n}`,
        }),
      }),
    );

  it("attack: an account signs no more events a day than the limit; a day later it can again", async () => {
    const setup = syncSetup();
    expect(AUDIT_EVENTS_PER_DAY).toBe(1000);
    const statuses = new Set<unknown>();
    for (let n = 1; n <= AUDIT_EVENTS_PER_DAY; n++) statuses.add((await event(setup, anna, n))[0]);
    expect([...statuses]).toEqual([201]);
    const over = AUDIT_EVENTS_PER_DAY + 1;
    expect(await event(setup, anna, over)).toEqual([429, { error: "too-many-requests" }]);
    // Others still can, and the server's own events are not counted against anyone
    expect((await event(setup, jonas, over + 1))[0]).toBe(201);
    expect((await create(setup, "t-anna", 1))[0]).toBe(201);
    setup.advance(24 * 60 * 60 * 1000);
    expect((await event(setup, anna, over))[0]).toBe(201);
  });
});
