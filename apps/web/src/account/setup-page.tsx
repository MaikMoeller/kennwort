/**
 * The first owner of a company (P-01, P-07): setup code, the names of the company and the owner,
 * which the new root key signs (#178), and a passphrase, then the recovery kit
 */
import { cleanMemberName, MEMBER_NAME_LENGTH } from "@kennwort/core";
import { Button, Input, m, PassphraseInput, verbatim } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card, createFormError, type FormErrors, passphraseProblem } from "./form.tsx";
import { MadeKit } from "./kit.tsx";
import { namesProblem } from "./names-problem.ts";

export const PassphraseFields = (props: {
  onInput: (passphrase: string, repeated: string) => void;
  /** A new one for an account that has or had one (changed or forgotten): the labels say so */
  fresh?: boolean;
  errors: FormErrors;
}) => {
  let passphrase = "";
  let repeated = "";
  return (
    <>
      <PassphraseInput
        label={props.fresh ? m.passphrase_new() : m.passphrase()}
        hint={m.passphrase_hint()}
        error={props.errors.at("passphrase")}
        autocomplete="new-password"
        onInput={(event) => {
          passphrase = event.currentTarget.value;
          props.onInput(passphrase, repeated);
        }}
      />
      <PassphraseInput
        label={props.fresh ? m.passphrase_new_repeat() : m.passphrase_repeat()}
        error={props.errors.at("repeated")}
        autocomplete="new-password"
        onInput={(event) => {
          repeated = event.currentTarget.value;
          props.onInput(passphrase, repeated);
        }}
      />
    </>
  );
};

type Typed = { code: string; company: string; name: string };

/** What is wrong with the code and the names, top to bottom; undefined when nothing is */
const typedProblem = ({ code, company, name }: Typed) =>
  code.trim() === "" ? ("code-missing" as const) : namesProblem(company, name);

const TypedFields = (props: { errors: FormErrors; onInput: (part: Partial<Typed>) => void }) => (
  <>
    <Input
      label={m.setup_code()}
      hint={m.setup_code_hint()}
      error={props.errors.at("code")}
      autocomplete="off"
      {...verbatim}
      onInput={(event) => props.onInput({ code: event.currentTarget.value })}
    />
    <Input
      label={m.setup_company()}
      hint={m.setup_company_hint()}
      error={props.errors.at("company")}
      autocomplete="organization"
      maxlength={MEMBER_NAME_LENGTH}
      onInput={(event) => props.onInput({ company: event.currentTarget.value })}
    />
    <Input
      label={m.setup_name()}
      hint={m.setup_name_hint()}
      error={props.errors.at("name")}
      autocomplete="name"
      maxlength={MEMBER_NAME_LENGTH}
      onInput={(event) => props.onInput({ name: event.currentTarget.value })}
    />
  </>
);

export const SetupPage = (props: { nav: Navigation; session: Session }) => {
  const [typed, setTyped] = createSignal<Typed>({ code: "", company: "", name: "" });
  const [passphrase, setPassphrase] = createSignal({ value: "", repeated: "" });
  const errors = createFormError();
  const [busy, setBusy] = createSignal(false);
  const [keys, setKeys] = createSignal<NewKeys>();
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    // What is missing first, top to bottom: an empty form is not „too short“ (issue 199)
    const problem =
      typedProblem(typed()) ?? passphraseProblem(passphrase().value, passphrase().repeated);
    if (problem) return errors.fail(problem);
    setBusy(true);
    const { code, company, name } = typed();
    const result = await props.session.setUp(code, passphrase().value, {
      company: cleanMemberName(company),
      owner: cleanMemberName(name),
    });
    setBusy(false);
    if (result.ok) setKeys(result.value);
    else errors.fail(result.error);
  };
  return (
    <Show
      when={keys()}
      fallback={
        <Card title={m.setup_title()} error={errors.card()}>
          <form class="grid gap-4" onSubmit={submit}>
            <TypedFields
              errors={errors}
              onInput={(part) => setTyped((known) => ({ ...known, ...part }))}
            />
            <PassphraseFields
              errors={errors}
              onInput={(value, repeated) => setPassphrase({ value, repeated })}
            />
            <Button type="submit" variant="primary" disabled={busy()}>
              {busy() ? m.working() : m.setup_submit()}
            </Button>
          </form>
        </Card>
      }
    >
      {(made) => <MadeKit keys={made()} session={props.session} nav={props.nav} />}
    </Show>
  );
};
