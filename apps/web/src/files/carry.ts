/**
 * Taking an attached file along to another entry (#195, P-29): its chunks are bound to the entry
 * they were sealed for (F-16), so a move downloads and checks the whole file, seals it under a new
 * key for the entry in the target and uploads it. Loaded with the first move that needs it.
 */
import { fileLabel, referenceOf } from "@kennwort/client/entries/entry-files.ts";
import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import {
  attachmentField,
  type Connection,
  cancelAttachment,
  downloadAttachment,
  readAttachment,
  uploadAttachment,
} from "@kennwort/core";
import type { FileWork } from "./in-worker.ts";

type Deps = { connection: () => Connection | undefined; work: FileWork };
type Carried = Awaited<ReturnType<FileCarrier["carry"]>>;
const failed = (error: Extract<Carried, { ok: false }>["error"]): Carried => ({ ok: false, error });

export const carryFiles = ({ connection, work }: Deps): Pick<FileCarrier, "carry" | "drop"> => {
  const carry: FileCarrier["carry"] = async (field, from, to, signal) => {
    const reference = referenceOf(field);
    if (!reference.ok) return failed("unreadable");
    const { id, key, digest, size, type } = reference.value;
    const server = connection();
    if (!server) return failed("unreachable");
    const chunks = await downloadAttachment(server, from, { id, size }, false, { signal });
    if (!chunks) return failed("unreadable");
    const secret = { id, key, digest, size };
    const opened = await work({ kind: "open", secret, place: from, chunks }, signal);
    key.fill(0);
    if (!opened.ok) return failed(opened.error === "no-worker" ? "unreachable" : "unreadable");
    const file = new Blob([opened.bytes as BlobPart]);
    opened.bytes.fill(0);
    const sealed = await work({ kind: "seal", file, place: to }, signal);
    if (!sealed.ok) return failed("unreachable");
    const value = attachmentField({ name: fileLabel(field), type }, sealed.secret);
    sealed.secret.key.fill(0);
    const upload = { id: sealed.secret.id, chunks: sealed.chunks };
    const done = await uploadAttachment(server, to, upload, { signal }).catch((error: unknown) => {
      // What of it is on the server takes room until it is taken back, or a day has passed
      void cancelAttachment(server, to, upload.id).catch(() => {});
      throw error;
    });
    return done.ok ? { ok: true, value } : failed("no-room");
  };
  return {
    carry: (...file) => carry(...file).catch(() => failed("unreachable")),
    drop: async (place, files) => {
      const server = connection();
      for (const file of files) {
        const read = readAttachment(file);
        if (server && read?.ok) await cancelAttachment(server, place, read.value.id);
      }
    },
  };
};
