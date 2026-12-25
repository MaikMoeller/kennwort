/**
 * One thing a person saves, tried until the server takes it. A try without an answer may have
 * reached the server all the same (lost-answers.ts): the next one is then the same entry, not a
 * second one, and starts from what the first one stored instead of taking it for someone else's.
 */
import { type EditBase, type EntryContent, encodeBytes } from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import type { EntryStore } from "./entry-store.ts";
import type { Unwritten, Written } from "./entry-writes.ts";
import type { Unanswered } from "./lost-answers.ts";

export type Tries = {
  /** A new entry's ID in each vault it was sent to */
  ids: Map<string, string>;
  /** What each changed entry was when the first try began */
  opened: Map<string, EditBase>;
  unanswered: Unanswered[];
};
export const newTries = (): Tries => ({ ids: new Map(), opened: new Map(), unanswered: [] });

const newIdIn = ({ ids }: Tries, vaultIdText: string) => {
  const id = ids.get(vaultIdText) ?? encodeBytes(randomBytes(16));
  ids.set(vaultIdText, id);
  return id;
};

/** What was tried: `from` is what the content was made from, nothing for a new entry */
export type Tried = { from: EditBase | undefined; content: EntryContent | undefined };

/**
 * Saves a new entry, or a change to the one opened, now or not at all; `make` gives the content from
 * what the save starts from
 */
export const saveTry = async (
  store: Pick<EntryStore, "save" | "startOf">,
  tries: Tries,
  vaultIdText: string,
  opened: (EditBase & { idText: string }) | undefined,
  make: (from: EntryContent | undefined) => EntryContent,
): Promise<{ saved: Written | Unwritten } & Tried> => {
  const id = opened?.idText ?? newIdIn(tries, vaultIdText);
  if (opened && !tries.opened.has(id)) tries.opened.set(id, opened);
  const first = tries.opened.get(id);
  const start =
    tries.unanswered.length > 0
      ? await store.startOf(vaultIdText, id, first, tries.unanswered)
      : ({ ok: true, value: first } as const);
  if (!start.ok) return { saved: start, from: undefined, content: undefined };
  const from = start.value;
  const content = make(from?.content);
  const saved = await store.save(vaultIdText, content, id, from);
  if (!saved.ok && saved.sent) tries.unanswered.push(saved.sent);
  return { saved, from, content };
};
