/**
 * The search over all entries (K-306 part 5): title, type, tags, the names of attached
 * files and the value of every field that
 * is not secret, without regard to case or accents, so "buro" finds "Büro". Secret values and TOTP
 * keys are never searched: typing a password must not show which entry holds it.
 */
import { isAttachment } from "@kennwort/core";
import type { ShownEntry } from "./entries/entries.ts";
import { typeLabel } from "./entries/entry-types.ts";

/** Only these kinds are searched; a kind this app does not know (another app's) is not */
const SEARCHED = new Set(["text", "url", "email", "note"]);

/** Lowercase without accents, ß as ss: what two texts are compared in */
export const folded = (text: string) =>
  // i18n-ignore: a letter to fold, not a text of the interface
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replaceAll("ß", "ss");

/** Everything of an entry the search looks at */
export const searchedTexts = (entry: ShownEntry): string[] => [
  entry.title,
  typeLabel(entry.type),
  ...entry.tags,
  ...(entry.files ?? []).map((file) => file.name),
  ...entry.fields.filter((f) => SEARCHED.has(f.kind) && !isAttachment(f)).map((f) => f.value),
];

/**
 * The folded texts of an entry, kept as long as the entry: every key press asks for all of them
 * again (#293). The line break parts them, and no word that is searched for holds one.
 */
const kept = new WeakMap<ShownEntry, { type: string; text: string }>();
const searchedText = (entry: ShownEntry) => {
  // The name of the type follows the language, the rest of an entry only the entry
  const type = typeLabel(entry.type);
  const known = kept.get(entry);
  if (known?.type === type) return known.text;
  const text = folded(searchedTexts(entry).join("\n"));
  kept.set(entry, { type, text });
  return text;
};

/** Every word of the search is in some text of the entry, in whatever order (#325) */
export const matchesSearch = (entry: ShownEntry, search: string) => {
  const words = folded(search).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return true;
  const text = searchedText(entry);
  return words.every((word) => text.includes(word));
};

/** Entries whose title holds the whole search come first, the rest keeps its order: Enter opens the first */
export const titleFirst = (entries: readonly ShownEntry[], search: string): ShownEntry[] => {
  const phrase = folded(search).trim();
  if (phrase === "") return [...entries];
  const inTitle = (entry: ShownEntry) => {
    // The title is the first text
    const text = searchedText(entry);
    const at = text.indexOf(phrase);
    return at >= 0 && at < text.indexOf("\n");
  };
  const [first, rest]: [ShownEntry[], ShownEntry[]] = [[], []];
  for (const entry of entries) (inTitle(entry) ? first : rest).push(entry);
  return [...first, ...rest];
};
