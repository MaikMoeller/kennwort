// #181: one record may be 1 MiB on the wire (docs/sicherheitsdesign.md, P-21). Before, bytes()
// threw a RangeError from about 640 KB and the server answered 500.
import { describe, expect, it } from "bun:test";
import { EntryRecord, encodeBytes, recordToWire, sealRecord } from "@kennwort/core";
import { bank, contextFor, id, jonas } from "@kennwort/core/testing";
import { syncSetup, vaultId } from "../testing/sync-setup.ts";

const MIB = 1024 * 1024;
const records = `/api/vaults/${vaultId}/records`;
const sealed = sealRecord(
  contextFor(jonas).author,
  contextFor(jonas).ring,
  id(0xe1),
  1,
  bank,
  new Uint8Array(),
);
const size = (body: string) => new TextEncoder().encode(body).length;

/** A record whose JSON is exactly `bytes` long: content as large as fits, the rest in a key the schema drops */
const recordOf = (bytes: number) => {
  const empty = size(
    JSON.stringify({ ...recordToWire({ ...sealed, content: new Uint8Array() }), pad: "" }),
  );
  const content = Uint8Array.from(
    { length: Math.floor(((bytes - empty - 4) / 4) * 3) },
    (_, i) => (i * 31 + 7) & 0xff,
  );
  const record = { ...sealed, content };
  const bare = size(JSON.stringify({ ...recordToWire(record), pad: "" }));
  const body = JSON.stringify({ ...recordToWire(record), pad: "x".repeat(bytes - bare) });
  return { record, body };
};

describe("a record of 1 MiB (#181)", () => {
  it("is stored and read back, newest and as a version", async () => {
    const setup = syncSetup();
    await setup.openBuero();
    const { record, body } = recordOf(MIB);
    expect(size(body)).toBe(MIB);
    expect(record.content.length).toBeGreaterThan(780_000);
    const stored = await setup.request(records, "t-jonas", { method: "PUT", body });
    expect([stored.status, await stored.json()]).toEqual([200, { stored: true }]);
    const newest = await setup.request(records, "t-anna");
    expect(newest.status).toBe(200);
    expect(((await newest.json()) as unknown[]).map((r) => EntryRecord.parse(r))).toEqual([record]);
    const versions = await setup.request(
      `/api/vaults/${vaultId}/entries/${encodeBytes(record.entryId)}/versions`,
      "t-anna",
    );
    expect(((await versions.json()) as unknown[]).map((r) => EntryRecord.parse(r))).toEqual([
      record,
    ]);
  });

  it("attack: one byte more is refused with 413, and nothing is stored", async () => {
    const setup = syncSetup();
    await setup.openBuero();
    const { body } = recordOf(MIB + 1);
    const refused = await setup.request(records, "t-jonas", { method: "PUT", body });
    expect([refused.status, await refused.json()]).toEqual([413, { error: "too-large" }]);
    expect(await (await setup.request(records, "t-jonas")).json()).toEqual([]);
  });

  it("attack: no size up to the server's body limit gives a 500", async () => {
    const setup = syncSetup();
    await setup.openBuero();
    const statuses: number[] = [];
    for (const bytes of [600_000, 700_000, 900_000, MIB + 1, 2 * MIB, 2 * MIB + 1]) {
      const { body } = recordOf(bytes);
      statuses.push((await setup.request(records, "t-jonas", { method: "PUT", body })).status);
    }
    // The first is stored, the next two are version 1 again; the rest are too large
    expect(statuses).toEqual([200, 409, 409, 413, 413, 413]);
  });
});
