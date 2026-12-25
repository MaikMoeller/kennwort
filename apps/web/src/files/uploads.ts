/**
 * Attaching files (#195, docs/sicherheitsdesign.md P-29), one after the other: sealed on this device,
 * uploaded whole, and only then named in the entry, so no entry ever points to a file that is not
 * there. What fails stays in the list to be tried again, where it goes on instead of starting anew;
 * what is cancelled is taken off the server, or falls to its sweep. Nothing waits for a connection:
 * a file of 25 MiB does not belong into a queue on this device.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { fileLabel } from "@kennwort/client/entries/entry-files.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import {
  attachmentField,
  cancelAttachment,
  type Field,
  MAX_ATTACHMENT_SIZE,
  type UploadRefusal,
  uploadAttachment,
} from "@kennwort/core";
import { createItems, type FileDeps, placeOf } from "./file-deps.ts";
import type { WorkError } from "./file-work.ts";

export type UploadError = "too-large" | "unreachable" | UploadRefusal | WorkError | SaveError;
export type Upload = {
  key: string;
  entry: string;
  name: string;
  size: number;
  step: "waiting" | "sealing" | "uploading" | "saving" | "failed";
  percent: number;
  error?: UploadError | undefined;
};
type Sealed = { field: Field; id: Uint8Array; chunks: Uint8Array[] };
/** What the list does not show: the file, how to stop it, and how far a retry can go on from */
type Job = {
  key: string;
  entry: ShownEntry;
  file: File;
  stop: AbortController;
  sealed?: Sealed;
  /** The server has all of it; what is left is to name it in the entry */
  whole?: boolean;
};
type Patch = (key: string, change: Partial<Upload>) => void;

const seal = async (deps: FileDeps, job: Job): Promise<Sealed | WorkError> => {
  const place = placeOf(job.entry);
  if (!place) return "unreadable-file";
  const sealed = await deps.work({ kind: "seal", file: job.file, place }, job.stop.signal);
  if (!sealed.ok) return sealed.error;
  const { secret, chunks } = sealed;
  // The name is cleaned here already: other apps may show it as it stands in the entry
  const field = attachmentField({ name: fileLabel(job.file), type: job.file.type }, secret);
  secret.key.fill(0);
  return { field, id: secret.id, chunks };
};

/** Uploads what the server does not have yet; gives why it takes none of it */
const upload = async (deps: FileDeps, job: Job, sealed: Sealed, patch: Patch) => {
  const connection = deps.connection();
  const place = placeOf(job.entry);
  if (!connection || !place) return "unreachable";
  patch(job.key, { step: "uploading", percent: 0 });
  const done = await uploadAttachment(connection, place, sealed, {
    signal: job.stop.signal,
    onProgress: (chunk, total) =>
      patch(job.key, { percent: Math.round((100 * chunk) / Math.max(total, 1)) }),
  });
  if (!done.ok) return done.error;
  job.whole = true;
  return undefined;
};

/** Seals, uploads and names one file, each step only if it is still to do; gives what stopped it */
const attach = async (deps: FileDeps, job: Job, patch: Patch): Promise<UploadError | undefined> => {
  if (!job.sealed) {
    patch(job.key, { step: "sealing" });
    const sealed = await seal(deps, job);
    if (typeof sealed === "string") return sealed;
    job.sealed = sealed;
  }
  const refused = job.whole ? undefined : await upload(deps, job, job.sealed, patch);
  if (refused) return refused;
  patch(job.key, { step: "saving" });
  const saved = await deps.addFile(job.entry.vault, job.entry.id, job.sealed.field);
  if (saved.ok) return undefined;
  // The server let go of an upload that waited too long: the next try uploads it again
  if (saved.error === "missing-file") job.whole = false;
  return saved.error;
};

export const createUploads = (deps: FileDeps, onAdded: (name: string) => void) => {
  const list = createItems<Upload>();
  const jobs = new Map<string, Job>();
  const queue = { last: Promise.resolve(), count: 0 };

  const run = async (job: Job) => {
    if (job.stop.signal.aborted) return;
    const error = await attach(deps, job, list.patch).catch(() => "unreachable" as const);
    if (job.stop.signal.aborted) return;
    if (error) {
      list.patch(job.key, { step: "failed", error });
      return;
    }
    jobs.delete(job.key);
    list.drop(job.key);
    onAdded(fileLabel(job.file));
  };
  const enqueue = (job: Job) => {
    list.patch(job.key, { step: "waiting", percent: 0, error: undefined });
    queue.last = queue.last.then(() => run(job));
    return queue.last;
  };
  const add = (entry: ShownEntry, file: File) => {
    const key = `upload-${queue.count++}`;
    const shown = { key, entry: entry.id, name: fileLabel(file), size: file.size, percent: 0 };
    // Told before a byte of it is read
    if (file.size > MAX_ATTACHMENT_SIZE)
      return list.add({ ...shown, step: "failed", error: "too-large" });
    const job: Job = { key, entry, file, stop: new AbortController() };
    jobs.set(key, job);
    list.add({ ...shown, step: "waiting" });
    void enqueue(job);
  };
  /** Takes back what the server has of an upload; if that fails, the server drops it after a day */
  const takeBack = async ({ entry, sealed }: Job) => {
    const [connection, place] = [deps.connection(), placeOf(entry)];
    if (sealed && connection && place) await cancelAttachment(connection, place, sealed.id);
  };
  return {
    uploads: list.items,
    addFiles: (entry: ShownEntry, files: readonly File[]) => {
      for (const file of files) add(entry, file);
    },
    /** Goes on with a failed one; not with a file that is too large */
    retry: (key: string) => {
      const job = jobs.get(key);
      if (job) void enqueue(job);
    },
    /** Ends one that runs, or drops a failed one from the list */
    cancel: (key: string) => {
      const job = jobs.get(key);
      jobs.delete(key);
      list.drop(key);
      if (!job) return;
      job.stop.abort();
      void takeBack(job).catch(() => {});
    },
    /** Whether leaving the page would lose an upload */
    busy: () => list.items().some((one) => one.step !== "failed"),
    /** The app locks: every worker and request ends, nothing of the files stays */
    close: () => {
      for (const job of jobs.values()) job.stop.abort();
      jobs.clear();
      list.clear();
    },
  };
};
export type Uploads = ReturnType<typeof createUploads>;
