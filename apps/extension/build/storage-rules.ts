/**
 * What the extension may not use: any store but chrome.storage.session, where a key could reach
 * the disk (AGENTS.md, "Nie"; docs/sicherheitsdesign.md, Key hierarchy). Read by the guard
 * over the sources (src/storage-guard.test.ts) and by the check over the built bundle
 * (build/check-bundle.ts). Kept outside src/, which the guard scans, since it names them all.
 *
 * One exception (#189): src/disk-state.ts keeps the account state sealed under AK, a ciphertext,
 * in chrome.storage.local. That file alone may name the area, exactly once and next to the name of
 * its one item; every other rule holds for it as well, and a build may contain that use once.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const AREA = "(local|sync|managed)";

const SOURCE_RULES: [string, RegExp][] = [
  // On any value: an alias of chrome.storage or a renamed namespace reaches the area this way too
  ["storage area local / sync / managed", new RegExp(String.raw`(\?\.|\.)\s*${AREA}\b`)],
  ['["local"] / ["sync"] / ["managed"]', new RegExp(String.raw`\[\s*["'\`]${AREA}["'\`]\s*\]`)],
  ["{ local } = …", new RegExp(String.raw`\{[^}]*\b${AREA}\b[^}]*\}\s*=`)],
  // The namespace itself is only ever followed by .session: never held, passed or destructured
  [
    "chrome.storage without .session",
    /\b(chrome|browser)\s*(\?\.|\.)\s*storage\b(?!\s*(\?\.|\.)\s*session\b)/,
  ],
  ["chrome[…] / browser[…]", /\b(chrome|browser)\s*(\?\.)?\s*\[/],
  ["localStorage / sessionStorage", /\b(local|session)Storage\b/],
  ["indexedDB", /\bindexedDB\b/i],
];

/** The names of the forbidden stores a source text uses */
export const forbiddenInSource = (source: string): string[] =>
  SOURCE_RULES.filter(([, pattern]) => pattern.test(source)).map(([name]) => name);

/** The one source file, relative to src/, that may name the local area */
export const DISK_STATE_MODULE = "disk-state.ts";
/** How it names it, in the source and in the built code, and the one item it may keep there */
const DISK_STATE_USE = /\bchrome\?\.storage\?\.local\b/g;
const DISK_STATE_ITEM = /(["'`])kennwort-state\1/;

const namesDiskStateOnce = (text: string) =>
  text.match(DISK_STATE_USE)?.length === 1 && DISK_STATE_ITEM.test(text);

/** What the disk module breaks: its one use of the local area aside, every rule above */
export const forbiddenInDiskStateModule = (source: string): string[] => [
  ...(namesDiskStateOnce(source)
    ? []
    : ["not exactly one chrome?.storage?.local, next to its item kennwort-state"]),
  ...forbiddenInSource(source.replace(DISK_STATE_USE, "chrome?.storage?.session")),
];

// Minified code renames variables but not globals or property names; anything that only names a
// store in a string or comment fails too, which keeps the rule simple and errs on the safe side
const BUNDLE_RULE =
  /\b(localStorage|sessionStorage|indexedDB)\b|\bstorage\s*(\?\.|\.)\s*(local|sync|managed)\b/g;

/** Each use of a forbidden store in built code; the built disk module's one use passes */
export const forbiddenInBundle = (code: string): string[] => {
  const uses = [...code.matchAll(BUNDLE_RULE)].map((match) => match[0]);
  const allowed = namesDiskStateOnce(code) ? uses.indexOf("storage?.local") : -1;
  return uses.filter((_use, index) => index !== allowed);
};

/** The files under a folder, recursively, that a predicate selects */
export const filesIn = (dir: string, select: (name: string) => boolean): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesIn(path, select);
    return select(entry.name) ? [path] : [];
  });

/** `file: rule` for each forbidden use in the given files */
export const usesIn = (files: string[], rules: (text: string) => string[], base = ""): string[] =>
  files.flatMap((file) =>
    rules(readFileSync(file, "utf8")).map((name) => `${file.slice(base.length)}: ${name}`),
  );

/** The same over source files under `base` (src/ with its slash): the disk module by its own rules */
export const sourceUsesIn = (files: string[], base: string): string[] =>
  files.flatMap((file) => {
    const name = file.slice(base.length);
    const rules = name === DISK_STATE_MODULE ? forbiddenInDiskStateModule : forbiddenInSource;
    return usesIn([file], rules, base);
  });

/** The same over the files of one build: the disk module's use may be in one of them only */
export const forbiddenInBuild = (files: string[], base: string): string[] => {
  const withUse = files.filter((file) => readFileSync(file, "utf8").match(DISK_STATE_USE));
  return [
    ...usesIn(files, forbiddenInBundle, base),
    ...withUse
      .slice(1)
      .map((file) => `${file.slice(base.length)}: a second chrome?.storage?.local`),
  ];
};
