/**
 * What the server binary does besides serving (K-703): `health` for the container's healthcheck
 * (the image has no shell and no curl), `status` for the operator (#197), `backup <file>` while the
 * server runs, `verify <file>` for a backup at any time (#188), `restore <file>` while the server
 * is stopped. Each reads only the settings it needs, so a
 * backup needs no auth secret. `copy <file>` is what the server itself starts for its automatic
 * backups (backup-process.ts): `backup` without the note of the time, which the server writes.
 */
import { z } from "zod";
import type { Log } from "../log.ts";
import { backupDatabase } from "./backup.ts";
import { recordBackup } from "./last-backup.ts";
import { checkBackup, restoreDatabase } from "./restore.ts";

export type Command =
  | { kind: "serve" }
  | { kind: "health" }
  | { kind: "status" }
  | { kind: "backup"; file: string }
  | { kind: "copy"; file: string }
  | { kind: "restore"; file: string }
  | { kind: "verify"; file: string }
  | { kind: "usage" };

const FILE_COMMANDS = ["backup", "copy", "restore", "verify"] as const;
const isFileCommand = (name: string): name is (typeof FILE_COMMANDS)[number] =>
  (FILE_COMMANDS as readonly string[]).includes(name);

export const parseCommand = (args: readonly string[]): Command => {
  const [name, file, ...rest] = args;
  if (name === undefined) return { kind: "serve" };
  if ((name === "health" || name === "status") && file === undefined) return { kind: name };
  if (isFileCommand(name) && file && rest.length === 0) return { kind: name, file };
  return { kind: "usage" };
};

// The same defaults as config.ts, without the settings serving needs
/** The proxy settings of the environment that Bun's fetch follows, for a request to this machine too */
const PROXY_VARIABLES = ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] as const;

/** True when this NO_PROXY list keeps a request to 127.0.0.1 away from the proxy */
const exempts = (list: string) =>
  list
    .split(",")
    .map((host) => host.trim())
    .some((host) => host === "127.0.0.1" || host === "*");

/**
 * True when a request to 127.0.0.1 would go to a proxy: one is set and NO_PROXY does not exempt
 * it. Bun reads no_proxy and, only without it, NO_PROXY; when both are set, both must exempt.
 */
const throughProxy = (env: Record<string, string | undefined>) => {
  const lists = [env.NO_PROXY, env.no_proxy].filter((list) => list !== undefined);
  return PROXY_VARIABLES.some((name) => env[name]) && !(lists.length > 0 && lists.every(exempts));
};

const Settings = z.object({
  KENNWORT_PORT: z
    .string()
    .regex(/^\d{1,5}$/)
    .default("8100"),
  KENNWORT_DATABASE: z.string().min(1).default("data/kennwort.db"),
  KENNWORT_OPERATOR_TOKEN: z.string().optional(),
});

export type OperationDeps = {
  env: Record<string, string | undefined>;
  log: Log;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  now: () => number;
  /** Writes what a command answers with, the status, as it is; a log line would wrap it */
  print?: (text: string) => void;
};

const ANSWER_TIMEOUT_MS = 3000;

/** The answer of the server on this machine, undefined when none comes in time */
const ask = (port: string, path: string, deps: OperationDeps, init?: RequestInit) =>
  Promise.race([
    deps.fetch(`http://127.0.0.1:${port}${path}`, init).catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(resolve, ANSWER_TIMEOUT_MS)),
  ]);

/** 0 when the server on this machine answers /health with its database ok */
const health = async (port: string, deps: OperationDeps) =>
  (await ask(port, "/health", deps))?.ok ? 0 : 1;

/**
 * Prints the operator's status (operator/status.ts). The token goes to this machine only: it
 * follows no redirect, and with a proxy set that would get the request it is not sent at all.
 */
const status = async (port: string, token: string | undefined, deps: OperationDeps) => {
  if (throughProxy(deps.env)) {
    deps.log("error", "no status: a proxy is set for this machine, add 127.0.0.1 to NO_PROXY");
    return 1;
  }
  const answer = token
    ? await ask(port, "/operator/status", deps, {
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
      })
    : undefined;
  if (!answer?.ok) {
    deps.log("error", "no status: is the server running with the same KENNWORT_OPERATOR_TOKEN?");
    return 1;
  }
  deps.print?.(await answer.text());
  return 0;
};

const backup = (database: string, file: string, deps: OperationDeps, note = true) => {
  const result = backupDatabase(database, file);
  if (!result.ok) deps.log("error", "backup failed", { reason: result.error });
  else {
    deps.log("info", "backup written", { file, bytes: result.value.bytes });
    if (note && !recordBackup(database, deps.now())) deps.log("warn", "backup time not noted");
  }
  return result.ok ? 0 : 1;
};

/**
 * Says whether a backup could be restored, without touching it or the database (#188): the file's
 * structure by SQLite's integrity_check ("a low-level formatting and consistency check",
 * https://sqlite.org/pragma.html#pragma_integrity_check) and its schema. A changed byte inside a
 * value it does not see; a checksum taken before a transfer does (docs/backup.md).
 */
const verify = (file: string, deps: OperationDeps) => {
  const result = checkBackup(file);
  if (!result.ok) deps.log("error", "backup not usable", { file, reason: result.error });
  else deps.log("info", "backup intact", { file, migrations: result.value });
  return result.ok ? 0 : 1;
};

/** The exit code, or undefined when the server is to start */
export const runCommand = async (
  command: Command,
  deps: OperationDeps,
): Promise<number | undefined> => {
  if (command.kind === "serve") return undefined;
  const settings = Settings.safeParse(deps.env);
  if (command.kind === "usage" || !settings.success) {
    deps.log(
      "error",
      "usage: kennwort-server [health | status | backup <file> | restore <file> | verify <file>]",
    );
    return 2;
  }
  const { KENNWORT_PORT: port, KENNWORT_DATABASE: database } = settings.data;
  if (command.kind === "health") return health(port, deps);
  if (command.kind === "status") return status(port, settings.data.KENNWORT_OPERATOR_TOKEN, deps);
  if (command.kind === "backup") return backup(database, command.file, deps);
  if (command.kind === "copy") return backup(database, command.file, deps, false);
  if (command.kind === "verify") return verify(command.file, deps);
  const result = restoreDatabase(command.file, database, { now: deps.now });
  if (!result.ok) deps.log("error", "restore failed", { reason: result.error });
  else deps.log("info", "backup restored", { database, replaced: result.value.replaced });
  return result.ok ? 0 : 1;
};
