/**
 * The files of an entry (#195; DESIGN.md, Dateien): one row each with what it is and how large,
 * looking at it, saving and deleting it, and below them what is being attached. „Datei hinzufügen“
 * opens the device's own choice of files, on a phone with the camera; on a computer files can be
 * dropped on the card. Without the server a file can neither be opened nor attached, and it says so.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { ShownFile } from "@kennwort/client/entries/entry-files.ts";
import { Button, cn, Icon, m, type Toasts } from "@kennwort/ui";
import { Paperclip } from "@kennwort/ui/icons";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";
import { sectionTitleClass } from "../frame/pane-layout.ts";
import { saveFile } from "../kit/save.ts";
import { tauriInvoke } from "../mobile/native-send.ts";
import { FileRow, UploadRow } from "./file-rows.tsx";
import { createFileStore, type FileStore } from "./file-store.ts";
import { uploadError } from "./file-texts.ts";
import { earlierFiles, type FilesHost, mayAttach } from "./files-wiring.tsx";
import { inWorker } from "./in-worker.ts";
import { PreviewDialog } from "./preview-dialog.tsx";
import { RemoveDialog } from "./remove-dialog.tsx";

/** The files taken out of the entry, for as long as the server has them: to look at and to save */
const EarlierFiles = (props: { entry: ShownEntry; store: FileStore; offline: boolean }) => (
  <Show when={earlierFiles(props.entry).length > 0}>
    <h3 class={cn(sectionTitleClass, "pt-3")}>{m.file_earlier()}</h3>
    <ul
      class="divide-y divide-border rounded-xl border border-border"
      aria-label={m.file_earlier()}
    >
      <For each={earlierFiles(props.entry)} keyed={(file) => file.fieldId}>
        {(file) => (
          <FileRow file={file()} entry={props.entry} store={props.store} offline={props.offline} />
        )}
      </For>
    </ul>
  </Show>
);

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
  const tickOff = async (file: ShownFile) => {
    const saved = await store.tickOffFile(props.entry.vault, props.entry.id, file.fieldId);
    if (saved.ok) props.toasts.show(m.file_ticked_off({ name: file.name }), "success");
    else props.toasts.show(uploadError(saved.error), "danger");
  };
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
                  onTickOff={attaches() ? () => void tickOff(file()) : undefined}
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
      <EarlierFiles entry={props.entry} store={store} offline={props.offline} />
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
