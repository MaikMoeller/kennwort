/**
 * What client and server say to each other about an attached file (docs/sicherheitsdesign.md, P-29,
 * #195): the server knows its ID and its padded length, and from the length how many sealed chunks
 * there are and how long each is (F-16). It checks nothing else of them; the client's digest does.
 */
import {
  ATTACHMENT_CHUNK_LENGTH,
  ATTACHMENT_CHUNK_OVERHEAD,
  ATTACHMENT_ID_LENGTH,
  attachmentLength,
} from "@kennwort/crypto";
import { z } from "zod";
import { bytes } from "./bytes.ts";
import { ConflictWire, EntryRecord } from "./record.ts";

/**
 * An upload about to begin. Only a length some file is padded to: any other would tell the server
 * more of the file's size than it may know
 */
export const AttachmentAnnouncement = z.object({
  id: bytes(ATTACHMENT_ID_LENGTH),
  length: z
    .number()
    .int()
    .refine((length) => attachmentLength(length) === length),
});

/**
 * A record as it is pushed, with every file this version names beside it. A client that knows
 * nothing of files names none and leaves the key out; then their set stays as it was
 */
export const PushedRecord = EntryRecord.extend({
  attachments: z.array(bytes(ATTACHMENT_ID_LENGTH)).optional(),
});

/** An upload goes on with this chunk: the answer to its announcement and to every chunk */
export const UploadProgressWire = z.object({ next: z.number().int().nonnegative() });
/** Why a chunk was not stored: one before it is missing, or another one is there already */
export const ChunkRefusedWire = z.union([
  UploadProgressWire.extend({ error: z.literal("order") }),
  z.object({ error: z.literal("different") }),
]);
/** Files the pushed version names that the server does not have whole, so it stored nothing */
export const MissingAttachmentsWire = ConflictWire.extend({
  error: z.literal("attachments"),
  missing: z.array(bytes(ATTACHMENT_ID_LENGTH)),
});

/** How many chunks a file of this padded length has */
export const chunkTotal = (length: number) => Math.ceil(length / ATTACHMENT_CHUNK_LENGTH);

/** How long the sealed chunk with this number is; undefined for one the file does not have */
export const chunkLength = (length: number, index: number) =>
  index < chunkTotal(length)
    ? Math.min(length - index * ATTACHMENT_CHUNK_LENGTH, ATTACHMENT_CHUNK_LENGTH) +
      ATTACHMENT_CHUNK_OVERHEAD
    : undefined;

/** The number of a chunk as an address names it, written in one way only; NaN, no chunk, if not */
export const chunkIndex = (text: string) =>
  /^(0|[1-9]\d{0,6})$/.test(text) ? Number(text) : Number.NaN;
