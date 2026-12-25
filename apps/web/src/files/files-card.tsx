/**
 * The files of an entry (#195; DESIGN.md, Dateien): one row each with what it is and how large,
 * looking at it, saving and deleting it, and below them what is being attached. „Datei hinzufügen“
 * opens the device's own choice of files, on a phone with the camera; on a computer files can be
 * dropped on the card. Without the server a file can neither be opened nor attached, and it says so.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { ShownFile } from "@kennwort/client/entries/entry-files.ts";
import { Button, cn, Icon, m, type Toasts, TooltipIconButton } from "@kennwort/ui";
import {
  Download,
  Eye,
  FileIcon,
  FileText,
  ImageIcon,
  Paperclip,
  RefreshCw,
  Trash2,
  X,
} from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";
import { sectionTitleClass } from "../frame/pane-layout.ts";
import { saveFile } from "../kit/save.ts";
import { tauriInvoke } from "../mobile/native-send.ts";
import type { Download as Opening } from "./downloads.ts";
import { createFileStore, type FileStore } from "./file-store.ts";
import { downloadText, sizeText, uploadText } from "./file-texts.ts";
import { type FilesHost, mayAttach } from "./files-wiring.tsx";
import { inWorker } from "./in-worker.ts";
import { mayPreview } from "./preview.ts";
import { PreviewDialog } from "./preview-dialog.tsx";
import { RemoveDialog } from "./remove-dialog.tsx";
import type { Upload } from "./uploads.ts";

const buttonSize = "size-11 md:size-8";

const iconOf = (name: string) =>
  /\.(png|jpe?g|webp|gif|heic|svg)$/i.test(name)
    ? ImageIcon
    : /\.(pdf|txt|md|docx?|odt)$/i.test(name)
      ? FileText
      : FileIcon;

/** A row: the whole name, wrapped, never cut, so that every ending is there to see */
const Row = (props: {
  name: string;
  text: string;
  failed?: boolean;
  /** How far a transfer is, in percent */
  percent?: number | undefined;
  children: JSX.Element;
}) => (
  <li class="flex min-h-14 items-center gap-2 px-4 py-2 md:gap-1">
    <Icon icon={iconOf(props.name)} class="mr-1 shrink-0 text-muted-foreground md:mr-2" />
    <div class="grid min-w-0 flex-1 gap-0.5">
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
    <div class="flex shrink-0 items-center gap-2 md:gap-1">{props.children}</div>
  </li>
);

const UploadRow = (props: { upload: Upload; store: FileStore }) => {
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

const describe = (file: ShownFile) =>
  file.unreadable === "newer"
    ? m.file_unreadable_newer()
    : file.unreadable === "damaged"
      ? m.file_unreadable_damaged()
      : sizeText(file.size ?? 0);

const FileRow = (props: {
  file: ShownFile;
  entry: ShownEntry;
  store: FileStore;
  offline: boolean;
  onRemove: (() => void) | undefined;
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

const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;

/**
 * Files dropped on the card. Beside it a dropped file does nothing: left to itself the browser would
 * open it in place of the app, which would lock it
 */
const createDrop = (takes: () => boolean, onFiles: (files: File[]) => void) => {
  const [over, setOver] = createSignal(false);
  onSettled(() => {
    const hold = (event: DragEvent) => {
      if (holdsFiles(event)) event.preventDefault();
    };
    addEventListener("dragover", hold);
    addEventListener("drop", hold);
    return () => {
      removeEventListener("dragover", hold);
      removeEventListener("drop", hold);
    };
  });
  return {
    over: () => over() && takes(),
    onDragOver: (event: DragEvent) => {
      if (holdsFiles(event)) setOver(true);
    },
    onDragLeave: (event: DragEvent & { currentTarget: HTMLElement }) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      setOver(false);
      if (!holdsFiles(event)) return;
      event.preventDefault();
      if (takes()) onFiles([...(event.dataTransfer?.files ?? [])]);
    },
  };
};

/** „Datei hinzufügen“ over the browser's own choice of files, which it opens */
const AddFile = (props: { disabled: boolean; onFiles: (files: File[]) => void }) => {
  const input: { element?: HTMLInputElement } = {};
  return (
    <>
      <input
        ref={(element) => {
          input.element = element;
        }}
        type="file"
        multiple
        hidden
        aria-label={m.file_add()}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // The same file can be chosen again
          event.currentTarget.value = "";
          props.onFiles(files);
        }}
      />
      <Button
        variant="ghost"
        class="h-11 w-fit md:h-8"
        disabled={props.disabled}
        onClick={() => input.element?.click()}
      >
        <Icon icon={Paperclip} /> {m.file_add()}
      </Button>
    </>
  );
};

/** The account's one store of files, made when the first card needs it */
const storeOf = (host: FilesHost, toasts: Toasts): FileStore => {
  host.store ??= createFileStore(
    {
      ...host.deps,
      work: inWorker(),
      // The mobile app's webview ignores downloads
      save: tauriInvoke()
        ? undefined
        : (bytes, name) => saveFile(bytes, name, "application/octet-stream"),
      decode: (image) => createImageBitmap(image),
    },
    toasts,
  );
  return host.store;
};

/** What stands below the rows: why nothing works offline, or how to add a file and its limit */
const CardFoot = (props: {
  offline: boolean;
  attaches: boolean;
  over: boolean;
  noSave: boolean;
  onFiles: (files: File[]) => void;
}) => (
  <div class="grid gap-1 px-4 py-2 text-xs text-muted-foreground empty:hidden">
    <Show when={props.attaches}>
      <div class="-ml-3">
        <AddFile disabled={props.offline} onFiles={props.onFiles} />
      </div>
    </Show>
    <Show when={!props.offline} fallback={<p role="note">{m.file_offline()}</p>}>
      <Show when={props.attaches}>
        <p>{props.over ? m.file_drop() : m.file_limit()}</p>
      </Show>
      <Show when={props.noSave}>
        <p>{m.file_app_no_save()}</p>
      </Show>
    </Show>
  </div>
);

export const FilesCard = (props: {
  entry: ShownEntry;
  host: FilesHost;
  offline: boolean;
  toasts: Toasts;
}) => {
  // One store for as long as the app is open: read once, the card is made anew for every entry
  const store = untrack(() => storeOf(props.host, props.toasts));
  const [removing, setRemoving] = createSignal<ShownFile>();
  const files = () => props.entry.files ?? [];
  const uploads = () => store.uploads().filter((one) => one.entry === props.entry.id);
  const attaches = () => mayAttach(props.entry);
  const add = (chosen: File[]) => store.addFiles(props.entry, chosen);
  const drop = createDrop(() => attaches() && !props.offline, add);
  const preview = () => {
    const shown = store.shown();
    return shown?.entry === props.entry.id ? shown : undefined;
  };
  return (
    <section
      class="grid gap-1"
      aria-label={m.file_title()}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
    >
      <h2 class={sectionTitleClass}>{m.file_title()}</h2>
      <div
        class={cn(
          "divide-y divide-border rounded-xl border",
          drop.over() ? "border-dashed border-foreground bg-muted" : "border-border",
        )}
      >
        <Show when={files().length + uploads().length > 0}>
          <ul class="divide-y divide-border" aria-label={m.file_title()}>
            <For each={files()} keyed={(file) => file.fieldId}>
              {(file) => (
                <FileRow
                  file={file()}
                  entry={props.entry}
                  store={store}
                  offline={props.offline}
                  onRemove={attaches() ? () => setRemoving(file()) : undefined}
                />
              )}
            </For>
            <For each={uploads()} keyed={(upload) => upload.key}>
              {(upload) => <UploadRow upload={upload()} store={store} />}
            </For>
          </ul>
        </Show>
        <CardFoot
          offline={props.offline}
          attaches={attaches()}
          over={drop.over()}
          noSave={!store.canSave && files().length > 0}
          onFiles={add}
        />
      </div>
      <Show when={removing()} keyed>
        {(file) => (
          <RemoveDialog
            name={file.name}
            remove={() => store.removeFile(props.entry.vault, props.entry.id, file.fieldId)}
            onClose={(removed) => {
              setRemoving(undefined);
              if (removed) props.toasts.show(m.file_removed({ name: file.name }));
            }}
          />
        )}
      </Show>
      <Show when={preview()} keyed>
        {(shown) => <PreviewDialog shown={shown} onClose={() => store.closeShown()} />}
      </Show>
    </section>
  );
};
