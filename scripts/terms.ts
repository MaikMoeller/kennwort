/**
 * One word for each thing (#192): the list under „Texte“ in DESIGN.md names the German terms, the
 * English name allowed in brackets behind each, and the terms they replaced, which no German text
 * may use any more.
 */

export type Term = { term: string; english: string | undefined; retired: string[] };

const HEADER = "| Begriff | In Klammern | Abgelöst | Was es ist |"; // i18n-ignore: DESIGN.md's table head
const NONE = "–";

const cells = (row: string) =>
  row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());

/** The rows of the list of terms in DESIGN.md */
export const readTerms = (design: string): Term[] => {
  const lines = design.split("\n");
  const start = lines.indexOf(HEADER);
  if (start < 0) return [];
  const rows = lines.slice(start + 2);
  const end = rows.findIndex((line) => !line.startsWith("|"));
  return rows.slice(0, end < 0 ? rows.length : end).map((row) => {
    const [term = "", english = NONE, retired = NONE] = cells(row);
    return {
      term,
      english: english === NONE ? undefined : english,
      retired: retired === NONE ? [] : retired.split(",").map((name) => name.trim()),
    };
  });
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The start of a word, with any ending; „Secret-Key“ and „Secret Key“ are the same term */
const pattern = (retired: string) =>
  new RegExp(`(?<!\\p{L})${escapeRegExp(retired).replace(/[ -]/g, "[ -]?")}`, "iu");

/** „Geräteschlüssel (Secret Key)“ is allowed, the bracket alone or behind another word is not */
const withoutBrackets = (text: string, terms: readonly Term[]) =>
  terms.reduce(
    (rest, { term, english }) => (english ? rest.replaceAll(`${term} (${english})`, term) : rest),
    text,
  );

/** Every text of a message file by its key; a message with variants has its texts further down */
export const messageTexts = (value: unknown, key = ""): { key: string; text: string }[] => {
  if (typeof value === "string") return [{ key, text: value }];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, inner]) =>
    messageTexts(inner, Array.isArray(value) ? key : key || name),
  );
};

/** „key: term“ for every retired term a text still uses */
export const retiredTerms = (messages: Record<string, unknown>, terms: readonly Term[]) =>
  messageTexts(messages).flatMap(({ key, text }) => {
    const rest = withoutBrackets(text, terms);
    return terms
      .flatMap(({ retired }) => retired)
      .filter((name) => pattern(name).test(rest))
      .map((name) => `${key}: ${name}`);
  });
