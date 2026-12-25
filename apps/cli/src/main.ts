#!/usr/bin/env bun
/**
 * `kennwort`, the command line of Kennwort (K-606): the edges only. The language from the locale
 * settings, the device file under XDG_CONFIG_HOME, the terminal and the network; everything else
 * is in commands.ts and takes these as values.
 */
import { homedir } from "node:os";
import { isatty } from "node:tty";
import { randomBytes } from "@kennwort/crypto";
import { withAccount } from "./account.ts";
import { parseArgs } from "./args.ts";
import { run } from "./commands.ts";
import { devicePath, statePath } from "./device-file.ts";
import { describeFailure, exitOf } from "./failure.ts";
import { localeOf, useLocale } from "./locale.ts";
import { type Environment, replaceProcess } from "./program.ts";
import { stateKeeper } from "./state-file.ts";
import { askOn, readAll, readLine, writeNow } from "./terminal.ts";

const main = async (): Promise<number> => {
  useLocale(localeOf(process.env));
  const stderr = { write: (text: string) => writeNow(2, text) };
  const err = (line: string) => stderr.write(`${line}\n`);
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    const failure = { code: "usage", usage: parsed.error } as const;
    for (const line of describeFailure(failure)) err(line);
    return exitOf(failure);
  }
  // The program `run` starts gets stdin, stdout and stderr as they came: for it, stdin is read only
  // up to the end of the first line, and no stream of Node touches one that is not the terminal
  const running = parsed.value.name === "run";
  // A reader that stops early (`kennwort search x | head -1`) ends the output, not with a stack trace
  if (!running) process.stdout.on("error", () => process.exit(process.exitCode ?? 0));
  const path = devicePath(process.env, homedir());
  return run(parsed.value, {
    io: {
      out: (line) => process.stdout.write(`${line}\n`),
      err,
      ask: async (prompt, echo) =>
        isatty(0)
          ? askOn(process.stdin, stderr)(prompt, echo)
          : { ok: false, error: "no-terminal" },
      stdin: async () => (isatty(0) ? undefined : running ? readLine(0) : readAll(process.stdin)),
      stdoutIsTerminal: isatty(1),
    },
    devicePath: path,
    connection: { send: fetch, platform: process.platform, kept: stateKeeper(statePath(path)) },
    now: Date.now,
    random: randomBytes,
    open: withAccount,
    host: {
      env: { ...process.env } as Environment,
      cwd: process.cwd(),
      // Windows has no user IDs, and `run` stops there before it looks at one
      uid: process.getuid?.() ?? -1,
      replace: replaceProcess,
    },
  });
};

process.exitCode = await main();
