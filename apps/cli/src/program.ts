/**
 * The program `kennwort run` starts (#297): found as execvp finds it, but before anything is unlocked
 * and with the path shown in the question, then started by replacing this process (execve). No shell
 * takes part, and no process of Kennwort is left whose memory still holds the passphrase; exit code,
 * signals, terminal and stdin are the program's own.
 */
import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute } from "node:path";

export type Environment = Record<string, string>;
/** Replaces this process; comes back only with the system's reason why it could not */
export type Replace = (
  path: string,
  argv: readonly string[],
  env: Environment,
) => Promise<string | undefined>;

type ProgramError = "program-not-found" | "program-not-executable";
export type FoundProgram = { ok: true; value: string } | { ok: false; error: ProgramError };

/** Whether it holds; a path that is missing or lies in a closed folder is simply none */
const holds = (check: () => boolean) => {
  try {
    return check();
  } catch {
    return false;
  }
};
const isFile = (path: string) => holds(() => statSync(path).isFile());
const isExecutable = (path: string) =>
  holds(() => {
    accessSync(path, constants.X_OK);
    return true;
  });

/** Joined as text: "link/.." is where the system goes up from the link's target, not from the link */
const at = (folder: string, path: string) =>
  isAbsolute(path) ? path : [folder, path.replace(/^(\.\/+)+/, "")].filter(Boolean).join("/");

/** A name with a slash is a path; any other is looked up in PATH, the first that can be run */
export const findProgram = (name: string, path: string | undefined, cwd: string): FoundProgram => {
  const places = name.includes("/") ? [""] : (path?.split(":") ?? []);
  const paths = name === "" ? [] : places.map((place) => at(place ? at(cwd, place) : cwd, name));
  const files = paths.filter(isFile);
  const program = files.find(isExecutable);
  if (program) return { ok: true, value: program };
  return { ok: false, error: files.length > 0 ? "program-not-executable" : "program-not-found" };
};

export const replaceProcess: Replace = async (path, argv, env) => {
  // Bun ignores these two, and an ignored signal stays ignored across execve; one with a handler
  // goes back to its default, as the program expects it from a shell
  for (const signal of ["SIGPIPE", "SIGXFSZ"] as const) process.on(signal, () => undefined);
  // Node's API calls execve experimental and would warn on stderr
  process.removeAllListeners("warning");
  try {
    return process.execve?.(path, argv, env) ?? "ENOSYS";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown"; // i18n-ignore: an error code
  }
};
