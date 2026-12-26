/** What the account screens share: the card they sit on, error texts and the passphrase rule */
import { Icon, m } from "@kennwort/ui";
import { Lock } from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { createSignal, flush, Show } from "solid-js";
import type { SessionError } from "../session/session.ts";
import type { NamesProblem } from "./names-problem.ts";
import { type PassphraseWeakness, passphraseWeakness } from "./passphrase-rule.ts";

type FormError =
  | SessionError
  | "unlock-known"
  | "unlock-new"
  | "passphrase-mismatch"
  | PassphraseWeakness
  | "passphrase-missing"
  | "code-missing"
  | "account-missing"
  | "secret-key-missing"
  | "own-passphrase-missing"
  | "recovery-key-missing"
  | NamesProblem;

export const errorText = (error: FormError): string =>
  ({
    "wrong-code": m.error_wrong_code(),
    "invalid-invitation": m.error_invalid_invitation(),
    "too-many-requests": m.error_too_many(),
    "wrong-passphrase": m.error_wrong_passphrase(),
    "unlock-known": m.error_unlock_known(),
    "unlock-new": m.error_unlock_new(),
    "wrong-recovery-key": m.error_wrong_recovery_key(),
    "rolled-back": m.error_rolled_back(),
    "other-address": m.error_other_address(),
    "server-outdated": m.error_server_outdated(),
    unreachable: m.error_unreachable(),
    unexpected: m.error_unexpected(),
    "passphrase-mismatch": m.error_passphrase_mismatch(),
    "passphrase-short": m.error_passphrase_short(),
    "passphrase-common": m.error_passphrase_common(),
    "passphrase-missing": m.error_passphrase_missing(),
    "code-missing": m.error_code_missing(),
    "account-missing": m.error_account_missing(),
    "secret-key-missing": m.error_secret_key_missing(),
    "own-passphrase-missing": m.error_own_passphrase_missing(),
    "recovery-key-missing": m.error_recovery_key_missing(),
    "company-missing": m.error_company_missing(),
    "name-missing": m.error_name_missing(),
    "company-invalid": m.error_company_invalid(),
    "name-invalid": m.error_name_invalid(),
  })[error];

/** The fields of the account screens an error can be about */
export type FormField =
  | "code"
  | "company"
  | "name"
  | "account"
  | "secret-key"
  | "recovery-key"
  | "current"
  | "passphrase"
  | "repeated";

/** The field an error is certainly about; one that may be about several stands above the form (#326) */
const FIELD_OF: Partial<Record<FormError, FormField>> = {
  "code-missing": "code",
  "wrong-code": "code",
  "company-missing": "company",
  "company-invalid": "company",
  "name-missing": "name",
  "name-invalid": "name",
  "account-missing": "account",
  "secret-key-missing": "secret-key",
  "recovery-key-missing": "recovery-key",
  "own-passphrase-missing": "passphrase",
  "unlock-known": "passphrase",
  "passphrase-missing": "passphrase",
  "passphrase-short": "passphrase",
  "passphrase-common": "passphrase",
  "passphrase-mismatch": "repeated",
};

/** The one error of a form: at the field it is about, or on the card when it is about none */
export const createFormError = () => {
  const [shown, setShown] = createSignal<{ text: string; field?: FormField | undefined }>();
  const clear = () => {
    setShown(undefined);
    flush();
  };
  /** Gone first, so the same error again is read again and takes the cursor to its field again */
  const say = (text: string, field?: FormField) => {
    clear();
    setShown({ text, field });
  };
  return {
    say,
    fail: (error: FormError) => say(errorText(error), FIELD_OF[error]),
    clear,
    /** The error that belongs to no field */
    card: () => (shown()?.field ? undefined : shown()?.text),
    at: (field: FormField) => (shown()?.field === field ? shown()?.text : undefined),
  };
};

export type FormErrors = ReturnType<typeof createFormError>;

/**
 * What is wrong with a new passphrase typed twice: that it is missing, then its weakness
 * (passphrase-rule.ts), then that the two differ
 */
export const passphraseProblem = (passphrase: string, repeated: string) =>
  passphrase.trim() === ""
    ? ("passphrase-missing" as const)
    : (passphraseWeakness(passphrase) ??
      (passphrase !== repeated ? ("passphrase-mismatch" as const) : undefined));

/** The brand mark above every account card: the lock that Kennwort stands for */
const Mark = () => (
  <div
    aria-hidden="true"
    class="mx-auto grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm"
  >
    <Icon icon={Lock} />
  </div>
);

export const Card = (props: {
  title: string;
  children: JSX.Element;
  error?: string | undefined;
}) => (
  <main class="grid min-h-dvh place-items-center bg-muted px-4 py-10">
    <div class="grid w-full max-w-sm gap-6">
      <section
        aria-labelledby="card-title"
        class="grid gap-5 rounded-xl border border-border bg-background p-6 shadow-sm md:p-8"
      >
        <div class="grid gap-3 text-center">
          <Mark />
          <h1 id="card-title" class="text-xl font-semibold tracking-tight">
            {props.title}
          </h1>
        </div>
        <Show when={props.error}>
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {props.error}
          </p>
        </Show>
        {props.children}
      </section>
      <p class="text-center text-xs text-muted-foreground">{m.card_tagline()}</p>
    </div>
  </main>
);
