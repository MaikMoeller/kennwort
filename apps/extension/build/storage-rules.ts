/**
 * What the extension may not use: any store but chrome.storage.session, where a key could reach
 * the disk (AGENTS.md, "Nie"; docs/sicherheitsdesign.md, Key hierarchy). Read by the guard
 * over the sources (src/storage-guard.test.ts) and by the check over the built bundle
 * (build/check-bundle.ts). Kept outside src/, which the guard scans, since it names them all.
 *
 * Two exceptions, each one file that alone may name its store, exactly once and next to the name of
 * what it keeps there: src/disk-state.ts keeps the account state sealed under AK, a ciphertext, in
 * chrome.storage.local (#189), and src/device-disk.ts keeps server, account ID, Secret Key and
 * device ID in IndexedDB (#269). Every other rule holds for them as well, and a build may contain
 * each use once.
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

/**
 * A module that may use one store on the disk: how it names it, in the source and in the built code,
 * exactly once and next to the name of what it keeps there
 */
export type DiskModule = {
  /** The one source file, relative to src/ */
  file: string;
  use: string;
  /** The use as BUNDLE_RULE finds it */
  found: string;
  keeps: string;
  /** What stands for the use when every other rule is applied to the source */
  instead: string;
};

/** The account state sealed under AK (#189) */
export const DISK_STATE: DiskModule = {
  file: "disk-state.ts",
  use: "chrome?.storage?.local",
  found: "storage?.local",
  keeps: "kennwort-state",
  instead: "chrome?.storage?.session",
};
/** Server, account ID, Secret Key and device ID, closed to content scripts (#269) */
export const DEVICE_DISK: DiskModule = {
  file: "device-disk.ts",
  use: "globalThis.indexedDB",
  found: "indexedDB",
  keeps: "kennwort-remembered",
  instead: "undefined",
};
export const DISK_MODULES = [DISK_STATE, DEVICE_DISK];

/** How often a text names the module's store in the module's way */
const usesOf = (module: DiskModule, text: string) => text.split(module.use).length - 1;

const namesItOnce = (module: DiskModule, text: string) =>
  usesOf(module, text) === 1 &&
  ['"', "'", "`"].some((quote) => text.includes(`${quote}${module.keeps}${quote}`));

/** What a disk module breaks: its one use of its store aside, every rule above */
export const forbiddenInDiskModule = (module: DiskModule, source: string): string[] => [
  ...(namesItOnce(module, source)
    ? []
    : [`not exactly one ${module.use}, next to its name ${module.keeps}`]),
  ...forbiddenInSource(source.replaceAll(module.use, module.instead)),
];

// Minified code renames variables but not globals or property names; anything that only names a
// store in a string or comment fails too, which keeps the rule simple and errs on the safe side
const BUNDLE_RULE =
  /\b(localStorage|sessionStorage|indexedDB)\b|\bstorage\s*(\?\.|\.)\s*(local|sync|managed)\b/g;

/** Each use of a forbidden store in built code; each built disk module's one use passes */
export const forbiddenInBundle = (code: string): string[] => {
  const uses = [...code.matchAll(BUNDLE_RULE)].map((match) => match[0]);
  const allowed = DISK_MODULES.filter((module) => namesItOnce(module, code)).map((module) =>
    uses.indexOf(module.found),
  );
  return uses.filter((_use, index) => !allowed.includes(index));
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

/** The same over source files under `base` (src/ with its slash): disk modules by their own rules */
export const sourceUsesIn = (files: string[], base: string): string[] =>
  files.flatMap((file) => {
    const module = DISK_MODULES.find(({ file: name }) => name === file.slice(base.length));
    const rules = module
      ? (text: string) => forbiddenInDiskModule(module, text)
      : forbiddenInSource;
    return usesIn([file], rules, base);
  });

/** The same over the files of one build: each disk module's use may be in one of them only */
export const forbiddenInBuild = (files: string[], base: string): string[] => [
  ...usesIn(files, forbiddenInBundle, base),
  ...DISK_MODULES.flatMap((module) =>
    files
      .filter((file) => usesOf(module, readFileSync(file, "utf8")) > 0)
      .slice(1)
      .map((file) => `${file.slice(base.length)}: a second ${module.use}`),
  ),
];
