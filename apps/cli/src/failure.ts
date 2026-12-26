/**
 * Why a command did not do what it was asked (K-606), as a value: every command ends with nothing
 * or one of these, which main.ts turns into lines on stderr and an exit code. A failure carries
 * only what may be shown: names of options, IDs, titles and paths, never a passphrase or a secret.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { ServerError } from "@kennwort/client/session/server-url.ts";
import { m } from "@kennwort/ui/messages";
import type { AccountError } from "./account.ts";
import type { UsageError } from "./args.ts";
import type { DeviceFileError } from "./device-file.ts";
import type { EnvFileError } from "./env-file.ts";
import { candidateLine, plain, vaultLine } from "./output.ts";

type PathCode = DeviceFileError | "storage-failed" | "logout-failed";

export type Failure =
  | { code: "usage"; usage: UsageError }
  | {
      code:
        | AccountError
        | ServerError
        | "invalid-account"
        | "wrong-passphrase-known"
        | "not-logged-in"
        | "no-terminal"
        | "cancelled"
        | "not-confirmed"
        | "not-started"
        | "no-matches"
        | "empty-field"
        | "invalid-totp"
        | "nul-in-value"
        | "no-references"
        | "run-unsupported";
    }
  | { code: PathCode; path: string }
  | { code: "not-found"; value: string }
  | { code: "no-such-entry-id"; value: string }
  | {
      code: "ambiguous";
      value: string;
      candidates: ShownEntry[];
      vaultNames: ReadonlyMap<string, string | undefined>;
    }
  | { code: "vault-not-found" | "no-such-vault-id"; value: string }
  | {
      code: "vault-ambiguous";
      value: string;
      candidates: string[];
      vaultNames: ReadonlyMap<string, string | undefined>;
    }
  | { code: "no-field" | "ambiguous-field"; value: string; fields: string[] }
  // kennwort run: the variable and why its reference leads to no value
  | { code: "unresolved"; variable: string; cause: Failure }
  | { code: "bad-reference" | "code-variable"; variable: string }
  | { code: "env-file"; path: string; error: EnvFileError }
  | { code: "program-not-found" | "program-not-executable"; program: string }
  | { code: "start-failed"; program: string; reason: string };

/**
 * 0 done, 1 error, 2 wrong usage, 3 not confirmed, 4 not found; 126 and 127 as shells give them for
 * a program that cannot be run or is not there (docs/cli.md)
 */
export const EXIT = {
  ok: 0,
  failed: 1,
  usage: 2,
  notConfirmed: 3,
  notFound: 4,
  notExecutable: 126,
  noProgram: 127,
} as const;

/** Every other failure is an error (1) */
const EXIT_OF: Partial<Record<Failure["code"], number>> = {
  usage: EXIT.usage,
  "bad-reference": EXIT.usage,
  "code-variable": EXIT.usage,
  "env-file": EXIT.usage,
  "no-references": EXIT.usage,
  "not-confirmed": EXIT.notConfirmed,
  "not-started": EXIT.notConfirmed,
  cancelled: EXIT.notConfirmed,
  "no-matches": EXIT.notFound,
  "not-found": EXIT.notFound,
  "no-such-entry-id": EXIT.notFound,
  "no-such-vault-id": EXIT.notFound,
  ambiguous: EXIT.notFound,
  "vault-not-found": EXIT.notFound,
  "vault-ambiguous": EXIT.notFound,
  "no-field": EXIT.notFound,
  "ambiguous-field": EXIT.notFound,
  "program-not-executable": EXIT.notExecutable,
  "start-failed": EXIT.notExecutable,
  "program-not-found": EXIT.noProgram,
};

export const exitOf = (failure: Failure): number => {
  if (failure.code !== "unresolved") return EXIT_OF[failure.code] ?? EXIT.failed;
  // An empty field is a missing value for the program, though `get` calls it an error
  return failure.cause.code === "empty-field" ? EXIT.notFound : exitOf(failure.cause);
};

const USAGE: Record<UsageError["kind"], (inputs: { value: string }) => string> = {
  "unknown-command": m.cli_error_unknown_command,
  "unknown-option": m.cli_error_unknown_option,
  "missing-value": m.cli_error_missing_value,
  "missing-argument": m.cli_error_missing_argument,
  "missing-program": m.cli_error_missing_program,
  "extra-argument": m.cli_error_extra_argument,
};

const SIMPLE: Partial<Record<Failure["code"], () => string>> = {
  "wrong-passphrase": m.cli_error_wrong_passphrase,
  "wrong-passphrase-known": m.cli_error_wrong_passphrase_known,
  "rolled-back": m.cli_error_rolled_back,
  "other-address": m.error_other_address,
  "server-outdated": m.error_server_outdated,
  "too-many-requests": m.cli_error_too_many_requests,
  unreachable: m.cli_error_unreachable,
  untrusted: m.cli_error_untrusted,
  "invalid-server": m.cli_error_invalid_server,
  "insecure-server": m.cli_error_insecure_server,
  "invalid-account": m.cli_error_invalid_account,
  "not-logged-in": m.cli_error_not_logged_in,
  "no-terminal": m.cli_error_no_terminal,
  cancelled: m.cli_error_cancelled,
  "not-confirmed": m.cli_not_confirmed,
  "no-matches": m.cli_error_no_matches,
  "empty-field": m.cli_error_empty_field,
  "invalid-totp": m.cli_error_invalid_totp,
  "not-started": m.cli_run_not_started,
  "nul-in-value": m.cli_error_nul_in_value,
  "no-references": m.cli_error_no_references,
  "run-unsupported": m.cli_error_run_unsupported,
};

const WITH_PATH: Record<PathCode, (inputs: { path: string }) => string> = {
  "insecure-device-file": m.cli_error_insecure_device_file,
  "damaged-device-file": m.cli_error_damaged_device_file,
  "storage-failed": m.cli_error_storage_failed,
  "logout-failed": m.cli_error_logout_failed,
};

const ENV_FILE: Record<
  Exclude<EnvFileError["problem"], "format">,
  typeof m.cli_error_env_foreign
> = {
  unreadable: m.cli_error_env_unreadable,
  "not-a-file": m.cli_error_env_not_a_file,
  foreign: m.cli_error_env_foreign,
  writable: m.cli_error_env_writable,
  "not-utf8": m.cli_error_env_not_utf8,
};

const envFileLine = (path: string, error: EnvFileError) =>
  error.problem === "format"
    ? m.cli_error_env_format({ path, line: error.line })
    : ENV_FILE[error.problem]({ path });

/** The lines that say why, in the language of the locale (locale.ts) */
export const describeFailure = (failure: Failure): string[] => {
  switch (failure.code) {
    case "usage":
      return [USAGE[failure.usage.kind]({ value: plain(failure.usage.value) })];
    case "not-found":
      return [m.cli_error_not_found({ value: plain(failure.value) })];
    case "no-such-entry-id":
      return [m.cli_error_no_such_entry_id({ value: plain(failure.value) })];
    case "vault-not-found":
      return [m.cli_error_vault_not_found({ value: plain(failure.value) })];
    case "no-such-vault-id":
      return [m.cli_error_no_such_vault_id({ value: plain(failure.value) })];
    case "ambiguous":
      return [
        m.cli_error_ambiguous({ value: plain(failure.value) }),
        ...failure.candidates.map((entry) => candidateLine(entry, failure.vaultNames)),
      ];
    case "vault-ambiguous":
      return [
        m.cli_error_vault_ambiguous({ value: plain(failure.value) }),
        ...failure.candidates.map((id) => vaultLine(id, failure.vaultNames)),
      ];
    case "no-field":
    case "ambiguous-field": {
      const text = failure.code === "no-field" ? m.cli_error_no_field : m.cli_error_ambiguous_field;
      return [text({ value: plain(failure.value), fields: plain(failure.fields.join(", ")) })];
    }
    case "unresolved": {
      const variable = plain(failure.variable);
      return [m.cli_error_unresolved({ variable }), ...describeFailure(failure.cause)];
    }
    case "bad-reference":
      return [m.cli_error_bad_reference({ variable: plain(failure.variable) })];
    case "code-variable":
      return [m.cli_error_code_variable({ variable: plain(failure.variable) })];
    case "env-file":
      return [envFileLine(plain(failure.path), failure.error)];
    case "program-not-found":
      return [m.cli_error_program_not_found({ program: plain(failure.program) })];
    case "program-not-executable":
      return [m.cli_error_program_not_executable({ program: plain(failure.program) })];
    case "start-failed":
      return [
        m.cli_error_start_failed({ program: plain(failure.program), reason: failure.reason }),
      ];
    default:
      return "path" in failure
        ? [WITH_PATH[failure.code]({ path: plain(failure.path) })]
        : [(SIMPLE[failure.code] ?? m.cli_error_unexpected)()];
  }
};
