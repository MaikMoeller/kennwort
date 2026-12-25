import { IMPORT_FORMATS, isAttachment } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { PASSKEY_ENTRY } from "../../../../packages/core/src/export/test/weber.ts";
import { attach, filesIn } from "../files/attached-move.test-kit.ts";
import { type Office, office } from "../files/files.test-kit.ts";
import type { FileWork } from "../files/in-worker.ts";
import { fromPlain } from "../import/file-source.ts";
import type { ExportDeps } from "./export.ts";
import {
  connectionOf,
  exportOffice,
  importFrom,
  inBooks,
  inThread,
  KEY,
} from "./export-files.test-kit.ts";
import { filesIn as countFiles, type ExportRun } from "./export-files.ts";

// #195: KeePass's database takes the attached files along, and every one it holds is overwritten here
const NAMES = ["Vertrag.txt", "Portliste.txt"];
const withTwo = async () => {
  const o = await office();
  for (const name of NAMES) await attach(o, name);
  return o;
};
/** What the export opened, to see it overwritten */
const watched = () => {
  const opened: Uint8Array[] = [];
  const work = (async (job: Parameters<FileWork>[0], signal: AbortSignal) => {
    const answer = await inThread(job as never, signal);
    if (answer.ok && "bytes" in answer) opened.push(answer.bytes as Uint8Array);
    return answer;
  }) as FileWork;
  return { opened, work, zeroed: () => opened.every((bytes) => bytes.every((one) => one === 0)) };
};
const exportKdbx = (o: Office, work: FileWork, run: Partial<ExportRun> = {}) => {
  const files = { connection: () => connectionOf(o), work, wait: async () => {} };
  return exportOffice(o, { files } satisfies Partial<ExportDeps>, run, "kdbx");
};
const openKeePass = async (file: Blob | undefined) => {
  const unlock = IMPORT_FORMATS.find(({ id }) => id === "keepass-kdbx")?.unlock;
  const bytes = new Uint8Array((await file?.arrayBuffer()) as ArrayBuffer);
  const result = await unlock?.(bytes, { password: KEY });
  if (!result?.ok || !result.files) throw new Error("not opened");
  return { entries: result.value, files: result.files };
};

describe("the KDBX export with files", () => {
  it("takes them along, and the import brings them back", async () => {
    const o = await withTwo();
    const { opened, work, zeroed } = watched();
    const { outcome, order, file } = await exportKdbx(o, work);
    const name = "kennwort-export-2026-11-22.kdbx";
    expect(outcome).toEqual({
      ok: true,
      count: 1,
      files: 0,
      missing: [],
      left: { entries: [], outdated: [], vaults: 0 },
      name,
    });
    expect(order).toEqual(["audit kdbx/all/BwcHBwcHBwcHBwcHBwcHBw", `save ${name}`]);
    expect(opened).toHaveLength(2);
    expect(zeroed()).toBe(true);
    const { entries, files } = await openKeePass(file);
    expect(await importFrom(o, entries, fromPlain(files))).toMatchObject({ missing: [] });
    const [entry] = await inBooks(o);
    expect(entry && (await filesIn(o, entry))).toEqual(NAMES.map((n) => [n, `in ${n}`]));
  }, 60_000);

  it("names one that is gone, and takes the rest", async () => {
    const o = await withTwo();
    const lost = { times: 1 };
    o.state.lie = (_path, chunk) => (lost.times-- > 0 ? undefined : chunk);
    const { outcome, file } = await exportKdbx(o, inThread);
    expect(outcome).toMatchObject({
      ok: true,
      files: 0,
      missing: [{ entry: "Router Lager", name: "Vertrag.txt", why: "missing" }],
    });
    const { entries } = await openKeePass(file);
    const names = entries.flatMap(({ content }) => content.fields.filter(isAttachment));
    expect(names.map(({ name }) => name)).toEqual(["Portliste.txt"]);
  }, 60_000);

  it("saves nothing when stopped or without a server, and overwrites what it had", async () => {
    const o = await withTwo();
    const stop = new AbortController();
    const first = watched();
    const stopped = await exportKdbx(o, first.work, {
      signal: stop.signal,
      onProgress: ({ number }) => number === 2 && stop.abort(),
    });
    expect([stopped.outcome, stopped.saved]).toEqual([{ ok: false, error: "stopped" }, []]);
    expect([first.opened.length, first.zeroed()]).toEqual([1, true]);
    const second = watched();
    const silent = await exportKdbx(o, second.work, {
      onProgress: ({ number }) => {
        o.state.down = number === 2;
      },
    });
    expect(silent.outcome).toEqual({ ok: false, error: "unreachable", file: "Portliste.txt" });
    expect(silent.saved).toEqual([]);
    expect([second.opened.length, second.zeroed()]).toEqual([1, true]);
  }, 60_000);

  it("counts the files of an entry with a passkey as left behind: KDBX has no passkeys", async () => {
    const o = await withTwo();
    const [router] = o.store.entries();
    const fields = router?.content.fields.filter(isAttachment) ?? [];
    const passkey = { ...PASSKEY_ENTRY, fields: [...PASSKEY_ENTRY.fields, ...fields] };
    const vaults = [{ idText: o.buero, name: "Büro", entries: [passkey], ids: [o.entryId] }];
    expect(countFiles(vaults, "kdbx")).toMatchObject({ count: 0, left: 2 });
    expect(countFiles(vaults)).toMatchObject({ count: 2, left: 0 });
    const { outcome } = await exportOffice(o, { vaults: () => vaults }, {}, "kdbx");
    expect(outcome).toMatchObject({ ok: true, count: 0, files: 2, missing: [] });
  }, 60_000);
});
