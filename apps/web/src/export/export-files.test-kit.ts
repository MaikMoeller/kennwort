// The export with files in the web tests (#195): Büro with files at its entries, taken out through
// the whole export and read back in through the whole import, against a server in memory
import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import type { EntryContent, ExportFormat, ImportedEntry } from "@kennwort/core";
import { flush } from "solid-js";
import { work } from "../files/file-work.ts";
import type { Office } from "../files/files.test-kit.ts";
import type { FileWork } from "../files/in-worker.ts";
import { type FileSource, fromArchive } from "../import/file-source.ts";
import { importWithFiles } from "../import/import-files.ts";
import { openWithFiles } from "../import/open-export.ts";
import type { SaveBatch } from "../import/run.ts";
import { type ExportDeps, type ExportFile, runExport } from "./export.ts";
import type { ExportRun } from "./export-files.ts";

export const KEY = "Pumpe Kessel Rohr";
export const NOW = Date.UTC(2026, 10, 22, 12);
export const inThread = ((job, signal) => {
  signal.throwIfAborted();
  // As a message copies it; the test DOM's Blobs cannot be cloned
  return work(job.kind === "open" ? structuredClone(job) : job);
}) as FileWork;
export const connectionOf = (o: Office) => ({ fetch: o.fetch, baseUrl: "", token: "t" });

const exportDeps = (o: Office, more: Partial<ExportDeps> = {}) => {
  const saved: ExportFile[] = [];
  const order: string[] = [];
  flush();
  const own = o.store.entries().filter((entry) => entry.vaultIdText === o.buero);
  const deps: ExportDeps = {
    vaults: () => [
      {
        idText: o.buero,
        name: "Büro", // i18n-ignore: sample data
        entries: own.map((entry) => entry.content),
        ids: own.map((entry) => entry.idText),
      },
    ],
    audit: async (subject) => {
      order.push(`audit ${subject}`);
      return true;
    },
    watchLock: () => () => false,
    save: (file) => {
      order.push(`save ${file.name}`);
      // As the browser takes it, before the bytes are overwritten
      saved.push({ ...file, bytes: file.bytes.slice() });
    },
    files: { connection: () => connectionOf(o), work: inThread, wait: async () => {} },
    now: () => NOW,
    newId: () => "BwcHBwcHBwcHBwcHBwcHBw",
    ...more,
  };
  return { deps, saved, order };
};

/** Exports Büro with its files; gives the file as it would lie on the disk */
export const exportOffice = async (
  o: Office,
  more: Partial<ExportDeps> = {},
  run: Partial<ExportRun> = {},
  format: ExportFormat = "kennwort-json",
) => {
  const { deps, saved, order } = exportDeps(o, more);
  const outcome = await runExport(deps, {
    format,
    scope: { kind: "all" },
    passphrase: KEY,
    withFiles: { signal: new AbortController().signal, onProgress: () => {}, ...run },
  });
  const [first] = saved;
  const file = first && new Blob([first.bytes as BlobPart, ...(first.chunks ?? [])]);
  return { outcome, order, file, saved };
};

export type ImportMore = {
  save?: SaveBatch;
  fetch?: typeof fetch;
  stop?: AbortController;
  onFile?: (name: string) => void;
  onWritten?: (written: number) => void;
  work?: FileWork;
};
/** Imports the entries into Buchhaltung as the page does, every one of them, with their files */
export const importFrom = async (
  o: Office,
  entries: readonly ImportedEntry[],
  source: FileSource,
  more: ImportMore = {},
) => {
  const writes = entries.map(({ content }): ImportWrite => ({ kind: "new", content }));
  return importWithFiles(
    more.save ?? ((batch) => o.store.saveImport(o.books, batch)),
    writes,
    {
      deps: {
        connection: () => ({ ...connectionOf(o), fetch: more.fetch ?? o.fetch }),
        addFile: o.store.addFile,
        work: more.work ?? inThread,
        wait: async () => {},
      },
      vaultIdText: o.books,
      source,
    },
    {
      signal: (more.stop ?? new AbortController()).signal,
      onProgress: (written, name) => {
        more.onWritten?.(written);
        if (name !== undefined) more.onFile?.(name);
      },
    },
  );
};
/** The same with Kennwort's own export */
export const importInto = async (o: Office, file: Blob, more: ImportMore = {}) => {
  const opened = await openWithFiles(file, KEY);
  if (!opened?.ok) throw new Error(opened?.error ?? "no export with files");
  const { entries, ...files } = opened.value;
  return importFrom(o, entries, fromArchive(files), more);
};

/** What lies in Buchhaltung for someone who opens the app anew */
export const inBooks = async (o: Office) => {
  const store = await o.open();
  flush();
  return store
    .entries()
    .filter((entry) => entry.vaultIdText === o.books)
    .map(({ idText, content }): { vault: string; id: string; content: EntryContent } => ({
      vault: o.books,
      id: idText,
      content,
    }));
};
