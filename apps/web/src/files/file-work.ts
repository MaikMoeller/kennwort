/**
 * What the web worker for attached files does (#195, F-16): sealing or opening one file, so the
 * page stays usable meanwhile. It gets one job, answers and is ended (in-worker.ts). Of the file and
 * its key it overwrites every copy it made; what it hands over moves to the page, without a copy.
 */
import {
  type AttachmentOpenError,
  type AttachmentPlace,
  type AttachmentSecret,
  openAttachment,
  sealAttachment,
} from "@kennwort/crypto";

export type SealJob = { kind: "seal"; file: Blob; place: AttachmentPlace };
export type OpenJob = {
  kind: "open";
  secret: AttachmentSecret;
  place: AttachmentPlace;
  chunks: Uint8Array[];
};
/** no-worker: the worker itself could not be started; unreadable-file: gone or changed on the disk */
export type WorkError = "no-worker" | "unreadable-file" | AttachmentOpenError;
export type Failed = { ok: false; error: WorkError };
export type Sealed = { ok: true; secret: AttachmentSecret; chunks: Uint8Array[] };
export type Opened = { ok: true; bytes: Uint8Array };
export type Answer = Sealed | Opened | Failed;

const seal = async ({ file, place }: SealJob): Promise<Sealed | Failed> => {
  const read = await file.arrayBuffer().catch(() => undefined);
  if (!read) return { ok: false, error: "unreadable-file" };
  const plaintext = new Uint8Array(read);
  const sealed = sealAttachment(plaintext, place);
  plaintext.fill(0);
  return { ok: true, ...sealed };
};

const open = ({ secret, place, chunks }: OpenJob): Opened | Failed => {
  const opened = openAttachment(secret, place, chunks);
  secret.key.fill(0);
  return opened.ok ? { ok: true, bytes: opened.value } : opened;
};

export const work = async (job: SealJob | OpenJob): Promise<Answer> =>
  job.kind === "seal" ? seal(job) : open(job);

/** What moves with a message instead of being copied: the buffers of a file or of its chunks */
export const moved = (arrays: readonly Uint8Array[]): ArrayBuffer[] => [
  ...new Set(arrays.map((array) => array.buffer as ArrayBuffer)),
];
export const movedWith = (answer: Answer) =>
  !answer.ok ? [] : moved("bytes" in answer ? [answer.bytes] : answer.chunks);
