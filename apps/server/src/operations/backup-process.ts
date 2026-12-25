/**
 * An automatic backup in a process of its own (#195). `VACUUM INTO` and the check of the copy hold
 * the process that runs them: about two seconds per gigabyte, and attached files make gigabytes. So
 * the server starts its own program once more with `copy` (command.ts), which opens the database
 * itself: in WAL mode a reader sees one moment of it and keeps nobody from writing
 * (https://sqlite.org/wal.html, "Concurrency"). It gets the database's path and no other setting,
 * so not the session secret either.
 */
import { z } from "zod";
import type { BackupOutcome } from "./auto-backup.ts";

/** `bun build --compile` puts the sources under this path; then the binary itself is the program */
const COMPILED = "/$bunfs/";

export const selfCommand = (program = process.execPath, main = Bun.main) =>
  main.startsWith(COMPILED) ? [program] : [program, main];

export type BackupProcess = {
  /** How this program is started; only tests pass another */
  command?: readonly string[];
  /** Aborted when the server ends: a copy nobody waits for does not go on */
  signal?: AbortSignal;
};

const Failure = z.object({ reason: z.string() });

/** The reason in the last line the command logged; without one it could not even begin to write */
const reasonIn = (output: string) => {
  try {
    const line = Failure.safeParse(JSON.parse(output.trim().split("\n").at(-1) ?? ""));
    return line.success ? line.data.reason : "not-writable";
  } catch {
    return "not-writable";
  }
};

export const backupInProcess =
  ({ command = selfCommand(), signal }: BackupProcess = {}) =>
  async (database: string, target: string): Promise<BackupOutcome> => {
    const child = Bun.spawn([...command, "copy", target], {
      env: { KENNWORT_DATABASE: database },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      ...(signal ? { signal } : {}),
    });
    const output = await new Response(child.stdout).text();
    return (await child.exited) === 0 ? { ok: true } : { ok: false, error: reasonIn(output) };
  };
