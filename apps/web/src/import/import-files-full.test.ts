import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { attachmentField, type EntryContent, type Field } from "@kennwort/core";
import { writeArchiveIndex } from "@kennwort/core/export-archive";
import { sealAttachment } from "@kennwort/crypto";
import { archiveKey, archivePlace } from "@kennwort/crypto/export-archive";
import { describe, expect, it } from "vitest";
import { importInto, inThread, KEY } from "../export/export-files.test-kit.ts";
import { office, router } from "../files/files.test-kit.ts";
import { fromArchive } from "./file-source.ts";
import { filesToImport } from "./import-files.ts";
import { openWithFiles } from "./open-export.ts";
import { contentsToImport, previewRows } from "./preview.ts";
import type { SaveBatch } from "./run.ts";

// Review of #195: an import whose files find no room, how much of them it holds, and what it says
type Attach = (name: string, bytes: Uint8Array) => Field;
const exportOf = async (contents: ((attach: Attach) => EntryContent)[]) => {
  const key = await archiveKey(KEY);
  const ids: Uint8Array[] = [];
  const all: Uint8Array[] = [];
  const attach: Attach = (name, bytes) => {
    const { secret, chunks } = sealAttachment(bytes, archivePlace(key.salt));
    ids.push(secret.id);
    all.push(...chunks);
    return attachmentField({ name, type: "" }, secret);
  };
  const vaults = [{ name: "", entries: contents.map((make) => make(attach)) }];
  const start = writeArchiveIndex(key, { version: 1, exportedAt: 0, vaults }, ids);
  return new Blob([start, ...all] as BlobPart[]);
};
const withOne = (name: string) => (attach: Attach) => ({
  ...router,
  title: name,
  fields: [...router.fields, attach(`${name}.txt`, new TextEncoder().encode(name))],
});
const four = () => exportOf(["Eins", "Zwei", "Drei", "Vier"].map(withOne));
const noRoom = (async () =>
  Response.json(
    { error: "limit", limit: "attachments" },
    { status: 403 },
  )) as unknown as typeof fetch;
const saved: SaveBatch = async (batch) => ({
  ok: true,
  value: { saved: batch.map(() => "x"), unsaved: 0 },
});

describe("an import once the storage is full", () => {
  it("still ends when the person cancels, and says so", async () => {
    const stop = new AbortController();
    const outcome = await importInto(await office(), await four(), {
      stop,
      fetch: noRoom,
      save: (batch) => {
        // „Abbrechen“ while the first entry is written
        stop.abort();
        return saved(batch);
      },
    });
    expect(outcome).toMatchObject({ imported: 1, unsaved: 3, error: "stopped" });
  }, 30_000);

  it("goes on counting the entries to the last one", async () => {
    const seen: number[] = [];
    const outcome = await importInto(await office(), await four(), {
      fetch: noRoom,
      save: saved,
      onWritten: (written) => seen.push(written),
    });
    expect(outcome.missing.map((file) => file.why)).toEqual(Array(4).fill("attachments"));
    expect([...new Set(seen)]).toEqual([0, 1, 2, 3, 4]);
  }, 30_000);
});

describe("what an import holds and tells", () => {
  it("lets go of a file's sealed chunks once it is uploaded", async () => {
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;
    const file = await exportOf([
      (attach) => ({
        ...router,
        fields: Array.from({ length: 6 }, (_, n) => attach(`${n}`, new Uint8Array(3 << 20))),
      }),
    ]);
    const sealed: WeakRef<Uint8Array>[] = [];
    const alive: number[] = [];
    const work = (async (job, signal) => {
      const answer = await inThread(job as never, signal);
      if ("chunks" in answer) sealed.push(new WeakRef(answer.chunks[0] as Uint8Array));
      return answer;
    }) as typeof inThread;
    const fetch = (async (_: string, init: RequestInit = {}) => {
      if (init.method !== "POST") return Response.json({ next: 1 });
      await new Promise((resolve) => setTimeout(resolve, 20));
      gc();
      alive.push(sealed.filter((chunk) => chunk.deref()).length);
      return Response.json({ next: 0 }, { status: 201 });
    }) as unknown as typeof globalThis.fetch;
    await importInto(await office(), file, { fetch, work, save: saved });
    expect(alive).toHaveLength(6);
    expect(Math.max(...alive)).toBeLessThanOrEqual(2);
  }, 60_000);

  it("does not take a login with a code and a file for a bare code, which would lose the file", async () => {
    const totp = "otpauth://totp/GitHub:jonas?secret=JBSWY3DPEHPK3PXP&issuer=GitHub";
    const username = {
      id: "username",
      name: "Benutzername",
      value: "jonas",
      kind: "text",
    } as const;
    const file = await exportOf([
      (attach) => ({
        ...router,
        title: "GitHub",
        fields: [
          username,
          { id: "totp", name: "Einmalcode", value: totp, kind: "totp" },
          attach("Codes.txt", new Uint8Array(4)),
        ],
      }),
    ]);
    const opened = await openWithFiles(file, KEY);
    if (!opened?.ok) throw new Error("not opened");
    const { entries, ...files } = opened.value;
    const login = {
      id: "A".repeat(22),
      type: "login",
      title: "GitHub",
      fields: [username],
    } as const;
    const rows = previewRows(entries, [{ ...login, username: "jonas", website: "" }]);
    const choices = { take: new Set([0]), foldersAsTags: false, targets: new Map() };
    const [write] = contentsToImport(entries, rows, choices);
    if (write?.kind !== "new") throw new Error("the file is lost");
    expect(filesToImport([write.content], fromArchive(files))).toMatchObject({
      count: 1,
      absent: 0,
    });
  }, 30_000);
});
