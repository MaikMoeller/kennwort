/**
 * `kennwort run -- <command>` (#297, docs/sicherheitsdesign.md, P-03): starts a program whose
 * environment has the fields its variables refer to (reference.ts). Whatever can be checked without
 * the account comes first, then every reference is resolved before anything starts, and the question
 * shows which program gets which fields. By then the account is locked again (account.ts), and the
 * program takes the place of this process (program.ts). No message carries a value.
 */
import type { ShownEntry, ShownField } from "@kennwort/client/entries/entries.ts";
import { m } from "@kennwort/ui/messages";
import type { Loaded } from "./account.ts";
import type { Options } from "./args.ts";
import { runsCode } from "./code-variables.ts";
import { readEnvFile, type Variables } from "./env-file.ts";
import type { Failure } from "./failure.ts";
import { findVault, pickOnly, readField } from "./find.ts";
import { isId } from "./id.ts";
import { runLines } from "./output.ts";
import { type Environment, findProgram } from "./program.ts";
import { isReference, parseReference, type Reference } from "./reference.ts";
import {
  type CliDeps,
  confirmed,
  entryNamed,
  failed,
  fieldOf,
  openKnown,
  type Result,
} from "./unlocking.ts";

type Wanted = { variable: string; reference: Reference };
/** A variable with the field it gets */
export type Granted = { variable: string; entry: ShownEntry; field: ShownField };
type Plan = { program: string; env: Environment; wanted: Wanted[] };

/** Every value, or the first failure */
const all = <T>(results: Result<T>[]): Result<T[]> => {
  const values: T[] = [];
  for (const result of results) {
    if (!result.ok) return result;
    values.push(result.value);
  }
  return { ok: true, value: values };
};

/** The inherited environment, over it each file in the order given; the later value counts */
const environmentOf = (files: readonly string[], deps: CliDeps): Result<Environment> => {
  const read = all(
    files.map((path): Result<Variables> => {
      const file = readEnvFile(path, deps.host.uid);
      return file.ok ? file : failed({ code: "env-file", path, error: file });
    }),
  );
  if (!read.ok) return read;
  // fromEntries, as a variable may be called __proto__
  const variables = [...Object.entries(deps.host.env), ...read.value.flat()];
  return { ok: true, value: Object.fromEntries(variables) };
};

const wantedBy = ([variable, value]: [string, string]): Result<Wanted> => {
  const reference = parseReference(value);
  if (!reference) return failed({ code: "bad-reference", variable });
  if (runsCode(variable)) return failed({ code: "code-variable", variable });
  return { ok: true, value: { variable, reference } };
};

/** Everything that can fail without the account, so nobody types a passphrase for nothing */
const planOf = (command: readonly string[], options: Options, deps: CliDeps): Result<Plan> => {
  if (deps.connection.platform === "win32") return failed({ code: "run-unsupported" });
  const env = environmentOf(options.envFiles ?? [], deps);
  if (!env.ok) return env;
  const wanted = all(
    Object.entries(env.value)
      .filter(([, value]) => isReference(value))
      .map(wantedBy),
  );
  if (!wanted.ok) return wanted;
  if (wanted.value.length === 0) return failed({ code: "no-references" });
  const name = command[0] ?? "";
  const program = findProgram(name, env.value.PATH, deps.host.cwd);
  if (!program.ok) return failed({ code: program.error, program: name });
  return { ok: true, value: { program: program.value, env: env.value, wanted: wanted.value } };
};

/** The field of the entry in the vault; an entry of the same name in another vault does not count */
const resolved = (reference: Reference, loaded: Loaded): Result<Omit<Granted, "variable">> => {
  const { entries, vaultNames } = loaded;
  const vault = findVault(vaultNames, reference.vault);
  if (!vault.ok)
    return failed(
      vault.error === "vault-ambiguous"
        ? { code: vault.error, value: reference.vault, candidates: vault.candidates, vaultNames }
        : { code: vault.error, value: reference.vault },
    );
  const inVault = entries.filter((entry) => entry.vault === vault.value);
  if (isId(reference.entry) && !inVault.some((entry) => entry.id === reference.entry))
    return failed({ code: "no-such-entry-id", value: reference.entry });
  const entry = entryNamed(inVault, reference.entry, vaultNames);
  if (!entry.ok) return entry;
  const field = fieldOf(pickOnly(entry.value, reference.field), reference.field);
  return field.ok ? { ok: true, value: { entry: entry.value, field: field.value } } : field;
};

const failedFor = (variable: string, cause: Failure) =>
  failed<never>({ code: "unresolved", variable, cause });

const grantedTo = (wanted: Wanted[], loaded: Loaded): Result<Granted[]> =>
  all(
    wanted.map(({ variable, reference }) => {
      const found = resolved(reference, loaded);
      return found.ok
        ? { ok: true, value: { variable, ...found.value } }
        : failedFor(variable, found.error);
    }),
  );

/** The values as of now: a one-time code is computed anew each time */
const valuesOf = (granted: Granted[], nowMs: number): Result<Variables> =>
  all(
    granted.map(({ variable, field }): Result<Variables[number]> => {
      const value = readField(field, nowMs);
      if (!value.ok) return failedFor(variable, { code: value.error });
      // The system ends a variable at NUL: the program would get half of the value
      if (value.value.includes("\0")) return failedFor(variable, { code: "nul-in-value" });
      return { ok: true, value: [variable, value.value] };
    }),
  );

export const runProgram = async (
  command: readonly string[],
  options: Options,
  deps: CliDeps,
): Promise<Failure | undefined> => {
  const plan = planOf(command, options, deps);
  if (!plan.ok) return plan.error;
  const { program, env, wanted } = plan.value;
  const loaded = await openKnown(options, deps);
  if (!loaded.ok) return loaded.error;
  const granted = grantedTo(wanted, loaded.value);
  if (!granted.ok) return granted.error;
  const readable = valuesOf(granted.value, deps.now());
  if (!readable.ok) return readable.error;
  for (const line of runLines(
    [program, ...command.slice(1)],
    granted.value,
    loaded.value.vaultNames,
  ))
    deps.io.err(line);
  if (!options.yes) {
    const yes = await confirmed(m.cli_run_confirm(), "not-started", deps);
    if (!yes.ok) return yes.error;
  }
  // Read again: the question may have stood there longer than a one-time code is valid
  const values = valuesOf(granted.value, deps.now());
  if (!values.ok) return values.error;
  const reason = await deps.host.replace(program, command, {
    ...env,
    ...Object.fromEntries(values.value),
  });
  return reason === undefined ? undefined : { code: "start-failed", program, reason };
};
