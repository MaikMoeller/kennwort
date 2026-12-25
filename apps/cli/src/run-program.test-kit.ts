/**
 * `kennwort run` in tests (#297) without a server and without starting anything: two entries of
 * Weber Haustechnik, a scripted terminal, and a program whose start is written down.
 */
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShownEntry, ShownField } from "@kennwort/client/entries/entries.ts";
import type { Loaded, withAccount } from "./account.ts";
import { parseArgs } from "./args.ts";
import { type CliDeps, run } from "./commands.ts";
import { writeDevice } from "./device-file.ts";
import type { Answer } from "./terminal.ts";

export const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
export const PASSWORD = "Kupfer-Rohr-42";
export const PIN = "4711-geheim";
const TOTP = "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP";
export const folder = mkdtempSync(join(tmpdir(), "kennwort-run-"));
export const program = join(folder, "psql");
writeFileSync(program, "#!/bin/sh\n");
chmodSync(program, 0o755);

export const field = (
  id: string,
  kind: ShownField["kind"],
  value: string,
  label = id,
): ShownField => ({
  id,
  label,
  kind,
  value,
});
export const entry = (
  id: string,
  title: string,
  vault: string,
  fields: ShownField[],
): ShownEntry => ({
  id,
  type: "login",
  title,
  subtitle: "",
  fields,
  username: "",
  password: "",
  website: "",
  vault,
  favorite: false,
  tags: [],
  history: [],
  weak: false,
  reused: 0,
  changedAt: 0,
  changedBy: "",
  access: [],
});
export const datev = entry("e-datev", "DATEV", "v-buero", [
  field("username", "text", "anna@weber-haustechnik.de", "Benutzername"),
  field("password", "secret", PASSWORD, "Passwort"),
  field("totp", "totp", TOTP, "Einmal-Code"),
  field("leer", "text", ""),
  field("attachment:Zm9v", "secret", '{"key":"geheim"}', "Vertrag.pdf"),
]);
const alarm = entry("e-alarm", "Alarmanlage", "v-privat", [field("pin", "secret", PIN, "PIN")]);
const account = (...entries: ShownEntry[]): Loaded => ({
  entries,
  vaultNames: new Map([
    ["v-buero", "Büro"], // i18n-ignore: sample data
    ["v-privat", "Privat"],
  ]),
  refusedVaults: 0,
  refusedEntries: 0,
});

type Started = { path: string; argv: readonly string[]; env: Record<string, string> };
type Setup = {
  env?: Record<string, string>;
  answers?: Answer[];
  entries?: ShownEntry[];
  vaultNames?: Loaded["vaultNames"];
  overrides?: Partial<CliDeps>;
};
export const typed = (value: string): Answer => ({ ok: true, value });

/** `kennwort run` with a scripted terminal; what would start is written down instead */
export const running = async (argv: string[], setup: Setup = {}) => {
  const err: string[] = [];
  const out: string[] = [];
  const prompts: string[] = [];
  const started: Started[] = [];
  const answers = setup.answers ?? [typed(PASSPHRASE), typed("j")];
  const open: typeof withAccount = async () => ({
    ok: true,
    value: {
      ...account(...(setup.entries ?? [datev, alarm])),
      ...(setup.vaultNames ? { vaultNames: setup.vaultNames } : {}),
    },
  });
  const deps: CliDeps = {
    io: {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      ask: async (prompt) => {
        prompts.push(prompt);
        return answers.shift() ?? { ok: false, error: "no-terminal" };
      },
      stdin: async () => undefined,
      stdoutIsTerminal: false,
    },
    devicePath: join(mkdtempSync(join(tmpdir(), "kennwort-cli-")), "kennwort", "device.json"),
    connection: {
      send: fetch,
      platform: "linux",
      kept: { read: () => undefined, keep: () => true },
    },
    now: () => 0,
    random: (length) => new Uint8Array(length).fill(3),
    open,
    host: {
      env: { PATH: folder, ...setup.env },
      cwd: folder,
      uid: process.getuid?.() ?? 0,
      replace: async (path, args, env) => {
        started.push({ path, argv: args, env });
        return undefined;
      },
    },
    ...setup.overrides,
  };
  writeDevice(deps.devicePath, {
    server: "https://kennwort.weber-haustechnik.test",
    accountId: new Uint8Array(16).fill(7),
    secretKey: new Uint8Array(16).fill(9),
    deviceId: new Uint8Array(16).fill(3),
  });
  const parsed = parseArgs(["run", ...argv]);
  if (!parsed.ok) throw new Error(parsed.error.kind);
  const code = await run(parsed.value, deps);
  const shown = [...err, ...out, ...prompts].join("\n");
  return { code, err, prompts, started, shown };
};
export const envFile = (text: string) => {
  const path = join(mkdtempSync(join(folder, "env-")), "app.env");
  writeFileSync(path, text, { mode: 0o600 });
  return path;
};
export const PASSWORD_REF = "kennwort://Büro/DATEV/password"; // i18n-ignore: sample data
