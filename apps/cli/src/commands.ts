/**
 * The commands of `kennwort` (K-606). Each one ends with nothing or a Failure (failure.ts), which
 * run() turns into lines on stderr and an exit code. A command that reads the vault unlocks for
 * itself and locks again before it ends (account.ts): no unlocked key outlives the process, and
 * `lock` has nothing to do. Only `get` prints a secret and only `run` hands some to a program
 * (run-program.ts), both only after a confirmation typed on the terminal or --yes; a refused one
 * prints nothing on stdout and starts nothing.
 */
import { serverOrigin } from "@kennwort/client/session/server-url.ts";
import { bytes } from "@kennwort/core";
import { parseSecretKey } from "@kennwort/crypto";
import { m } from "@kennwort/ui/messages";
import type { Loaded } from "./account.ts";
import type { Command, Options } from "./args.ts";
import { type Device, removeDevice, writeDevice } from "./device-file.ts";
import { describeFailure, EXIT, exitOf, type Failure } from "./failure.ts";
import { pickField, readField, searchEntries } from "./find.ts";
import { entryLine, helpLines, plain, secretText } from "./output.ts";
import { runProgram } from "./run-program.ts";
import {
  asked,
  type CliDeps,
  confirmed,
  entryNamed,
  failed,
  fieldOf,
  opened,
  openKnown,
  type Result,
} from "./unlocking.ts";

export type { CliDeps } from "./unlocking.ts";

const vaultCount = (loaded: Loaded) => loaded.vaultNames.size;

/** The value given as an option, else asked on the terminal with echo */
const given = (
  value: string | undefined,
  prompt: string,
  deps: CliDeps,
): Promise<Result<string>> =>
  value === undefined ? asked(deps, prompt, true) : Promise.resolve({ ok: true, value });

/** The server and account as the recovery kit shows them, the Secret Key without echo */
const typedDevice = async (options: Options, deps: CliDeps): Promise<Result<Device>> => {
  const server = await given(options.server, m.cli_prompt_server(), deps);
  if (!server.ok) return server;
  const origin = serverOrigin(server.value);
  if (!origin.ok) return failed({ code: origin.error });
  const account = await given(options.account, m.cli_prompt_account(), deps);
  if (!account.ok) return account;
  const secret = await asked(deps, m.cli_prompt_secret_key(), false);
  if (!secret.ok) return secret;
  const accountId = bytes(16).safeParse(account.value.trim());
  const secretKey = parseSecretKey(secret.value.trim());
  if (!accountId.success || !secretKey.ok) return failed({ code: "invalid-account" });
  const deviceId = deps.random(16);
  return {
    ok: true,
    value: {
      server: origin.value,
      accountId: accountId.data,
      secretKey: secretKey.value,
      deviceId,
    },
  };
};

const login = async (options: Options, deps: CliDeps): Promise<Failure | undefined> => {
  const device = await typedDevice(options, deps);
  if (!device.ok) return device.error;
  const loaded = await opened(device.value, options, deps);
  if (!loaded.ok) return loaded.error;
  if (!writeDevice(deps.devicePath, device.value))
    return { code: "storage-failed", path: deps.devicePath };
  const { server } = device.value;
  deps.io.out(
    m.cli_logged_in({
      server,
      vaults: vaultCount(loaded.value),
      entries: loaded.value.entries.length,
    }),
  );
};

const unlock = async (options: Options, deps: CliDeps): Promise<Failure | undefined> => {
  const loaded = await openKnown(options, deps);
  if (!loaded.ok) return loaded.error;
  const counts = { vaults: vaultCount(loaded.value), entries: loaded.value.entries.length };
  deps.io.out(m.cli_unlocked(counts));
};

const search = async (query: string, options: Options, deps: CliDeps) => {
  const loaded = await openKnown(options, deps);
  if (!loaded.ok) return loaded.error;
  const hits = searchEntries(loaded.value.entries, query);
  if (hits.length === 0) return { code: "no-matches" } satisfies Failure;
  for (const hit of hits) deps.io.out(entryLine(hit, loaded.value.vaultNames));
};

const get = async (ref: string, options: Options, deps: CliDeps): Promise<Failure | undefined> => {
  const loaded = await openKnown(options, deps);
  if (!loaded.ok) return loaded.error;
  const { entries, vaultNames } = loaded.value;
  const entry = entryNamed(entries, ref, vaultNames);
  if (!entry.ok) return entry.error;
  const field = fieldOf(pickField(entry.value, options.field), options.field);
  if (!field.ok) return field.error;
  const value = readField(field.value, deps.now());
  if (!value.ok) return { code: value.error };
  if (!options.yes) {
    const names = { field: plain(field.value.label), title: plain(entry.value.title) };
    const yes = await confirmed(m.cli_confirm(names), "not-confirmed", deps);
    if (!yes.ok) return yes.error;
  }
  deps.io.out(secretText(value.value, deps.io.stdoutIsTerminal));
};

const execute = async (command: Command, deps: CliDeps): Promise<Failure | undefined> => {
  switch (command.name) {
    case "help":
      for (const line of helpLines()) deps.io.out(line);
      return;
    case "login":
      return login(command.options, deps);
    case "unlock":
      return unlock(command.options, deps);
    case "lock":
      deps.io.out(m.cli_locked());
      return;
    case "logout":
      if (!removeDevice(deps.devicePath)) return { code: "logout-failed", path: deps.devicePath };
      deps.io.out(m.cli_logged_out());
      return;
    case "search":
      return search(command.query, command.options, deps);
    case "get":
      return get(command.entry, command.options, deps);
    case "run":
      return runProgram(command.command, command.options, deps);
  }
};

/** Runs one command; gives the exit code (failure.ts, EXIT) */
export const run = async (command: Command, deps: CliDeps): Promise<number> => {
  const failure = await execute(command, deps);
  if (!failure) return EXIT.ok;
  for (const line of describeFailure(failure)) deps.io.err(line);
  return exitOf(failure);
};
