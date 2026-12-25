import { isAttachment, readAttachment } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { attach } from "../files/attached-move.test-kit.ts";
import { office } from "../files/files.test-kit.ts";
import { openWithFiles } from "../import/open-export.ts";
import type { SourceVault } from "./export.ts";
import { exportOffice, KEY } from "./export-files.test-kit.ts";
import { filesIn } from "./export-files.ts";

// #195 (F-18): the encrypted export takes the attached files along, or says which it could not
const withTwo = async () => {
  const o = await office();
  const fields = [await attach(o, "Vertrag.txt"), await attach(o, "Portliste.txt")];
  return { o, fields };
};
const reads = async (file: Blob | undefined) => {
  const opened = file && (await openWithFiles(file, KEY));
  if (!opened?.ok) throw new Error("not opened");
  return opened.value;
};

describe("the encrypted export with files", () => {
  it("signs the export into the log first, then saves one file that holds them all", async () => {
    const { o, fields } = await withTwo();
    const progress: unknown[] = [];
    const done = await exportOffice(o, {}, { onProgress: (p) => progress.push(p) });
    const name = "kennwort-export-2026-11-22.kennwort";
    expect(done.outcome).toEqual({
      ok: true,
      count: 1,
      files: 0,
      missing: [],
      left: { entries: [], outdated: [], vaults: 0 },
      name,
    });
    expect(done.order).toEqual(["audit kennwort-json/all/BwcHBwcHBwcHBwcHBwcHBw", `save ${name}`]);
    expect(progress).toEqual([
      { name: "Vertrag.txt", number: 1, of: 2, percent: 0 },
      { name: "Portliste.txt", number: 2, of: 2, percent: 50 },
    ]);
    const { entries, has } = await reads(done.file);
    const taken = entries[0]?.content.fields.filter(isAttachment) ?? [];
    expect(taken.map((field) => [field.name, has(field)])).toEqual([
      ["Vertrag.txt", true],
      ["Portliste.txt", true],
    ]);
    // Neither an ID nor a key of the files on the server leaves with the export
    const keys = (all: typeof fields) =>
      all.flatMap((field) => {
        const read = readAttachment(field);
        return read?.ok ? [read.value.id, read.value.key].map(String) : [];
      });
    expect(keys(taken).filter((one) => keys(fields).includes(one))).toEqual([]);
    const disk = Buffer.from(await (done.file as Blob).arrayBuffer()).toString("latin1");
    for (const secret of ["Vertrag", "in Vertrag.txt", "Kupfer-17!", "Router"])
      expect(disk).not.toContain(secret);
  }, 30_000);

  it("leaves a file taken out of its entry behind, with the key that would open it", async () => {
    const { o, fields } = await withTwo();
    const [contract] = fields;
    if (!contract) throw new Error("no field");
    await o.store.removeFile(o.buero, o.entryId, contract.id);
    const { entries } = await reads((await exportOffice(o)).file);
    expect(JSON.stringify(entries)).not.toContain("Vertrag.txt");
    expect(entries[0]?.content.fields.filter(isAttachment)).toHaveLength(1);
  }, 30_000);

  it("names a file that is gone or was tampered with, and exports the rest", async () => {
    const { o, fields } = await withTwo();
    const [contract] = fields.map((field) => field.id.slice("attachment:".length));
    for (const [lie, why] of [
      [() => undefined, "missing"],
      [(chunk: Uint8Array) => chunk.with(99, (chunk[99] as number) ^ 1), "tampered"],
    ] as const) {
      o.state.lie = (path, chunk) => (path.includes(contract as string) ? lie(chunk) : chunk);
      const { outcome, file } = await exportOffice(o);
      expect(outcome).toMatchObject({
        ok: true,
        missing: [{ entry: "Router Lager", name: "Vertrag.txt", why }],
      });
      const { entries, has } = await reads(file);
      const taken = entries[0]?.content.fields.filter(isAttachment) ?? [];
      expect(taken.map((f) => [f.name, has(f)])).toEqual([
        ["Vertrag.txt", false],
        ["Portliste.txt", true],
      ]);
      expect(taken[0]?.value).toBe("{}");
    }
  }, 30_000);

  it("asks again after a lost answer, and saves nothing when the server stays silent", async () => {
    const { o } = await withTwo();
    const lost = { times: 1 };
    o.state.lost = () => lost.times-- > 0;
    expect((await exportOffice(o)).outcome).toMatchObject({ ok: true, missing: [] });
    o.state.lost = undefined;
    o.state.down = true;
    const silent = await exportOffice(o);
    expect(silent.outcome).toEqual({ ok: false, error: "unreachable", file: "Vertrag.txt" });
    expect(silent.saved).toEqual([]);
  }, 30_000);
});

describe("an export with files that ends early", () => {
  it("saves nothing once cancelled or locked, and asks for no more files", async () => {
    const { o } = await withTwo();
    const stop = new AbortController();
    o.state.asked = [];
    const stopped = await exportOffice(
      o,
      {},
      { signal: stop.signal, onProgress: ({ number }) => number === 2 && stop.abort() },
    );
    expect(stopped.outcome).toEqual({ ok: false, error: "stopped" });
    expect(stopped.saved).toEqual([]);
    expect(o.state.asked).toHaveLength(1);

    const asked = { times: 0 };
    const locked = await exportOffice(o, { watchLock: () => () => ++asked.times > 1 });
    expect(locked.outcome).toEqual({ ok: false, error: "failed" });
    expect(locked.saved).toEqual([]);
  }, 30_000);

  it("says when the browser has no room for it, or the worker does not start", async () => {
    const { o } = await withTwo();
    const files = { connection: () => ({ fetch: o.fetch, baseUrl: "", token: "t" }) };
    const full = await exportOffice(o, {
      files: {
        ...files,
        work: async () => {
          throw new RangeError("Array buffer allocation failed");
        },
      },
    });
    expect([full.outcome, full.saved]).toEqual([{ ok: false, error: "no-space" }, []]);
    const work = async () => ({ ok: false, error: "no-worker" }) as const;
    const none = await exportOffice(o, { files: { ...files, work } });
    expect([none.outcome, none.saved]).toEqual([{ ok: false, error: "no-worker" }, []]);
  }, 30_000);

  it("loads no file while a vault is not all here: neither its entries nor their files (#293)", async () => {
    const { o } = await withTwo();
    o.state.asked = [];
    const early = await exportOffice(o, { unready: () => [o.buero] });
    expect(early.outcome).toEqual({ ok: false, error: "unready" });
    expect([early.order, early.saved, o.state.asked]).toEqual([[], [], []]);
  }, 30_000);

  it("writes and loads nothing when the log refuses the export", async () => {
    const { o } = await withTwo();
    o.state.asked = [];
    const refused = await exportOffice(o, { audit: async () => false });
    expect(refused.outcome).toEqual({ ok: false, error: "refused" });
    expect([refused.saved, o.state.asked]).toEqual([[], []]);
  }, 30_000);
});

describe("filesIn", () => {
  const vault = (sizes: (number | undefined)[]): SourceVault => ({
    idText: "x",
    name: "Büro",
    entries: [
      {
        type: "note",
        title: "Pläne",
        fields: sizes.map((size, n) => ({
          id: `attachment:${n}`,
          name: "Plan.pdf",
          kind: "secret",
          value:
            size === undefined
              ? "{}"
              : JSON.stringify({
                  version: 1,
                  id: "A".repeat(22),
                  key: "A".repeat(43),
                  digest: "A".repeat(43),
                  type: "",
                  size,
                }),
        })),
        tags: [],
        favorite: false,
        history: [],
      },
    ],
  });
  const MIB = 1024 * 1024;

  it("counts files and their size, apart from those nobody can open", () => {
    expect(filesIn([vault([5, undefined]), vault([7])])).toEqual({
      count: 2,
      left: 1,
      size: 12,
      fits: true,
    });
  });

  it("knows that more than 1 GiB does not fit", () => {
    const files = Array.from({ length: 40 }, () => 25 * MIB);
    expect(filesIn([vault([...files, 24 * MIB])]).fits).toBe(true);
    expect(filesIn([vault([...files, 24 * MIB, 1])]).fits).toBe(false);
  });
});
