/**
 * Taking an attached file along to another entry (#195, P-29): its chunks are bound to the entry
 * they were sealed for (F-16), so a move downloads and checks the whole file, seals it under a new
 * key for the entry in the target and uploads it. Loaded with the first move that needs it.
 */
import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import {
  type Connection,
  cancelAttachment,
  downloadAttachment,
  readAttachment,
} from "@kennwort/core";
import type { FileWork } from "./in-worker.ts";
import { reseal, uploadSealed } from "./reseal.ts";

type Deps = { connection: () => Connection | undefined; work: FileWork };
type Carried = Awaited<ReturnType<FileCarrier["carry"]>>;
const failed = (error: Extract<Carried, { ok: false }>["error"]): Carried => ({ ok: false, error });

export const carryFiles = ({ connection, work }: Deps): Pick<FileCarrier, "carry" | "drop"> => {
  const carry: FileCarrier["carry"] = async (field, from, to, signal) => {
    const server = connection();
    if (!server) return failed("unreachable");
    const chunks = (id: Uint8Array, size: number) =>
      downloadAttachment(server, from, { id, size }, false, { signal });
    const sealed = await reseal(work, field, from, to, chunks, signal);
    if (!sealed.ok) return failed(sealed.error === "no-worker" ? "unreachable" : "unreadable");
    const done = await uploadSealed(server, to, sealed.value, signal);
    return done.ok ? { ok: true, value: sealed.value.field } : failed("no-room");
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
