/**
 * How much script the web app loads before it shows anything (#275), against a fixed limit. Pure;
 * check-start-size.ts reads the build. In bytes as built, not compressed: the same everywhere.
 */

/** Raise it only with a reason in the pull request; first see what could load later (parts.ts) */
export const START_LIMIT = 1_000_000;

/** The scripts index.html names: the start file and, as modulepreload, all it imports at once */
export const startScripts = (html: string): string[] =>
  [...html.matchAll(/<(?:script|link)\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => tag.startsWith("<script") || tag.includes('rel="modulepreload"'))
    .flatMap((tag) => /\b(?:src|href)="([^"]+)"/.exec(tag)?.[1] ?? []);

export const startSizeProblem = (sizes: readonly number[]): string | undefined => {
  if (sizes.length === 0) return "index.html names no script: nothing measured";
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return total > START_LIMIT
    ? `the web app starts with ${total.toLocaleString("en")} bytes of script, more than ${START_LIMIT.toLocaleString("en")} (scripts/start-size.ts)`
    : undefined;
};
