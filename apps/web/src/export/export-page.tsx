/**
 * The page „Exportieren“ (K-504): what (a vault or all), the format, the passphrase for JSON and
 * KDBX or, for CSV, the confirmation that the file is plain text. The passphrase is read from its
 * fields when the form is sent and the form is reset at once, so the page keeps it no longer than
 * the file takes to make; the file itself goes straight to a download (export.ts). An encrypted
 * export takes the attached files along unless told otherwise (#195), which the page shows step by
 * step; cancelled, left or locked meanwhile, it ends without a file.
 */
import type { ExportFormat, ExportScope } from "@kennwort/core";
import {
  Button,
  Checkbox,
  Input,
  introClass,
  m,
  pageClass,
  panelClass,
  selectClass,
} from "@kennwort/ui";
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from "solid-js";
import { guardLeaving } from "../files/guard-leaving.ts";
import { watchLock } from "../files/lock-told.ts";
import { Alert } from "../import/import-steps.tsx";
import {
  type ExportDeps,
  type ExportOutcome,
  filesLeft,
  leftOut,
  MIN_PASSPHRASE,
  runExport,
  vaultsIn,
  waitingFor,
} from "./export.ts";
import { type FileProgress, filesIn } from "./export-files.ts";
import {
  BusyStep,
  CsvWarning,
  DoneStep,
  FilesChoice,
  FilesLeft,
  NotRead,
  tooManyText,
} from "./export-steps.tsx";

export type ExportPageDeps = ExportDeps & {
  /** Only owners and admins export; the page says so to anyone else */
  allowed: () => boolean;
};

const FORMATS: { format: ExportFormat; label: () => string; hint: () => string }[] = [
  { format: "kennwort-json", label: m.export_format_json, hint: m.export_format_json_hint },
  { format: "kdbx", label: m.export_format_kdbx, hint: m.export_format_kdbx_hint },
  { format: "csv", label: m.export_format_csv, hint: m.export_format_csv_hint },
];

const ALL = "all";
const scopeOf = (value: string): ExportScope =>
  value === ALL ? { kind: "all" } : { kind: "vault", vaultId: value };

type Exported = Extract<ExportOutcome, { ok: true }>;
type State =
  | { state: "form"; error?: string | undefined }
  | { state: "busy"; progress?: FileProgress; stop?: () => void }
  | { state: "done"; outcome: Exported; csv: boolean };

/** Why the passphrase fields do not do, if they do not */
const passphraseError = (passphrase: string, repeated: string) => {
  if (passphrase.length < MIN_PASSPHRASE)
    return m.export_passphrase_short({ count: MIN_PASSPHRASE });
  return passphrase === repeated ? undefined : m.export_passphrase_mismatch();
};

const errorText = (outcome: Extract<ExportOutcome, { ok: false }>) =>
  outcome.error === "unreachable"
    ? m.export_error_unreachable({ file: outcome.file })
    : {
        empty: m.export_error_empty,
        // The form itself says which vaults it waits for
        unready: () => undefined,
        refused: m.export_error_refused,
        failed: m.export_error_failed,
        stopped: m.export_error_stopped,
        "no-worker": m.file_error_worker,
        "no-space": m.export_error_no_space,
      }[outcome.error]();

const outcomeState = (outcome: ExportOutcome, csv: boolean): State =>
  outcome.ok ? { state: "done", outcome, csv } : { state: "form", error: errorText(outcome) };

/** Which vaults still load or do not answer: a file without their entries would look complete */
const Waiting = (props: { names: string[] }) => (
  <Show when={props.names.length > 0}>
    <p
      role="status"
      class="rounded-lg border border-warning bg-warning-surface px-3 py-2 text-[13px] text-warning"
    >
      {m.export_waiting({ vaults: props.names.join(", ") })}
    </p>
  </Show>
);

const FormatChoice = (props: { value: ExportFormat; onChange: (format: ExportFormat) => void }) => {
  const id = createUniqueId();
  return (
    <fieldset class="grid gap-2 sm:grid-cols-3">
      <legend class="mb-2 text-xs font-medium">{m.export_format()}</legend>
      <For each={FORMATS}>
        {(choice) => (
          <label class="group flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border border-border p-3 transition-colors hover:border-primary/60 has-[:checked]:border-primary has-[:checked]:bg-accent">
            <input
              type="radio"
              name={`${id}-format`}
              value={choice.format}
              checked={props.value === choice.format}
              onChange={() => props.onChange(choice.format)}
              class="mt-1"
            />
            <span class="grid">
              <span class="text-[13px] font-medium">{choice.label()}</span>
              <span class="text-xs text-muted-foreground group-has-[:checked]:text-foreground">
                {choice.hint()}
              </span>
            </span>
          </label>
        )}
      </For>
    </fieldset>
  );
};

type ExportRequest = Omit<Parameters<typeof runExport>[1], "withFiles"> & { takeFiles: boolean };

/** What the form chose; kept by the page, so an error does not reset it */
type Choice = {
  format: () => ExportFormat;
  setFormat: (format: ExportFormat) => void;
  scope: () => string;
  setScope: (scope: string) => void;
  withFiles: () => boolean;
  setWithFiles: (on: boolean) => void;
};

const ExportForm = (props: {
  deps: ExportPageDeps;
  choice: Choice;
  onExport: (request: ExportRequest) => void;
  error?: string | undefined;
}) => {
  const id = createUniqueId();
  const { format, setFormat, scope, setScope, withFiles, setWithFiles } = props.choice;
  const [missing, setMissing] = createSignal<string>();
  const csv = () => format() === "csv";
  const chosen = () => vaultsIn(scopeOf(scope()), props.deps.vaults());
  const files = createMemo(() => filesIn(chosen(), format()));
  /** Whether there are files this export could take along */
  const takes = () => !csv() && props.deps.files !== undefined && files().count > 0;
  const waiting = () => waitingFor(scopeOf(scope()), props.deps).map((vault) => vault.name);
  const submit = (form: HTMLFormElement) => {
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
    const passphrase = field("passphrase")?.value ?? "";
    const repeated = field("passphrase-repeat")?.value ?? "";
    const problem = csv()
      ? field("plain-text")?.checked
        ? undefined
        : m.export_csv_confirm_missing()
      : takes() && withFiles() && !files().fits
        ? tooManyText(format())
        : passphraseError(passphrase, repeated);
    // The fields let go of the passphrase at once: the request is all the export keeps
    form.reset();
    if (problem) return setMissing(problem);
    props.onExport({
      format: format(),
      scope: scopeOf(scope()),
      passphrase,
      takeFiles: takes() && withFiles(),
    });
  };
  return (
    <form
      class={`${panelClass} gap-4`}
      onSubmit={(event) => {
        event.preventDefault();
        setMissing(undefined);
        submit(event.currentTarget);
      }}
    >
      <div class="grid gap-1.5">
        <label for={`${id}-scope`} class="text-xs font-medium">
          {m.export_scope()}
        </label>
        <select
          id={`${id}-scope`}
          class={selectClass}
          value={scope()}
          onChange={(event) => setScope(event.currentTarget.value)}
        >
          <option value={ALL}>{m.export_scope_all()}</option>
          <For each={props.deps.vaults()} keyed={(vault) => vault.idText}>
            {(vault) => <option value={vault().idText}>{vault().name}</option>}
          </For>
        </select>
      </div>
      <FormatChoice value={format()} onChange={setFormat} />
      <Show when={takes()}>
        <FilesChoice
          files={files()}
          format={format()}
          checked={withFiles()}
          lockMinutes={props.deps.files?.lock?.minutes()}
          onChange={setWithFiles}
        />
      </Show>
      <Show
        when={csv()}
        fallback={
          <div class="grid gap-3">
            <Input
              name="passphrase"
              label={m.export_passphrase()}
              hint={m.export_passphrase_hint({ count: MIN_PASSPHRASE })}
              type="password"
              autocomplete="new-password"
            />
            <Input
              name="passphrase-repeat"
              label={m.export_passphrase_repeat()}
              type="password"
              autocomplete="new-password"
            />
          </div>
        }
      >
        <CsvWarning />
        <label class="flex min-h-11 items-center gap-2 text-[13px] md:min-h-0">
          <Checkbox name="plain-text" />
          {m.export_csv_confirm()}
        </label>
      </Show>
      <FilesLeft
        count={
          takes() && withFiles() ? files().left : filesLeft(scopeOf(scope()), props.deps.vaults())
        }
      />
      <NotRead left={leftOut(scopeOf(scope()), props.deps)} />
      <p class="text-xs text-muted-foreground">{m.export_audit_hint()}</p>
      <Alert text={missing() ?? props.error} />
      <Waiting names={waiting()} />
      <Button type="submit" variant="primary" class="w-fit" disabled={waiting().length > 0}>
        {m.export_start()}
      </Button>
    </form>
  );
};

export const ExportPage = (props: { deps: ExportPageDeps }) => {
  const [state, setState] = createSignal<State>({ state: "form" });
  const [format, setFormat] = createSignal<ExportFormat>("kennwort-json");
  const [chosenScope, setScope] = createSignal(ALL);
  // As the select shows it: a vault that is gone is no longer the choice, one that is back is again
  const scope = () =>
    props.deps.vaults().some((vault) => vault.idText === chosenScope()) ? chosenScope() : ALL;
  const [withFiles, setWithFiles] = createSignal(true);
  const choice = { format, setFormat, scope, setScope, withFiles, setWithFiles };
  const stop = { last: undefined as AbortController | undefined };
  watchLock(
    () => props.deps.files?.lock,
    "export",
    () => (state().state === "busy" ? { finished: 0, total: 1 } : undefined),
  );
  // Left or locked: files on their way end, and no export is saved
  onCleanup(() => stop.last?.abort());
  guardLeaving(() => state().state === "busy");
  const cutText = () => props.deps.files?.lock?.cut("export") && m.export_cut_by_lock();
  const run = async ({ takeFiles, ...request }: ExportRequest) => {
    const controller = new AbortController();
    stop.last = controller;
    props.deps.files?.lock?.clear();
    const end = () => controller.abort();
    setState({ state: "busy" });
    const outcome = await runExport(props.deps, {
      ...request,
      withFiles: takeFiles
        ? {
            signal: controller.signal,
            onProgress: (progress) => setState({ state: "busy", progress, stop: end }),
          }
        : undefined,
    });
    setState(outcomeState(outcome, request.format === "csv"));
  };
  return (
    <section aria-labelledby="page-title" class={pageClass()}>
      <h1 id="page-title" class="mb-1 text-[28px] font-semibold md:text-lg">
        {m.export_title()}
      </h1>
      <Show
        when={props.deps.allowed()}
        fallback={<p class={`${panelClass} text-[13px]`}>{m.export_not_allowed()}</p>}
      >
        <p class={introClass}>{m.export_intro()}</p>
        <Switch>
          <Match
            when={(() => {
              const s = state();
              return s.state === "busy" ? s : undefined;
            })()}
          >
            {(busy) => (
              <BusyStep
                progress={busy().progress}
                lockMinutes={props.deps.files?.lock?.minutes()}
                onStop={busy().stop}
              />
            )}
          </Match>
          <Match
            when={(() => {
              const s = state();
              return s.state === "done" ? s : undefined;
            })()}
          >
            {(done) => (
              <DoneStep
                outcome={done().outcome}
                csv={done().csv}
                onAgain={() => setState({ state: "form" })}
              />
            )}
          </Match>
          <Match
            when={(() => {
              const s = state();
              return s.state === "form" ? s : undefined;
            })()}
          >
            {(form) => (
              <div class="grid gap-4">
                {/* Above the form: whoever unlocks again sees the top of the page */}
                <Alert text={cutText()} />
                <ExportForm
                  deps={props.deps}
                  choice={choice}
                  onExport={(request) => void run(request)}
                  error={form().error}
                />
              </div>
            )}
          </Match>
        </Switch>
      </Show>
    </section>
  );
};
