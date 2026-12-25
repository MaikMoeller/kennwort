/**
 * Files taken out of an entry (docs/sicherheitsdesign.md, P-29, #195). The entry remembers name and
 * reference in its history, inside the same ciphertext, so its members can still open the file while
 * the server keeps it: 30 days after the version that dropped it. No field stands for such a file
 * any more, so no version claims it, and whatever shows earlier values finds no field to show it under.
 */
import { z } from "zod";
import { attachmentIds, isAttachment } from "./attachment.ts";
import { encodeBytes } from "./bytes.ts";
import type { EntryContent, Field } from "./content.ts";
import { parseJson } from "./record.ts";

/** As long as the server keeps a removed file (apps/server, attachment-sweep.ts) */
export const REMOVED_ATTACHMENT_SECONDS = 30 * 24 * 60 * 60;

type HistoryItem = EntryContent["history"][number];
const Removed = z.object({ name: z.string(), reference: z.string() });

const isKept = (item: HistoryItem, now: number) =>
  now - item.replacedAt < REMOVED_ATTACHMENT_SECONDS;

/**
 * The content without this file; the history has it from now on (Unix seconds) and lets go of files
 * the server has deleted meanwhile. Any other field stays as it is.
 */
export const removeAttachment = (
  content: EntryContent,
  fieldId: string,
  now: number,
): EntryContent => {
  const field = content.fields.find((one) => one.id === fieldId);
  if (!field || !isAttachment(field)) return content;
  const value = JSON.stringify({ name: field.name, reference: field.value });
  return {
    ...content,
    fields: content.fields.filter((one) => one !== field),
    history: [
      ...content.history.filter((item) => !isAttachment({ id: item.fieldId }) || isKept(item, now)),
      { fieldId, value, replacedAt: now },
    ],
  };
};

/** The field a history item was, undefined for an earlier value of any other field */
const fieldOf = (item: HistoryItem): Field | undefined => {
  if (!isAttachment({ id: item.fieldId })) return undefined;
  const json = parseJson(item.value);
  const removed = Removed.safeParse(json.ok ? json.value : undefined);
  if (!removed.success) return undefined;
  const { name, reference } = removed.data;
  return { id: item.fieldId, name, value: reference, kind: "secret" };
};

/**
 * The files taken out of the entry that the server still has at `now`, the last one first; not one
 * the entry names again, and each once if two devices took it out
 */
export const removedAttachments = (
  content: EntryContent,
  now: number,
): { field: Field; removedAt: number }[] => {
  const named = new Set(attachmentIds(content).map(encodeBytes));
  const removed = content.history
    .filter((item) => isKept(item, now))
    .flatMap((item) => {
      const field = fieldOf(item);
      return field ? [{ field, removedAt: item.replacedAt }] : [];
    })
    .filter(({ field }) =>
      attachmentIds({ fields: [field] }).every((id) => !named.has(encodeBytes(id))),
    )
    .sort((a, b) => b.removedAt - a.removedAt);
  return [...new Map(removed.map((one) => [one.field.id, one])).values()];
};
