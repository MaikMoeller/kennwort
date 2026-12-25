/**
 * A file attached to an entry (docs/sicherheitsdesign.md, F-16 and P-29, #195). The entry holds
 * all the server must not see as an ordinary secret field: its ID starts with `attachment:`, its
 * name is the file's name, its value a JSON reference with key, digest, type and size. Not as a key of its own beside the fields: a client from before #195 parses the content
 * with a schema that drops keys it does not know, so its next write would lose every file; a field
 * it keeps, like the expiry day (expiry.ts). A secret field, so it stays masked there, out of the
 * search, and marked "to change" when someone leaves (P-11).
 *
 * The value never changes: another state of the file is another attachment, so a merge (P-21) of
 * two devices keeps the files of both.
 */
import {
  ATTACHMENT_ID_LENGTH,
  ATTACHMENT_V1,
  type AttachmentPlace,
  type AttachmentSecret,
  DIGEST_LENGTH,
  KEY_LENGTH,
  sealAttachment,
} from "@kennwort/crypto";
import { z } from "zod";
import { err, ok, type Result } from "../result.ts";
import { bytes, encodeBytes } from "./bytes.ts";
import type { EntryContent, Field } from "./content.ts";
import { parseJson } from "./record.ts";

export const ATTACHMENT_FIELD = "attachment:";
/** The largest file a client attaches unless told otherwise; the format itself has no such limit */
export const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;

/** What the entry says of a file; `type` is the media type the device named, never to be trusted */
export type Attachment = AttachmentSecret & { name: string; type: string };

const Versioned = z.object({ version: z.number() });
const Reference = z.object({
  id: bytes(ATTACHMENT_ID_LENGTH),
  key: bytes(KEY_LENGTH),
  digest: bytes(DIGEST_LENGTH),
  type: z.string(),
  size: z.number().int().nonnegative(),
});

/**
 * Whether a field stands for a file, by its ID alone, so also one this client cannot read. Its value
 * holds the file's key: whatever takes fields out of the vault as text leaves such a field out.
 */
export const isAttachment = (field: Pick<Field, "id">) => field.id.startsWith(ATTACHMENT_FIELD);

/** Seals the file for this entry: the field to add to its content, and the chunks to upload */
export const attachFile = (
  file: { name: string; type: string; bytes: Uint8Array },
  place: AttachmentPlace,
  maxSize = MAX_ATTACHMENT_SIZE,
): Result<{ field: Field; id: Uint8Array; chunks: Uint8Array[] }, "too-large"> => {
  if (file.bytes.length > maxSize) return err("too-large");
  const { secret, chunks } = sealAttachment(file.bytes, place);
  return ok({ field: attachmentField(file, secret), id: secret.id, chunks });
};

/** The field an entry names a sealed file with; sealing may have happened elsewhere (a web worker) */
export const attachmentField = (
  file: { name: string; type: string },
  secret: AttachmentSecret,
): Field => {
  const id = encodeBytes(secret.id);
  const value = JSON.stringify({
    version: ATTACHMENT_V1,
    id,
    key: encodeBytes(secret.key),
    digest: encodeBytes(secret.digest),
    type: file.type,
    size: secret.size,
  });
  return { id: `${ATTACHMENT_FIELD}${id}`, name: file.name, value, kind: "secret" };
};

/**
 * The attachment a field stands for, undefined for any other field. The ID counts that the value
 * names, not the field's: a merge may keep a renamed field twice (`id~time`, content.ts).
 */
export const readAttachment = (
  field: Field,
): Result<Attachment, "not-json" | "malformed" | "unknown-version"> | undefined => {
  if (!isAttachment(field)) return undefined;
  const json = parseJson(field.value);
  if (!json.ok) return json;
  const versioned = Versioned.safeParse(json.value);
  if (!versioned.success) return err("malformed");
  if (versioned.data.version !== ATTACHMENT_V1) return err("unknown-version");
  const reference = Reference.safeParse(json.value);
  if (!reference.success) return err("malformed");
  return ok({ ...reference.data, name: field.name });
};

/** The ID in the field's own ID, before what a merge may have added to it (`id~time`, content.ts) */
const idInFieldId = (field: Field) => {
  const id = bytes(ATTACHMENT_ID_LENGTH).safeParse(
    field.id.slice(ATTACHMENT_FIELD.length).split("~")[0],
  );
  return id.success ? id.data : undefined;
};

/**
 * The files an entry names, each once: what the server is told beside every version (P-29). A
 * reference this client cannot read, from a later version of the format, counts by the field's ID:
 * left out, the server would take the file for a removed one and delete it.
 */
export const attachmentIds = (content: Pick<EntryContent, "fields">): Uint8Array[] => {
  const ids = content.fields.flatMap((field) => {
    const read = readAttachment(field);
    if (!read) return [];
    const id = read.ok ? read.value.id : idInFieldId(field);
    return id ? [id] : [];
  });
  return [...new Map(ids.map((id) => [encodeBytes(id), id])).values()];
};

/**
 * The content without its files, for an entry written anew elsewhere (import, handover): each file
 * is sealed for its entry (F-16), so the reference would open nothing there, and the server
 * takes no version that names a file it does not have. Nor with those taken out of it before
 */
export const withoutAttachments = (content: EntryContent): EntryContent => ({
  ...content,
  fields: content.fields.filter((field) => !isAttachment(field)),
  history: content.history.filter((item) => !isAttachment({ id: item.fieldId })),
});
