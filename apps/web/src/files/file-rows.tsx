/** The rows of the files card (files-card.tsx): a file with what one can do with it, and an upload */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { RemovedFile, ShownFile } from "@kennwort/client/entries/entry-files.ts";
import { cn, Icon, m, TooltipIconButton } from "@kennwort/ui";
import {
  Check,
  Download,
  Eye,
  FileIcon,
  FileText,
  ImageIcon,
  RefreshCw,
  Trash2,
  X,
} from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import type { Download as Opening } from "./downloads.ts";
import type { FileStore } from "./file-store.ts";
import { downloadText, removedText, sizeText, uploadText } from "./file-texts.ts";
import { mayPreview } from "./preview.ts";
import type { Upload } from "./uploads.ts";

const buttonSize = "size-11 md:size-8";

const iconOf = (name: string) =>
  /\.(png|jpe?g|webp|gif|heic|svg)$/i.test(name)
    ? ImageIcon
    : /\.(pdf|txt|md|docx?|odt)$/i.test(name)
      ? FileText
      : FileIcon;

/**
 * A row: the whole name, wrapped, never cut, so that every ending is there to see. On a phone more
 * than two buttons go below it, or the name would be left a few letters wide.
 */
const Row = (props: {
  name: string;
  text: string;
  failed?: boolean;
  /** How far a transfer is, in percent */
  percent?: number | undefined;
  children: JSX.Element;
}) => (
  <li class="flex min-h-14 flex-wrap items-center gap-2 px-4 py-2 md:gap-1">
    <Icon icon={iconOf(props.name)} class="mr-1 shrink-0 text-muted-foreground md:mr-2" />
    <div class="grid min-w-0 grow shrink basis-36 gap-0.5">
      <span translate="no" class="wrap-anywhere">
        {props.name}
      </span>
      <span
        class={cn("text-xs", props.failed ? "text-danger" : "text-muted-foreground")}
        role={props.failed ? "alert" : undefined}
      >
        {props.text}
      </span>
      <Show when={props.percent !== undefined}>
        <progress
          class="h-1 w-full accent-primary"
          max={100}
          value={props.percent}
          aria-label={props.name}
        />
      </Show>
    </div>
    <div class="ml-auto flex shrink-0 items-center gap-2 md:gap-1">{props.children}</div>
  </li>
);

export const UploadRow = (props: { upload: Upload; store: FileStore }) => {
  const failed = () => props.upload.step === "failed";
  const name = () => props.upload.name;
  return (
    <Row
      name={name()}
      text={`${sizeText(props.upload.size)} · ${uploadText(props.upload)}`}
      failed={failed()}
      percent={props.upload.step === "uploading" ? props.upload.percent : undefined}
    >
      {/* Offline too: one lost request makes the app offline, and trying again asks the server */}
      <Show when={failed() && props.upload.error !== "too-large"}>
        <TooltipIconButton
          class={buttonSize}
          label={m.file_retry({ name: name() })}
          tip={m.file_retry_short()}
          onClick={() => props.store.retry(props.upload.key)}
        >
          <Icon icon={RefreshCw} />
        </TooltipIconButton>
      </Show>
      {/* Once the entry is being saved there is no way back but deleting the file */}
      <TooltipIconButton
        class={buttonSize}
        label={failed() ? m.file_dismiss({ name: name() }) : m.file_cancel({ name: name() })}
        tip={failed() ? m.file_dismiss_short() : m.file_cancel_short()}
        disabled={props.upload.step === "saving"}
        onClick={() => props.store.cancel(props.upload.key)}
      >
        <Icon icon={X} />
      </TooltipIconButton>
    </Row>
  );
};

const describe = (file: ShownFile | RemovedFile) => {
  const what =
    file.unreadable === "newer"
      ? m.file_unreadable_newer()
      : file.unreadable === "damaged"
        ? m.file_unreadable_damaged()
        : sizeText(file.size ?? 0);
  if ("removedAt" in file) return `${what} · ${removedText(file)}`;
  return file.toChange ? `${what} · ${m.file_to_change()}` : what;
};

export const FileRow = (props: {
  file: ShownFile | RemovedFile;
  entry: ShownEntry;
  store: FileStore;
  offline: boolean;
  onRemove?: (() => void) | undefined;
  /** Leaves a file someone who left could read as it is */
  onTickOff?: (() => void) | undefined;
}) => {
  const opening = (): Opening | undefined =>
    props.store.downloads().find((one) => one.key === props.file.fieldId);
  const failed = () => opening()?.step === "failed";
  const running = () => opening() !== undefined && !failed();
  const text = () => {
    const now = opening();
    return now
      ? `${describe(props.file)} · ${downloadText(now, props.store.canSave)}`
      : describe(props.file);
  };
  const name = () => props.file.name;
  const usable = () => !props.file.unreadable;
  return (
    <Row
      name={name()}
      text={text()}
      failed={failed()}
      percent={opening()?.step === "loading" ? opening()?.percent : undefined}
    >
      <Show
        when={!running()}
        fallback={
          <TooltipIconButton
            class={buttonSize}
            label={m.file_cancel({ name: name() })}
            tip={m.file_cancel_short()}
            onClick={() => props.store.cancelDownload(props.file.fieldId)}
          >
            <Icon icon={X} />
          </TooltipIconButton>
        }
      >
        <Show when={usable() && mayPreview(name())}>
          <TooltipIconButton
            class={buttonSize}
            label={m.file_view({ name: name() })}
            tip={m.file_view_short()}
            disabled={props.offline}
            onClick={() => void props.store.view(props.entry, props.file)}
          >
            <Icon icon={Eye} />
          </TooltipIconButton>
        </Show>
        <Show when={usable() && props.store.canSave}>
          <TooltipIconButton
            class={buttonSize}
            label={m.file_download({ name: name() })}
            tip={m.file_download_short()}
            disabled={props.offline}
            onClick={() => void props.store.save(props.entry, props.file)}
          >
            <Icon icon={Download} />
          </TooltipIconButton>
        </Show>
        <Show when={!("removedAt" in props.file) && props.file.toChange && props.onTickOff}>
          {(tickOff) => (
            <TooltipIconButton
              class={buttonSize}
              label={m.file_tick_off({ name: name() })}
              tip={m.file_tick_off_short()}
              disabled={props.offline}
              onClick={() => tickOff()()}
            >
              <Icon icon={Check} />
            </TooltipIconButton>
          )}
        </Show>
        <Show when={props.onRemove}>
          {(remove) => (
            <TooltipIconButton
              class={buttonSize}
              label={m.file_remove({ name: name() })}
              tip={m.file_remove_short()}
              disabled={props.offline}
              onClick={() => remove()()}
            >
              <Icon icon={Trash2} />
            </TooltipIconButton>
          )}
        </Show>
      </Show>
    </Row>
  );
};
