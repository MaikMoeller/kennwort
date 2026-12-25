/**
 * The preview of an import and what follows it (K-501): how many entries of each type, the target
 * vault, folders as tags, every entry with title, username and address – never a secret – marked
 * as a duplicate (skipped unless taken anyway) or weak, a code with the login it can go into
 * (K-503 Teil 2); then the progress, and at the end the reminder to delete the export file and
 * the way to „Zum Ändern“.
 */

import { fileLabel } from "@kennwort/client/entries/entry-files.ts";
import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { typeLabel } from "@kennwort/client/entries/entry-types.ts";
import { saveErrorText } from "@kennwort/client/entries/save-error-text.ts";
import type { ImportedEntry } from "@kennwort/core";
import {
  Button,
  buttonClass,
  Checkbox,
  m,
  Progress,
  panelClass,
  panelTitleClass,
} from "@kennwort/ui";
import { createMemo, createSignal, createUniqueId, For, flush, onCleanup, Show } from "solid-js";
import { createTarget, TargetChoice, type TargetVault } from "../entries/target-vault.tsx";
import { resealError, sizeText, uploadError } from "../files/file-texts.ts";
import { MissingFiles } from "../files/missing-files.tsx";
import { Link } from "../frame/link.tsx";
import type { Navigation } from "../navigation.ts";
import type { FileSource } from "./file-source.ts";
import {
  endedInEntry,
  type FilesOutcome,
  filesToImport,
  type MissingFile,
} from "./import-files.ts";
import { chipClass, Row } from "./import-row.tsx";
import { Alert } from "./import-steps.tsx";
import {
  type Comparable,
  contentsToImport,
  countByType,
  previewRows,
  targetOf,
} from "./preview.ts";

/** Files whose entry the export does not tell for certain: the person attaches them, not a guess */
const Unplaced = (props: { files: FileSource["unplaced"] }) => (
  <MissingFiles
    title={m.import_files_unplaced({ count: props.files.length })}
    files={props.files.map((file) => ({
      entry: file.entry === undefined ? undefined : fileLabel({ name: file.entry }),
      name: fileLabel(file),
      reason: m.import_files_unplaced_hint(),
    }))}
  />
);

export const PreviewStep = (props: {
  entries: ImportedEntry[];
  /** Codes of an authenticator's export Kennwort leaves out (HOTP, Steam; K-503) */
  unsupported: number;
  /** Passkeys of a CXF file whose keys Kennwort cannot keep (not ES256; K-502 Teil 5) */
  passkeysLeftOut: number;
  /** The files the export brings along (#195) */
  source?: FileSource | undefined;
  lockMinutes?: number | undefined;
  vaults: TargetVault[];
  existing: (vaultIdText: string) => Comparable[];
  settled: (vaultIdText: string) => true | Promise<boolean>;
  /** Missing while nothing may be written (offline) */
  canWrite: boolean;
  onImport: (vaultIdText: string, writes: ImportWrite[], weak: number) => void;
  onBack: () => void;
}) => {
  const id = createUniqueId();
  const target = createTarget(() => props.vaults);
  const [foldersAsTags, setFoldersAsTags] = createSignal(false);
  const [take, setTake] = createSignal<ReadonlySet<number>>(new Set());
  const [targets, setTargets] = createSignal<ReadonlyMap<number, string>>(new Map());
  const rows = createMemo(() => previewRows(props.entries, props.existing(target.id())));
  const chosen = () =>
    contentsToImport(props.entries, rows(), {
      take: take(),
      foldersAsTags: foldersAsTags(),
      targets: targets(),
    });
  const files = createMemo(() =>
    filesToImport(
      chosen().flatMap((write) => (write.kind === "new" ? [write.content] : [])),
      props.source,
    ),
  );
  const codesAdded = () => chosen().filter((w) => w.kind === "code").length;
  const skipped = () => rows().filter((r) => r.duplicate && !take().has(r.index)).length;
  const weak = () => rows().filter((r) => r.weak && (!r.duplicate || take().has(r.index))).length;
  const toggle = (index: number, on: boolean) => {
    const next = new Set(take());
    if (on) next.add(index);
    else next.delete(index);
    setTake(next);
  };
  const putCode = (index: number, target: string) =>
    setTargets(new Map(targets()).set(index, target));
  const [asking, setAsking] = createSignal<"now" | "failed">();
  const page = { left: false };
  onCleanup(() => {
    page.left = true;
  });
  /** What an import whose answer got lost has stored is marked first, or it would come in twice */
  const start = async () => {
    const vault = target.id();
    const answer = props.settled(vault);
    if (answer === true) return props.onImport(vault, chosen(), weak());
    setAsking("now");
    const settled = await answer;
    // Back or off the page meanwhile: nobody waits for this import any more
    if (page.left) return;
    setAsking(settled ? undefined : "failed");
    flush();
    // The vault may be gone from the choice by now; the duplicates are those of the one there
    if (settled && target.id() === vault && chosen().length > 0)
      props.onImport(vault, chosen(), weak());
  };
  return (
    <div class={`${panelClass} gap-4`}>
      <h2 class={panelTitleClass}>{m.import_preview_title()}</h2>
      <p>{m.import_found({ count: props.entries.length })}</p>
      <ul aria-label={m.import_types()} class="flex flex-wrap gap-1.5">
        <For each={countByType(props.entries)}>
          {([type, count]) => (
            <li class={chipClass}>{m.import_type_count({ type: typeLabel(type), count })}</li>
          )}
        </For>
      </ul>
      <Show when={props.vaults.length > 0} fallback={<Alert text={m.import_no_vault()} />}>
        <div class="grid max-w-md gap-3">
          <TargetChoice
            label={m.import_vault()}
            target={target}
            none={m.import_no_vault()}
            disabled={asking() === "now"}
          />
          <label for={`${id}-tags`} class="flex min-h-11 items-center gap-2 md:min-h-0">
            <Checkbox
              id={`${id}-tags`}
              checked={foldersAsTags()}
              onChange={(event) => setFoldersAsTags(event.currentTarget.checked)}
            />
            {m.import_folders_as_tags()}
          </label>
        </div>
      </Show>
      <Show when={props.unsupported > 0}>
        <p class="text-[13px] text-warning">{m.import_unsupported({ count: props.unsupported })}</p>
      </Show>
      <Show when={props.passkeysLeftOut > 0}>
        <p class="text-[13px] text-warning">
          {m.import_passkeys_left_out({ count: props.passkeysLeftOut })}
        </p>
      </Show>
      <Show when={files().count > 0}>
        <p class="text-[13px]">
          {m.import_files_found({ count: files().count, size: sizeText(files().size) })}{" "}
          {props.lockMinutes ? m.import_lock_hint({ count: props.lockMinutes }) : ""}
        </p>
      </Show>
      <Show when={files().absent > 0}>
        <p class="text-[13px] text-warning">
          {m.import_files_not_in_file({ count: files().absent })}
        </p>
      </Show>
      <Unplaced files={props.source?.unplaced ?? []} />
      <Show when={skipped() > 0}>
        <p class="text-[13px]">{m.import_duplicates({ count: skipped() })}</p>
      </Show>
      <Show when={codesAdded() > 0}>
        <p class="text-[13px]">{m.import_codes_added({ count: codesAdded() })}</p>
      </Show>
      <Show when={weak() > 0}>
        <p class="text-[13px] text-warning">{m.import_weak_found({ count: weak() })}</p>
      </Show>
      <Show when={!props.canWrite || asking() === "failed"}>
        <Alert text={m.import_offline()} />
      </Show>
      <div class="flex flex-wrap gap-2">
        <Button onClick={() => props.onBack()}>{m.import_back()}</Button>
        <Button
          variant="primary"
          disabled={
            !props.canWrite || asking() === "now" || target.id() === "" || chosen().length === 0
          }
          onClick={() => void start()}
        >
          {m.import_start({ count: chosen().length })}
        </Button>
      </div>
      <ul
        aria-label={m.import_list()}
        class="divide-y divide-border rounded-xl border border-border"
      >
        <For each={rows()}>
          {(row) => (
            <Row
              row={row}
              taken={take().has(row.index)}
              onTake={(on) => toggle(row.index, on)}
              target={targetOf(row, targets())}
              onTarget={(target) => putCode(row.index, target)}
            />
          )}
        </For>
      </ul>
    </div>
  );
};

export const ProgressStep = (props: {
  done: number;
  total: number;
  /** With attached files (#195) it may take long, so the person can end it */
  withFiles: boolean;
  /** The file on its way */
  file?: string | undefined;
  lockMinutes: number | undefined;
  onStop: () => void;
}) => (
  <div class={panelClass}>
    <Progress max={props.total} value={props.done} label={m.import_title()} />
    <p role="status">{m.import_progress({ done: props.done, total: props.total })}</p>
    <Show when={props.withFiles}>
      <p class="text-[13px] text-muted-foreground wrap-anywhere">
        {props.file ? m.import_files_progress({ name: props.file }) : ""}{" "}
        {props.lockMinutes ? m.import_lock_hint({ count: props.lockMinutes }) : ""}
      </p>
      <Button class="w-fit" onClick={() => props.onStop()}>
        {m.file_cancel_short()}
      </Button>
    </Show>
  </div>
);

const stoppedText = ({ error }: FilesOutcome) => {
  if (error === undefined) return undefined;
  if (error === "stopped") return m.import_stopped();
  return saveErrorText(error, {
    "rotation-due": m.import_stopped_rotation,
    "read-only": m.import_stopped_read_only,
    locked: m.import_stopped_failed,
    unreachable: m.import_stopped_failed,
    "not-saved": m.import_stopped_failed,
    gone: m.import_stopped_failed,
  });
};

/** Why a file did not get into its entry; any other reason is one the file's row would give */
const missingText = (why: MissingFile["why"]): string => {
  if (why === "not-in-export" || why === "missing") return m.import_file_not_in_export();
  if (why === "not-saved") return m.import_file_not_saved();
  if (why === "stopped") return m.import_file_stopped();
  if (why === "unreadable") return m.import_file_unreadable();
  if (why === "broken") return m.import_file_broken();
  if (why === "too-many") return m.import_file_too_many();
  if (why === "newer" || why === "damaged" || why === "tampered" || why === "no-worker")
    return resealError(why);
  return uploadError(why);
};

export const DoneStep = (props: {
  nav: Navigation;
  /** The vault the entries went into */
  vault: string;
  outcome: FilesOutcome;
  weak: number;
  unplaced: FileSource["unplaced"];
  onAgain: () => void;
}) => (
  <div class={`${panelClass} gap-4`}>
    <h2 class={panelTitleClass}>{m.import_done_title()}</h2>
    <p role="status">{m.import_done({ count: props.outcome.imported })}</p>
    <Show when={props.outcome.unsaved > 0 && props.outcome.error === undefined}>
      <p class="text-[13px] text-danger">{m.import_unsaved({ count: props.outcome.unsaved })}</p>
    </Show>
    <Alert text={stoppedText(props.outcome)} />
    <Show when={endedInEntry(props.outcome)}>
      <p class="text-[13px] text-warning">{m.import_files_part()}</p>
    </Show>
    <MissingFiles
      title={m.import_files_missing({ count: props.outcome.missing.length })}
      files={props.outcome.missing.map(({ entry, name, why }) => ({
        entry,
        name,
        reason: missingText(why),
      }))}
    />
    <Unplaced files={props.unplaced} />
    <p
      role="note"
      class="rounded-lg border border-warning bg-warning-surface px-3 py-2 text-[13px] text-warning"
    >
      {m.import_delete_file()}
    </p>
    <Show when={props.weak > 0 && props.outcome.imported > 0}>
      <Link nav={props.nav} href="/to-change" class="w-fit underline">
        {m.import_to_change()}
      </Link>
    </Show>
    <div class="flex flex-wrap gap-2">
      <Show when={props.outcome.imported > 0}>
        <Link
          nav={props.nav}
          href={`/vaults/${props.vault}`}
          class={buttonClass({ variant: "primary" })}
        >
          {m.import_see_entries()}
        </Link>
      </Show>
      <Button onClick={() => props.onAgain()}>{m.import_again()}</Button>
    </div>
  </div>
);
