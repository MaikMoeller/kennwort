/** What the export page (K-504, #195) shows around its form: hints, the way through the files, the end */
import type { ExportFormat } from "@kennwort/core";
import { Button, Checkbox, m, Progress, panelClass, panelTitleClass } from "@kennwort/ui";
import { createUniqueId, For, Show } from "solid-js";
import { resealError, sizeText } from "../files/file-texts.ts";
import { MissingFiles } from "../files/missing-files.tsx";
import type { ExportOutcome, LeftOut } from "./export.ts";
import type { FileProgress, filesIn } from "./export-files.ts";

const warningClass =
  "rounded-lg border border-warning bg-warning-surface px-3 py-2 text-[13px] text-warning";

export const CsvWarning = () => (
  <p role="note" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
    {m.export_csv_warning()}
  </p>
);

/** Said before the export and after it: who keeps the file as a backup must not count on these */
export const FilesLeft = (props: { count: number }) => (
  <Show when={props.count > 0}>
    <p role="note" class={warningClass}>
      {m.export_files_left({ count: props.count })}
    </p>
  </Show>
);

/** Said before the export and after it: what this device could not read is not in the file, or
 * only as it was before (#323) */
export const NotRead = (props: { left: LeftOut }) => (
  <Show when={props.left.entries.length + props.left.outdated.length > 0 || props.left.vaults > 0}>
    <div role="note" class={warningClass}>
      <For each={props.left.entries}>{(vault) => <p>{m.export_left_entries(vault)}</p>}</For>
      <For each={props.left.outdated}>{(vault) => <p>{m.export_left_outdated(vault)}</p>}</For>
      <Show when={props.left.vaults > 0}>
        <p>{m.export_left_vaults({ count: props.left.vaults })}</p>
      </Show>
    </div>
  </Show>
);

/** KeePass's database is made in one piece in memory, so it takes far less than Kennwort's own */
export const tooManyText = (format: ExportFormat): string =>
  format === "kdbx" ? m.export_files_too_many_kdbx() : m.export_files_too_many();

/** Whether the attached files come along, with what that means in size */
export const FilesChoice = (props: {
  files: ReturnType<typeof filesIn>;
  format: ExportFormat;
  checked: boolean;
  /** The automatic lock would end it: said before and during the export */
  lockMinutes: number | undefined;
  onChange: (on: boolean) => void;
}) => {
  const id = createUniqueId();
  return (
    <div class="grid gap-1">
      <label class="flex min-h-11 items-center gap-2 text-[13px] md:min-h-0">
        <Checkbox
          name="with-files"
          checked={props.checked}
          aria-describedby={`${id}-hint`}
          onChange={(event) => props.onChange(event.currentTarget.checked)}
        />
        {m.export_with_files({ count: props.files.count, size: sizeText(props.files.size) })}
      </label>
      <p id={`${id}-hint`} class="text-xs text-muted-foreground">
        {props.format === "kdbx" ? m.export_with_files_hint_kdbx() : m.export_with_files_hint()}{" "}
        {props.checked && props.lockMinutes ? m.export_lock_hint({ count: props.lockMinutes }) : ""}
      </p>
      <Show when={props.checked && !props.files.fits}>
        <p role="note" class={warningClass}>
          {tooManyText(props.format)}
        </p>
      </Show>
    </div>
  );
};

/** The log and the file; with files, which one is on its way, and the way out */
export const BusyStep = (props: {
  progress: FileProgress | undefined;
  lockMinutes: number | undefined;
  onStop: (() => void) | undefined;
}) => (
  <div class={panelClass}>
    <Show
      when={props.progress}
      fallback={
        <p role="status" class="text-[13px] text-muted-foreground">
          {m.export_busy()}
        </p>
      }
    >
      {(progress) => (
        <>
          <Progress max={100} value={progress().percent} label={m.export_title()} />
          <p role="status" class="text-[13px] wrap-anywhere">
            {m.export_files_progress({
              number: progress().number,
              of: progress().of,
              name: progress().name,
            })}
          </p>
          <p class="text-xs text-muted-foreground">
            {m.export_files_stay()}{" "}
            {props.lockMinutes ? m.export_lock_hint({ count: props.lockMinutes }) : ""}
          </p>
          <Button class="w-fit" onClick={() => props.onStop?.()}>
            {m.export_cancel()}
          </Button>
        </>
      )}
    </Show>
  </div>
);

export const DoneStep = (props: {
  outcome: Extract<ExportOutcome, { ok: true }>;
  csv: boolean;
  onAgain: () => void;
}) => (
  <div class={`${panelClass} gap-4`}>
    <h2 class={panelTitleClass}>{m.export_done_title()}</h2>
    <p role="status">{m.export_done({ count: props.outcome.count, name: props.outcome.name })}</p>
    <MissingFiles
      title={m.export_files_missing({ count: props.outcome.missing?.length ?? 0 })}
      files={(props.outcome.missing ?? []).map(({ entry, name, why }) => ({
        entry,
        name,
        reason: resealError(why),
      }))}
    />
    <NotRead left={props.outcome.left} />
    <FilesLeft count={props.outcome.files} />
    <p role="note" class={warningClass}>
      {props.csv ? m.export_done_csv() : m.export_done_keep()}
    </p>
    <Button class="w-fit" onClick={() => props.onAgain()}>
      {m.export_again()}
    </Button>
  </div>
);
