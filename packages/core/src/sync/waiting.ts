/** A form's save meets a change to the same entry that waits on this device (issue #321) */
import { type EntryContent, mergeContent } from "./content.ts";
import type { EditBase } from "./device.ts";

type Change = { base: EditBase; content: EntryContent };

/**
 * One change out of the waiting one and the form's, from what the form started from: the sync then
 * takes in what others changed since. Both changes are this person's: where they changed the same
 * field, the form's value stays, as they typed it last, and the waiting one goes into the history.
 */
export const joined = (waiting: Change, form: Change, now: number): Change => {
  const { base } = form;
  // What waits, on top of what the form started from, whichever of the two is older
  const both = mergeContent(waiting.base.content, base.content, waiting.content, now);
  return { base, content: mergeContent(base.content, both, form.content, now) };
};
