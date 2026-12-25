/**
 * What the entry dialog edits (K-306 parts 2 and 5): the type, the title, the fields (the type's
 * own first in its order, then the owner's) and the tags. Read from stored content and written
 * back into it; the favorite rides along, and a replaced secret goes into the history.
 */

import type { LoginInput } from "@kennwort/client/entries/entries.ts";
import { historyAfter } from "@kennwort/client/entries/entry-history.ts";
import { type EntryType, fieldsOf, templateField } from "@kennwort/client/entries/entry-types.ts";
import { type EntryContent, EXPIRES_FIELD, isAttachment } from "@kennwort/core";

type StoredField = EntryContent["fields"][number];
/**
 * A field as the dialog shows it; `own` fields the owner named, may rename and remove; `added` ones
 * were added in this dialog, so one left without a name is dropped (a stored one is kept as it is)
 */
export type InputField = StoredField & { own: boolean; added?: boolean };
export type EntryInput = { type: EntryType; title: string; fields: InputField[]; tags: string[] };

/** The type's fields; a stored field keeps the kind it was stored with (review of K-306 part 2) */
const fromTemplate = (type: EntryType, stored: (id: string) => StoredField | undefined) =>
  fieldsOf(type).map(
    (t): InputField => ({
      id: t.id,
      name: t.label(),
      value: stored(t.id)?.value ?? "",
      kind: stored(t.id)?.kind ?? t.kind,
      own: false,
    }),
  );

export const newInput = (type: EntryType): EntryInput => ({
  type,
  title: "",
  fields: fromTemplate(type, () => undefined),
  tags: [],
});

/** A new login started from what someone typed elsewhere (K-802, saving from Android's autofill) */
export const loginInput = (login: LoginInput): EntryInput => {
  const values: Record<string, string> = {
    username: login.username,
    password: login.password,
    website: login.website,
  };
  // The template's names and kinds stay: a given value only fills the field in
  const fields = newInput("login").fields.map((f) => ({ ...f, value: values[f.id] ?? f.value }));
  return { type: "login", title: login.title, fields, tags: [] };
};

export const inputOf = (content: EntryContent): EntryInput => {
  const stored = (id: string) => content.fields.find((f) => f.id === id);
  const own = content.fields
    // Files are no fields to type in: they are attached and removed in the entry itself (P-29)
    .filter((f) => !templateField(content.type, f.id) && !isAttachment(f))
    .map((f) => ({ ...f, own: true }));
  return {
    type: content.type,
    title: content.title,
    fields: [...fromTemplate(content.type, stored), ...own],
    tags: content.tags,
  };
};

/**
 * Another type for a new entry: its fields take the values of fields with the same ID; a filled
 * field the new type does not have becomes the owner's own, so nothing typed is lost
 */
export const withType = (input: EntryInput, type: EntryType): EntryInput => {
  const field = (id: string) => input.fields.find((f) => f.id === id);
  // A field the new type has goes into its template field, own or not, so no ID comes twice
  const kept = input.fields.filter((f) => !templateField(type, f.id) && (f.own || f.value !== ""));
  return {
    type,
    title: input.title,
    fields: [...fromTemplate(type, field), ...kept.map((f) => ({ ...f, own: true }))],
    tags: input.tags,
  };
};

const trimmed = (field: InputField): StoredField => ({
  id: field.id,
  name: field.name.trim(),
  value: field.kind === "url" || field.kind === "email" ? field.value.trim() : field.value,
  kind: field.kind,
});

/** Folded for comparing tags: "Büro" and "büro" are the same tag */
const tagKey = (tag: string) => tag.trim().toLocaleLowerCase();

/** The tags with one more, trimmed and sorted; an empty one or one already there changes nothing */
export const withTag = (tags: readonly string[], tag: string): string[] => {
  const key = tagKey(tag);
  if (key === "" || tags.some((t) => tagKey(t) === key)) return [...tags];
  return [...tags, tag.trim()].sort((a, b) => a.localeCompare(b));
};

/** A field added in the dialog needs a name; „Läuft ab am“ (#193) is only stored with a day */
const isStored = (field: InputField) =>
  (!field.added || field.name.trim() !== "") && !(field.id === EXPIRES_FIELD && field.value === "");

/**
 * What the form gives for a stored entry's field: the stored one as it was if nothing was typed. The
 * form names the type's fields in the app's language and adds the ones the entry lacks; neither is a
 * change of the person's, and a merge would take it for one (issue #321).
 */
const asStored =
  (base: EntryContent | undefined) =>
  (field: InputField): StoredField[] => {
    if (!base) return [trimmed(field)];
    const stored = base.fields.find((f) => f.id === field.id);
    if (!stored) return field.own || field.value !== "" ? [trimmed(field)] : [];
    const name = field.own ? field.name : stored.name;
    const same = stored.name === name && stored.value === field.value && stored.kind === field.kind;
    return [same ? stored : trimmed({ ...field, name })];
  };

/**
 * The content to save; a field added in the dialog and left without a name is left out, and so
 * is an expiry without a day, so an entry that never expires is stored as before. `now`
 * (seconds, as the merge's) dates the secrets the change replaced. `base` is the entry as the form
 * opened with it; what came in meanwhile, files too (P-29), the sync merges in.
 */
export const contentOf = (
  input: EntryInput,
  base?: EntryContent,
  now = Math.floor(Date.now() / 1000),
): EntryContent => {
  const files = base?.fields.filter(isAttachment) ?? [];
  const fields = [...input.fields.filter(isStored).flatMap(asStored(base)), ...files];
  return {
    type: input.type,
    title: input.title.trim(),
    fields,
    tags: input.tags.reduce<string[]>(withTag, []),
    favorite: base?.favorite ?? false,
    history: historyAfter(base, fields, now),
  };
};
