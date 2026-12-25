/**
 * The files of `kennwort run --env-file` (docs/cli.md, "Env files"): one NAME=value per line and
 * nothing else, no variables replaced, no commands run, no escapes, no comment after a value.
 * Whoever may write such a file decides which fields a program gets and can set LD_PRELOAD, so it is
 * refused as ssh refuses its configuration: owned by anyone but the user or root, or writable for
 * others. A mistake is named by its line number, never by its text: the line may hold a password.
 */
import { closeSync, constants, fstatSync, openSync, readFileSync, type Stats } from "node:fs";

export type Variables = [name: string, value: string][];
type Problem = "unreadable" | "not-a-file" | "foreign" | "writable" | "not-utf8";
export type EnvFileError = { problem: Problem } | { problem: "format"; line: number };
type Read = { ok: true; value: Variables } | ({ ok: false } & EnvFileError);

const LINE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;

/** The value without spaces around it and without one pair of quotes; undefined for an open quote */
const unquoted = (text: string): string | undefined => {
  const value = text.trim();
  const quote = value[0];
  if (quote !== '"' && quote !== "'") return value;
  return value.length > 1 && value.endsWith(quote) ? value.slice(1, -1) : undefined;
};

export const parseEnvFile = (
  text: string,
): { ok: true; value: Variables } | { ok: false; line: number } => {
  const variables: Variables = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (/^\s*(#|$)/.test(line)) continue;
    const [, name, rest = ""] = LINE.exec(line) ?? [];
    const value = unquoted(rest);
    if (!name || value === undefined || value.includes("\0")) return { ok: false, line: index + 1 };
    variables.push([name, value]);
  }
  return { ok: true, value: variables };
};

const problemOf = (stat: Stats, uid: number): Problem | undefined => {
  if (!stat.isFile()) return "not-a-file";
  if (stat.uid !== uid && stat.uid !== 0) return "foreign";
  return (stat.mode & 0o022) === 0 ? undefined : "writable";
};

const decoded = (bytes: Uint8Array) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

/** Checks the opened file and reads that same one, so it cannot be swapped in between */
const readOpen = (file: number, uid: number): Read => {
  const problem = problemOf(fstatSync(file), uid);
  if (problem) return { ok: false, problem };
  const text = decoded(readFileSync(file));
  if (text === undefined) return { ok: false, problem: "not-utf8" };
  const parsed = parseEnvFile(text);
  return parsed.ok ? parsed : { ...parsed, problem: "format" };
};

/** The variables of the file, for the user with this ID */
export const readEnvFile = (path: string, uid: number): Read => {
  try {
    // Without O_NONBLOCK, opening a pipe would wait until someone writes to it
    const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      return readOpen(file, uid);
    } finally {
      closeSync(file);
    }
  } catch {
    return { ok: false, problem: "unreadable" };
  }
};
