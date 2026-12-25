/**
 * What the CLI prints (K-606). Titles, usernames and addresses come from entries other members
 * wrote, so a control character in them could steer the terminal (escape sequences that move the
 * cursor, rewrite a line or set the window title); they are shown as U+FFFD. A secret printed with
 * `get` goes out as stored when stdout is a pipe or a file, and with the same replacement (but its
 * line breaks and tabs kept) when stdout is a terminal.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { m } from "@kennwort/ui/messages";
import { referenceTo } from "./reference.ts";
import type { Granted } from "./run-program.ts";

// Also what turns the reading direction around or ends a line without being a control character
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CONTROL_BUT_LINES = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** A text of an entry, safe to show on a terminal */
export const plain = (text: string) => text.replace(CONTROL, "�");

/** The secret as `get` prints it: unchanged into a pipe, without escape sequences on a terminal */
export const secretText = (value: string, toTerminal: boolean) =>
  toTerminal ? value.replace(CONTROL_BUT_LINES, "�") : value;

const vaultName = (names: ReadonlyMap<string, string | undefined>, idText: string) =>
  names.get(idText) ?? m.vaults_unnamed();

/** One hit of `search`: title, username, address, vault and ID, separated by tabs */
export const entryLine = (entry: ShownEntry, names: ReadonlyMap<string, string | undefined>) =>
  [entry.title, entry.username, entry.website, vaultName(names, entry.vault), entry.id]
    .map(plain)
    .join("\t");

/** An entry that shares its title with another: title, vault and the ID to use instead */
export const candidateLine = (entry: ShownEntry, names: ReadonlyMap<string, string | undefined>) =>
  `  ${[entry.id, entry.title, vaultName(names, entry.vault)].map(plain).join("\t")}`;

/** A vault that shares its name with another: the ID to use instead, and the name */
export const vaultLine = (id: string, names: ReadonlyMap<string, string | undefined>) =>
  `  ${[id, vaultName(names, id)].map(plain).join("\t")}`;

/** A text in the question of `run`: without the room to fake a further line or push others away */
const brief = (text: string, limit = 60) => {
  const letters = [...plain(text).replace(/\s+/g, " ")];
  return letters.length > limit ? `${letters.slice(0, limit).join("")}…` : letters.join("");
};

/** A word of a command line as one would type it, so it shows where each argument ends */
const shellWord = (word: string) =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

/** What `run` shows before it asks: the command, and per variable the names and the IDs */
export const runLines = (
  [program = "", ...args]: readonly string[],
  granted: readonly Granted[],
  names: ReadonlyMap<string, string | undefined>,
) => [
  m.cli_run_gets({
    program: [plain(program), brief(args.map(shellWord).join(" "), 300)].filter(Boolean).join(" "),
    count: granted.length,
  }),
  ...granted.flatMap(({ variable, entry, field }) => [
    `  ${m.cli_run_value({
      variable: plain(variable),
      field: brief(field.label),
      title: brief(entry.title),
      vault: brief(vaultName(names, entry.vault)),
    })}`,
    `    ${brief(referenceTo({ vault: entry.vault, entry: entry.id, field: field.id }), 200)}`,
  ]),
];

export const helpLines = () => [
  m.cli_help_usage(),
  "",
  m.cli_help_commands(),
  m.cli_help_login(),
  m.cli_help_unlock(),
  m.cli_help_lock(),
  m.cli_help_search(),
  m.cli_help_get(),
  m.cli_help_run(),
  m.cli_help_logout(),
  "",
  m.cli_help_options(),
  m.cli_help_server(),
  m.cli_help_account(),
  m.cli_help_field(),
  m.cli_help_env_file(),
  m.cli_help_yes(),
  m.cli_help_stdin(),
  "",
  m.cli_help_exit(),
];
