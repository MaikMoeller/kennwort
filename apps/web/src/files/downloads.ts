/**
 * Opening attached files (#195, F-16, P-29): the sealed chunks come from the server, a web worker
 * checks all of them against the entry and gives the whole file or none of it. Only then is it
 * handed to the browser as a download, or shown (preview.ts); the plaintext is overwritten after.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { fileField, referenceOf, type ShownFile } from "@kennwort/client/entries/entry-files.ts";
import { downloadAttachment } from "@kennwort/core";
import { createSignal } from "solid-js";
import { createItems, type FileDeps, placeOf } from "./file-deps.ts";
import type { WorkError } from "./file-work.ts";
import { previewOf } from "./preview.ts";

export type DownloadError =
  | "unreachable"
  /** The server has no such file, or not for this account */
  | "missing"
  | "damaged"
  | "newer"
  /** Opened and genuine, but nothing the app shows */
  | "no-preview"
  | WorkError;
export type Download = {
  /** The file's field; the same file is opened once at a time */
  key: string;
  entry: string;
  step: "loading" | "checking" | "failed";
  percent: number;
  error?: DownloadError | undefined;
};
export type Shown = { entry: string; name: string } & (
  | { kind: "image"; bitmap: ImageBitmap }
  | { kind: "text"; text: string }
);
type Got = { ok: true; bytes: Uint8Array } | { ok: false; error: DownloadError };

const load = async (
  deps: FileDeps,
  entry: ShownEntry,
  fieldId: string,
  signal: AbortSignal,
  patch: (change: Partial<Download>) => void,
): Promise<Got> => {
  const content = deps.contentOf(entry);
  const field = content && fileField(content, fieldId);
  if (!field) return { ok: false, error: "missing" };
  const reference = referenceOf(field);
  if (!reference.ok) return reference;
  const [connection, place] = [deps.connection(), placeOf(entry)];
  if (!connection || !place) return { ok: false, error: "unreachable" };
  const { id, key, digest, size } = reference.value;
  const shared = entry.sharedBy !== undefined;
  const chunks = await downloadAttachment(connection, place, { id, size }, shared, {
    signal,
    onProgress: (chunk, total) => patch({ percent: Math.round((100 * chunk) / total) }),
  });
  if (!chunks) return { ok: false, error: "missing" };
  patch({ step: "checking" });
  const secret = { id, key, digest, size };
  const opened = await deps.work({ kind: "open", secret, place, chunks }, signal);
  key.fill(0);
  return opened;
};

export const createDownloads = (deps: FileDeps) => {
  const list = createItems<Download>();
  const running = new Map<string, AbortController>();
  const [shown, setShown] = createSignal<Shown>();
  // A plain mirror: the pixels are given back when the next image comes or the app locks
  const onScreen = { now: undefined as Shown | undefined };
  const show = (next: Shown | undefined) => {
    if (onScreen.now?.kind === "image") onScreen.now.bitmap.close();
    onScreen.now = next;
    setShown(next);
  };

  /** Opens a file for `use`, which may say what is wrong with it; the bytes are gone after */
  const open = async (
    entry: ShownEntry,
    file: ShownFile,
    use: (bytes: Uint8Array, signal: AbortSignal) => Promise<DownloadError | undefined>,
  ) => {
    const key = file.fieldId;
    if (running.has(key)) return;
    const stop = new AbortController();
    running.set(key, stop);
    list.add({ key, entry: entry.id, step: "loading", percent: 0 });
    const patch = (change: Partial<Download>) => list.patch(key, change);
    const attempt = async () => {
      const got = await load(deps, entry, key, stop.signal, patch);
      if (!got.ok) return got.error;
      try {
        return stop.signal.aborted ? undefined : await use(got.bytes, stop.signal);
      } finally {
        got.bytes.fill(0);
      }
    };
    const error = await attempt().catch(() => "unreachable" as const);
    // Cancelled, and perhaps started again since: this try has no say any more
    if (stop.signal.aborted) return;
    running.delete(key);
    if (error) patch({ step: "failed", error });
    else list.drop(key);
  };

  return {
    downloads: list.items,
    shown,
    closeShown: () => show(undefined),
    save: (entry: ShownEntry, file: ShownFile) =>
      open(entry, file, async (bytes) => {
        deps.save?.(bytes, file.name);
        return undefined;
      }),
    view: (entry: ShownEntry, file: ShownFile) =>
      open(entry, file, async (bytes, signal) => {
        const preview = previewOf(file.name, bytes);
        if (!preview) return "no-preview";
        const at = { entry: entry.id, name: file.name };
        if (preview.kind === "text") {
          show({ ...at, ...preview });
          return undefined;
        }
        const image = new Blob([bytes as BlobPart], { type: preview.type });
        const bitmap = await deps.decode(image).catch(() => undefined);
        if (!bitmap) return "no-preview";
        // Locked or cancelled while it was decoded: nothing comes on screen
        if (signal.aborted) bitmap.close();
        else show({ ...at, kind: "image", bitmap });
        return undefined;
      }),
    cancel: (key: string) => {
      running.get(key)?.abort();
      running.delete(key);
      list.drop(key);
    },
    close: () => {
      for (const stop of running.values()) stop.abort();
      running.clear();
      list.clear();
      show(undefined);
    },
  };
};
export type Downloads = ReturnType<typeof createDownloads>;
