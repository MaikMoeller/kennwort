/**
 * What a client reads of the server's answers about files (P-29). What it sends is in
 * attachment-wire.ts, of which it takes only types, so the web app starts without it (#275)
 */
import { ATTACHMENT_ID_LENGTH } from "@kennwort/crypto";
import { z } from "zod";
import { bytes } from "./bytes.ts";
import { ConflictWire } from "./record.ts";

/** An upload goes on with this chunk: the answer to its announcement and to every chunk */
export const UploadProgressWire = z.object({ next: z.number().int().nonnegative() });

/** Files the pushed version names that the server does not have whole, so it stored nothing */
export const MissingAttachmentsWire = ConflictWire.extend({
  error: z.literal("attachments"),
  missing: z.array(bytes(ATTACHMENT_ID_LENGTH)),
});
