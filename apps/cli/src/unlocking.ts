/**
 * What the commands of `kennwort` share (K-606): asking on the terminal, opening the account of this
 * computer for one command, confirming, and naming one entry and field without guessing. Every step
 * ends with a value or a Failure (failure.ts).
 */
import type { ShownEntry, ShownField } from "@kennwort/client/entries/entries.ts";
import { m } from "@kennwort/ui/messages";
import type { AccountError, Connection, Loaded, withAccount } from "./account.ts";
import type { Options } from "./args.ts";
import { type Device, readDevice } from "./device-file.ts";
import type { Failure } from "./failure.ts";
import { findEntry, type Picked } from "./find.ts";
import type { Environment, Replace } from "./program.ts";
import { type Answer, firstLine } from "./terminal.ts";

export type Io = {
  out: (line: string) => void;
  err: (line: string) => void;
  ask: (prompt: string, echo: boolean) => Promise<Answer>;
  /** What came on stdin, for --passphrase-stdin; undefined when stdin is the terminal */
  stdin: () => Promise<string | undefined>;
  stdoutIsTerminal: boolean;
};

/** What `kennwort run` takes from the system it runs on */
export type Host = {
  /** The inherited environment */
  env: Environment;
  cwd: string;
  /** The user's ID, whose env files are taken */
  uid: number;
  replace: Replace;
};

export type CliDeps = {
  io: Io;
  devicePath: string;
  connection: Connection;
  now: () => number;
  random: (length: number) => Uint8Array;
  open: typeof withAccount;
  host: Host;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: Failure };
export const failed = <T>(error: Failure): Result<T> => ({ ok: false, error });

export const asked = async (
  deps: CliDeps,
  prompt: string,
  echo: boolean,
): Promise<Result<string>> => {
  const answer = await deps.io.ask(prompt, echo);
  return answer.ok ? answer : failed({ code: answer.error });
};

/**
 * From stdin with --passphrase-stdin, else typed on the terminal without echo. When stdin is the
 * terminal itself, --passphrase-stdin asks without echo as well: read as plain input, the terminal
 * would show the passphrase as it is typed.
 */
const passphraseOf = async (options: Options, deps: CliDeps): Promise<Result<string>> => {
  const piped = options.passphraseStdin ? await deps.io.stdin() : undefined;
  if (piped === undefined) return asked(deps, m.cli_prompt_passphrase(), false);
  const line = firstLine(piped);
  return line ? { ok: true, value: line } : failed({ code: "no-terminal" });
};

const knownDevice = (deps: CliDeps): Result<Device> => {
  const read = readDevice(deps.devicePath);
  if (!read.ok) return failed({ code: read.error, path: deps.devicePath });
  return read.value ? { ok: true, value: read.value } : failed({ code: "not-logged-in" });
};

const accountFailure = (error: AccountError): Failure => ({
  code:
    error === "wrong-passphrase" ||
    error === "rolled-back" ||
    error === "other-address" ||
    error === "server-outdated" ||
    error === "too-many-requests" ||
    error === "unreachable" ||
    error === "untrusted"
      ? error
      : "unexpected",
});

/** Unlocks, loads and checks; the warnings about what failed the check go to stderr */
export const opened = async (
  device: Device,
  options: Options,
  deps: CliDeps,
): Promise<Result<Loaded>> => {
  const passphrase = await passphraseOf(options, deps);
  if (!passphrase.ok) return passphrase;
  const loaded = await deps.open(device, passphrase.value, deps.connection);
  if (!loaded.ok) return failed(accountFailure(loaded.error));
  const { refusedVaults, refusedEntries } = loaded.value;
  if (refusedVaults > 0) deps.io.err(m.cli_refused_vaults({ count: refusedVaults }));
  if (refusedEntries > 0) deps.io.err(m.cli_refused_entries({ count: refusedEntries }));
  return loaded;
};

export const openKnown = async (options: Options, deps: CliDeps): Promise<Result<Loaded>> => {
  const device = knownDevice(deps);
  if (!device.ok) return device;
  const loaded = await opened(device.value, options, deps);
  // Account and Secret Key were not asked for here, so the message does not name them
  return !loaded.ok && loaded.error.code === "wrong-passphrase"
    ? failed({ code: "wrong-passphrase-known" })
    : loaded;
};

/** Asks the question on the terminal; anything but a yes is the failure `refused` */
export const confirmed = async (
  question: string,
  refused: "not-confirmed" | "not-started",
  deps: CliDeps,
): Promise<Result<true>> => {
  const answer = await asked(deps, question, true);
  if (!answer.ok) return answer;
  const yes = m.cli_confirm_answers().split(",");
  return yes.includes(answer.value.trim().toLocaleLowerCase())
    ? { ok: true, value: true }
    : failed({ code: refused });
};

/** The entry the text names among these, or why there is not exactly one */
export const entryNamed = (
  entries: readonly ShownEntry[],
  ref: string,
  vaultNames: Loaded["vaultNames"],
): Result<ShownEntry> => {
  const found = findEntry(entries, ref);
  if (found.ok) return found;
  return found.error === "ambiguous"
    ? failed({ code: "ambiguous", value: ref, candidates: found.candidates, vaultNames })
    : failed({ code: found.error, value: ref });
};

/** What find.ts picked for the text, or the failure that names it */
export const fieldOf = (picked: Picked, ref: string | undefined): Result<ShownField> =>
  picked.ok ? picked : failed({ code: picked.error, value: ref ?? "", fields: picked.fields });
