/**
 * Ticking off a file that is "to change" (docs/sicherheitsdesign.md, P-11 and P-29, #195). A mark
 * goes once its field has another value, but a file such as a contract has none: someone who may
 * edit says by hand that it needs nothing. Only for files: a password someone knew is changed.
 */
import { idKey } from "../membership/verify-log.ts";
import { isAttachment } from "./attachment.ts";
import { marksOf, withMarks } from "./change-marks.ts";
import type { EntryContent } from "./content.ts";
import { type Device, edit } from "./device.ts";

const withoutMark = (content: EntryContent, fieldId: string) =>
  withMarks(
    content,
    marksOf(content).flatMap((mark) => {
      const fields = mark.fields.filter((id) => id !== fieldId);
      return fields.length > 0 ? [{ ...mark, fields }] : [];
    }),
  );

/** Queues the entry without this file in its change marks; every other mark stays */
export const tickOff = (device: Device, entryId: Uint8Array, fieldId: string): Device => {
  const same = (other: Uint8Array) => idKey(other) === idKey(entryId);
  const queued = device.queue.find((op) => same(op.entryId));
  const content = queued?.content ?? device.known.get(idKey(entryId))?.content;
  if (!content || !isAttachment({ id: fieldId })) return device;
  // Past the marks `edit` carries over: this is the one change that is about them
  const edited = edit(device, entryId, content);
  return {
    ...edited,
    queue: edited.queue.map((op) =>
      same(op.entryId) && !op.gone ? { ...op, content: withoutMark(op.content, fieldId) } : op,
    ),
  };
};
