/**
 * `kennwort run` as a compiled program against the real server (#297): what the started program
 * really gets as environment, stdin, signals and terminal, and what is left of Kennwort by then.
 * The server runs on its own port (28332), clear of the others (.agents/skills/checks, "Ports").
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeDevice } from "./device-file.ts";
import { runOnTerminal, runPiped } from "./run-cli.test-kit.ts";
import { DATEV_PASSWORD, JONAS_PASSPHRASE, setUpWeber, WLAN_PASSWORD } from "./weber.test-kit.ts";
import { compileCli, SETUP_CODE, startWeberServer } from "./weber-server.test-kit.ts";

const PORT = 28332;
const SERVER = `http://localhost:${PORT}`;
const scratch = mkdtempSync(join(tmpdir(), "kennwort-run-it-"));
const binary = join(scratch, "kennwort");
const envFile = join(scratch, "app.env");
const env = {
  PATH: process.env.PATH ?? "",
  HOME: scratch,
  XDG_CONFIG_HOME: join(scratch, "config"),
  LANG: "de_DE.UTF-8",
  TERM: "dumb",
  WLAN: "kennwort://Büro/WLAN Büro/password",
};
const PASSPHRASE_LINE = `${JONAS_PASSPHRASE}\n`;

let server: ChildProcess;
let jonas: Awaited<ReturnType<typeof setUpWeber>>;

beforeAll(async () => {
  compileCli(binary);
  server = await startWeberServer(PORT);
  jonas = await setUpWeber(SERVER, SETUP_CODE);
  const { accountId, secretKey } = jonas;
  const deviceId = new Uint8Array(16).fill(5);
  writeDevice(join(scratch, "config", "kennwort", "device.json"), {
    server: SERVER,
    accountId,
    secretKey,
    deviceId,
  });
  writeFileSync(envFile, "DATEV=kennwort://Büro/DATEV%20Unternehmen%20online/password\n", {
    mode: 0o600,
  });
}, 120_000);

afterAll(() => {
  server?.kill();
  rmSync(scratch, { recursive: true, force: true });
});

const RUN = ["run", "--env-file", envFile, "--passphrase-stdin", "--yes", "--"];
const runShell = (script: string, rest = "") =>
  runPiped(binary, [...RUN, "sh", "-c", script], env, PASSPHRASE_LINE + rest);

/** Starts a shell script through `kennwort run` and waits until the script says "ready" */
const started = async (script: string) => {
  const child = spawn(binary, [...RUN, "sh", "-c", script], { env, stdio: "pipe" });
  child.stdin.write(PASSPHRASE_LINE);
  const output = { text: "" };
  await new Promise<void>((resolve, reject) => {
    child.on("close", () => reject(new Error(`ended early: ${output.text}`)));
    child.stdout.on("data", (chunk: Buffer) => {
      output.text += chunk.toString();
      if (output.text.includes("ready")) resolve();
    });
  });
  const ended = new Promise<number | string | null>((resolve) =>
    child.on("close", (code, signal) => resolve(code ?? signal)),
  );
  return { child, output, ended };
};

describe("kennwort run against the real server", { timeout: 120_000 }, () => {
  it("gives a program the values of two entries, in its environment and nowhere else", async () => {
    const ran = await runShell(`printf '%s|%s|' "$DATEV" "$WLAN"; tr '\\0' ' ' < /proc/$$/cmdline`);
    expect(ran.code).toBe(0);
    const [datev, wlan, commandLine] = ran.stdout.split("|");
    expect([datev, wlan]).toEqual([DATEV_PASSWORD, WLAN_PASSWORD]);
    expect(commandLine).toContain("sh -c");
    for (const value of [DATEV_PASSWORD, WLAN_PASSWORD, JONAS_PASSPHRASE])
      expect(ran.stderr + commandLine).not.toContain(value);
    expect(ran.stderr).toContain("DATEV: „Passwort“ von „DATEV Unternehmen online“ in „Büro“");
  });

  it("changes nothing else about the environment", async () => {
    const ran = await runPiped(binary, [...RUN, "env"], env, PASSPHRASE_LINE);
    const expected = { ...env, WLAN: WLAN_PASSWORD, DATEV: DATEV_PASSWORD };
    expect(ran.stdout.trim().split("\n").sort()).toEqual(
      Object.entries(expected)
        .map(([name, value]) => `${name}=${value}`)
        .sort(),
    );
  });

  it("leaves everything after the first line of stdin to the program", async () => {
    const ran = await runPiped(binary, [...RUN, "cat"], env, `${PASSPHRASE_LINE}eins\n\nzwei`);
    expect(ran.code).toBe(0);
    expect(ran.stdout).toBe("eins\n\nzwei");
  });

  it("ends with the exit code of the program, and as a shell counts a signal", async () => {
    expect((await runShell("exit 7")).code).toBe(7);
    // The shell around it reports 128 + 15
    const command = `"$0" "$@"; echo "ended $?"`;
    const args = ["-c", command, binary, ...RUN, "sh", "-c", "kill -TERM $$"];
    expect((await runPiped("sh", args, env, PASSPHRASE_LINE)).stdout).toBe("ended 143\n");
  });

  it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("passes %s to the program", async (signal) => {
    const name = signal.slice(3);
    const run = await started(
      `trap 'echo got ${name}; exit 42' ${name}; echo ready; while :; do sleep 0.1; done`,
    );
    run.child.kill(signal);
    expect(await run.ended).toBe(42);
    expect(run.output.text).toBe(`ready\ngot ${name}\n`);
  });

  it("is gone when the program runs: no process, no open file, no session", async () => {
    const run = await started("ls /proc/$$/fd | tr '\\n' ' '; echo $$ ready; read end");
    // The program has taken the place of kennwort, with whose memory the passphrase is gone
    expect(run.output.text).toMatch(new RegExp(`^0 1 2 (\\d+ )?${run.child.pid} ready`));
    expect(readlinkSync(`/proc/${run.child.pid}/exe`)).not.toBe(binary);
    const devices = await jonas.api.devices(jonas.token);
    expect(devices?.map((device) => device.name)).not.toContain("CLI · Linux");
    run.child.stdin.end("\n");
    expect(await run.ended).toBe(0);
  });

  it("hands over signals and pipes in the state a shell would", async () => {
    // Bun ignores SIGPIPE: inherited, `yes | head` would end in an error instead of quietly
    const ran = await runShell(
      "grep SigIgn /proc/self/status; for fd in 0 1 2; do grep flags /proc/self/fdinfo/$fd; done",
    );
    const [ignored, ...flags] = ran.stdout.trim().split("\n");
    expect(ignored).toMatch(/^SigIgn:\s0+$/);
    expect(flags).toHaveLength(3);
    // O_NONBLOCK (04000) is shared with whoever has the pipe open
    for (const line of flags)
      expect(Number.parseInt(line.split(/\s+/)[1] ?? "", 8) & 0o4000).toBe(0);
  });

  it("asks on the terminal, then leaves the terminal to the program", async () => {
    const script = `echo "$WLAN" | cut -c1-3; read answer; echo "typed $answer"; stty -a`;
    const ran = await runOnTerminal(binary, ["run", "--", "sh", "-c", script], env, [
      ["Passphrase: ", JONAS_PASSPHRASE],
      ["Starten? [j/N] ", "j"],
      [`${WLAN_PASSWORD.slice(0, 3)}\r\n`, "Heizung"],
    ]);
    expect(ran.code).toBe(0);
    expect(ran.transcript).toContain("typed Heizung");
    // On, so without a dash before it; a terminal without a width gets one setting per line
    expect(ran.transcript).toMatch(/\sicanon\s.*\secho\s/s);
    expect(ran.transcript).not.toContain(JONAS_PASSPHRASE);
  });

  it("starts nothing when the answer is no, or comes from a pipe", async () => {
    const mark = join(scratch, "started");
    const refused = await runOnTerminal(binary, ["run", "--", "touch", mark], env, [
      ["Passphrase: ", JONAS_PASSPHRASE],
      ["Starten? [j/N] ", "n"],
    ]);
    expect(refused.code).toBe(3);
    const args = ["run", "--passphrase-stdin", "--", "touch", mark];
    const piped = await runPiped(binary, args, env, `${PASSPHRASE_LINE}j\n`);
    expect(piped.code).toBe(1);
    expect(existsSync(mark)).toBe(false);
  });

  it("starts nothing when a reference leads nowhere", async () => {
    const mark = join(scratch, "started");
    const ran = await runPiped(
      binary,
      [...RUN, "touch", mark],
      { ...env, WEG: "kennwort://Büro/Gibt es nicht/password" },
      PASSPHRASE_LINE,
    );
    expect(ran.code).toBe(4);
    expect(existsSync(mark)).toBe(false);
  });

  it("says what the system cannot start, and starts no shell for it", async () => {
    const script = join(scratch, "no-shebang");
    writeFileSync(script, "echo from a shell\n", { mode: 0o755 });
    const ran = await runPiped(binary, [...RUN, script], env, PASSPHRASE_LINE);
    expect(ran.code).toBe(126);
    expect(ran.stdout).toBe("");
    expect(ran.stderr.trim().split("\n").at(-1)).toContain("ENOEXEC");
  });
});
