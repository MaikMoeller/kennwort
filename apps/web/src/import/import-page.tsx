/**
 * „Importieren“ (K-501): choose the vendor, read where its export is, pick the file (or scan
 * Google Authenticator's QR codes, K-503, or open a KeePass database or a password-protected
 * Bitwarden export with its password, K-502),
 * map a table's columns (or open Kennwort's own encrypted export, K-504), check the preview, import into a vault, then delete the file. The file is read and
 * parsed on the device only (docs/plan.md, Import and export). The plaintext lives in this page's
 * state while the mapping or the preview needs it and no longer: the import's end keeps only
 * counts, and leaving the page drops the rest. The file's bytes are zeroed once parsed; strings
 * JavaScript cannot wipe, so they wait for the garbage collector like every decrypted entry.
 * Kennwort's own export may bring the attached files along (import-files.ts, #195).
 */
import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { type Columns, csvColumns, type ImportedEntry, type ImportResult } from "@kennwort/core";
import { introClass, m, pageClass } from "@kennwort/ui";
import { createSignal, Match, onCleanup, Switch } from "solid-js";
import type { TargetVault } from "../entries/target-vault.tsx";
import { guardLeaving } from "../files/guard-leaving.ts";
import { type LockTold, watchLock } from "../files/lock-told.ts";
import type { Navigation } from "../navigation.ts";
import {
  endedInEntry,
  type FileSource,
  type FilesOutcome,
  type ImportFilesDeps,
  importWithFiles,
} from "./import-files.ts";
import { DoneStep, PreviewStep, ProgressStep } from "./import-preview.tsx";
import { QrStep } from "./import-qr.tsx";
import { Alert, FileStep, MapStep, VendorStep } from "./import-steps.tsx";
import { type UnlockRequest, UnlockStep } from "./import-unlock.tsx";
import { openWithFiles } from "./open-export.ts";
import type { Comparable } from "./preview.ts";
import { errorText, guessColumns, parseChoice } from "./read-file.ts";
import type { SaveBatch } from "./run.ts";
import { isLocked, isQr, opensWhenEncrypted, type VendorChoice, vendorChoices } from "./vendors.ts";

export type ImportDeps = {
  /** The vaults this account may write in now: no reader's, none with a rotation due (P-11) */
  vaults: () => TargetVault[];
  /** What the vault's entries are compared by for duplicates and codes (K-503 Teil 2) */
  existing: (vaultIdText: string) => Comparable[];
  /** Writes a batch through the entry store; missing while offline */
  save: () => ((vaultIdText: string, batch: ImportWrite[]) => ReturnType<SaveBatch>) | undefined;
  /** How the files of an export get into the vault */
  files: ImportFilesDeps;
};

type Step =
  | { step: "vendor" }
  | {
      step: "file";
      choice: VendorChoice;
      busy?: boolean;
      error?: string;
      /** A file the file step found password-protected: the unlock step asks for its password */
      locked?: File | undefined;
    }
  | {
      step: "map";
      choice: VendorChoice;
      bytes: Uint8Array;
      columns: string[];
      mapping: Columns;
      error?: string | undefined;
    }
  | {
      step: "preview";
      entries: ImportedEntry[];
      unsupported: number;
      passkeysLeftOut: number;
      /** The files of Kennwort's own export */
      source?: FileSource;
    }
  | {
      step: "importing";
      done: number;
      total: number;
      /** Whether files come along, and which is on its way */
      withFiles: boolean;
      file?: string | undefined;
      stop: () => void;
    }
  | { step: "done"; outcome: FilesOutcome; weak: number };

/** The step if it is this one, for a Match */
const at = <K extends Step["step"]>(step: Step, kind: K) =>
  step.step === kind ? (step as Extract<Step, { step: K }>) : undefined;

const readBytes = (file: File) =>
  file.arrayBuffer().then(
    (buffer) => new Uint8Array(buffer),
    () => undefined,
  );

/** The step after Kennwort's export with files: they stay on the disk until their entry's turn */
const stepAfter = (
  choice: VendorChoice,
  archive: NonNullable<Awaited<ReturnType<typeof openWithFiles>>>,
): Step => {
  if (archive.ok) {
    const { entries, ...source } = archive.value;
    return { step: "preview", entries, unsupported: 0, passkeysLeftOut: 0, source };
  }
  const error =
    archive.error === "unreadable"
      ? m.import_error_unreadable()
      : errorText(archive.error, choice.id);
  return { step: "file", choice, error };
};

/** The import itself, from the first entry written to what it left */
const createImportRun = (
  deps: () => Pick<ImportDeps, "save" | "files">,
  step: () => Step,
  setStep: (step: Step) => void,
) => {
  const running = { last: undefined as AbortController | undefined };
  const lock = watchLock(
    () => deps().files.lock,
    "import",
    () => {
      const now = step();
      return now.step === "importing" ? { finished: now.done, total: now.total } : undefined;
    },
  );
  // Left or locked: the file on its way ends
  onCleanup(() => running.last?.abort());
  guardLeaving(() => step().step === "importing");

  return async (
    vaultIdText: string,
    contents: ImportWrite[],
    weak: number,
    source: FileSource | undefined,
  ) => {
    const { save, files } = deps();
    const write = save();
    if (!write) return;
    const total = contents.length;
    const controller = new AbortController();
    running.last = controller;
    const stop = () => controller.abort();
    const withFiles = source !== undefined;
    files.lock?.clear();
    // From here on only the contents being written hold plaintext, and only until they are
    setStep({ step: "importing", done: 0, total, withFiles, stop });
    const outcome = await importWithFiles(
      (batch) => write(vaultIdText, batch),
      contents,
      { deps: files, vaultIdText, source },
      {
        signal: controller.signal,
        onProgress: (done, file) =>
          setStep({ step: "importing", done, total, withFiles, file, stop }),
      },
    );
    // An entry that is there without all its files is not finished
    const part = endedInEntry(outcome) ? 1 : 0;
    lock.later(outcome.imported - part, total);
    setStep({ step: "done", outcome, weak });
  };
};

/** The steps and what moves between them; the deps are read when the import starts */
const createImportFlow = (deps: () => Pick<ImportDeps, "save" | "files">) => {
  const [step, setStep] = createSignal<Step>({ step: "vendor" });

  /** The parsed entries to the preview, or the error back to the file step (or unlock step) */
  const parsed = (choice: VendorChoice, result: ImportResult, locked?: File) =>
    setStep(
      result.ok
        ? {
            step: "preview",
            entries: result.value,
            unsupported: result.skipped ?? 0,
            passkeysLeftOut: result.skippedPasskeys ?? 0,
          }
        : { step: "file", choice, error: errorText(result.error, choice.id), locked },
    );

  const onFile = async (choice: VendorChoice, file: File) => {
    setStep({ step: "file", choice, busy: true });
    const bytes = await readBytes(file);
    if (!bytes) return setStep({ step: "file", choice, error: m.import_error_unreadable() });
    if (choice.format) {
      const result = await parseChoice(choice, bytes);
      bytes.fill(0);
      // A Bitwarden export that turns out password-protected: the same file, with its password
      if (!result.ok && result.error === "encrypted" && opensWhenEncrypted(choice))
        return setStep({ step: "file", choice, locked: file });
      return parsed(choice, result);
    }
    const columns = csvColumns(bytes);
    if (!columns.ok) {
      bytes.fill(0);
      return setStep({ step: "file", choice, error: errorText(columns.error) });
    }
    setStep({
      step: "map",
      choice,
      bytes,
      columns: columns.value,
      mapping: guessColumns(columns.value),
    });
  };

  /** Google Authenticator's export links, scanned or pasted: text, so nothing to zero */
  const onLinks = async (choice: VendorChoice, text: string) => {
    setStep({ step: "file", choice, busy: true });
    const result = await parseChoice(choice, new TextEncoder().encode(text));
    if (!result.ok && result.error === "wrong-format")
      return setStep({ step: "file", choice, error: m.import_qr_wrong() });
    parsed(choice, result);
  };

  /**
   * An encrypted file with its password (and a KeePass key file): the bytes of both are zeroed
   * once the reader is done; the password string only lives in this call. A file the file step
   * already chose (`locked`) stays chosen if the password does not fit.
   */
  const onUnlock = async (choice: VendorChoice, request: UnlockRequest, locked?: File) => {
    const unlock = choice.format?.unlock;
    if (!unlock) return;
    setStep({ step: "file", choice, busy: true, locked });
    const archive =
      choice.id === "kennwort-json" && (await openWithFiles(request.file, request.password));
    if (archive) return setStep(stepAfter(choice, archive));
    const bytes = await readBytes(request.file);
    const keyFile = request.keyFile && (await readBytes(request.keyFile));
    if (!bytes || (keyFile === undefined && request.keyFile)) {
      bytes?.fill(0);
      keyFile?.fill(0);
      return setStep({ step: "file", choice, error: m.import_error_unreadable(), locked });
    }
    const result = await unlock(bytes, { password: request.password, keyFile });
    bytes.fill(0);
    keyFile?.fill(0);
    parsed(choice, result, locked);
  };

  const onMapped = async (map: Extract<Step, { step: "map" }>) => {
    if (Object.keys(map.mapping).length === 0)
      return setStep({ ...map, error: m.import_map_empty() });
    const result = await parseChoice(map.choice, map.bytes, map.mapping);
    if (!result.ok) return setStep({ ...map, error: errorText(result.error) });
    map.bytes.fill(0);
    parsed(map.choice, result);
  };

  /** The bytes of a table still being mapped, overwritten before they are let go */
  const dropBytes = () => {
    const now = step();
    if (now.step === "map") now.bytes.fill(0);
  };

  const backToVendor = () => {
    dropBytes();
    setStep({ step: "vendor" });
  };
  // Leaving the page in the middle of the mapping lets the bytes go too
  onCleanup(dropBytes);

  const onImport = createImportRun(deps, step, setStep);
  return { step, setStep, onFile, onLinks, onUnlock, onMapped, backToVendor, onImport };
};

/** After unlocking: what became of an import the lock ended */
const cutText = (lock: LockTold | undefined) => {
  const cut = lock?.cut("import");
  return cut && m.import_cut_by_lock({ finished: cut.finished, total: cut.total });
};

export const ImportPage = (props: { nav: Navigation; deps: ImportDeps }) => {
  const { step, setStep, onFile, onLinks, onUnlock, onMapped, backToVendor, onImport } =
    createImportFlow(() => props.deps);
  return (
    <section aria-labelledby="page-title" class={pageClass()}>
      <h1 id="page-title" class="mb-1 text-[28px] font-semibold md:text-lg">
        {m.import_title()}
      </h1>
      <p class={introClass}>{m.import_intro()}</p>
      <Switch>
        <Match when={at(step(), "vendor")}>
          <div class="grid gap-4">
            <Alert text={cutText(props.deps.files.lock)} />
            <VendorStep
              choices={vendorChoices()}
              onChoose={(choice) => setStep({ step: "file", choice })}
            />
          </div>
        </Match>
        <Match when={at(step(), "file")}>
          {(file) => (
            <Switch
              fallback={
                <FileStep
                  choice={file().choice}
                  busy={file().busy ?? false}
                  error={file().error}
                  onFile={(picked) => void onFile(file().choice, picked)}
                  onBack={backToVendor}
                />
              }
            >
              <Match when={isQr(file().choice)}>
                <QrStep
                  choice={file().choice}
                  busy={file().busy ?? false}
                  error={file().error}
                  onLinks={(text) => void onLinks(file().choice, text)}
                  onBack={backToVendor}
                />
              </Match>
              <Match when={isLocked(file().choice) || file().locked}>
                <UnlockStep
                  choice={file().choice}
                  file={file().locked}
                  busy={file().busy ?? false}
                  error={file().error}
                  onUnlock={(request) => void onUnlock(file().choice, request, file().locked)}
                  onBack={backToVendor}
                />
              </Match>
            </Switch>
          )}
        </Match>
        <Match when={at(step(), "map")}>
          {(map) => (
            <MapStep
              columns={map().columns}
              mapping={map().mapping}
              error={map().error}
              onMapping={(mapping) => setStep({ ...map(), mapping, error: undefined })}
              onNext={() => onMapped(map())}
              onBack={backToVendor}
            />
          )}
        </Match>
        <Match when={at(step(), "preview")}>
          {(preview) => (
            <PreviewStep
              entries={preview().entries}
              unsupported={preview().unsupported}
              passkeysLeftOut={preview().passkeysLeftOut}
              vaults={props.deps.vaults()}
              existing={props.deps.existing}
              canWrite={props.deps.save() !== undefined}
              source={preview().source}
              lockMinutes={props.deps.files.lock?.minutes()}
              onImport={(vault, contents, weak) =>
                void onImport(vault, contents, weak, preview().source)
              }
              onBack={backToVendor}
            />
          )}
        </Match>
        <Match when={at(step(), "importing")}>
          {(running) => (
            <ProgressStep
              done={running().done}
              total={running().total}
              withFiles={running().withFiles}
              lockMinutes={props.deps.files.lock?.minutes()}
              file={running().file}
              onStop={running().stop}
            />
          )}
        </Match>
        <Match when={at(step(), "done")}>
          {(done) => (
            <DoneStep
              nav={props.nav}
              outcome={done().outcome}
              weak={done().weak}
              onAgain={() => setStep({ step: "vendor" })}
            />
          )}
        </Match>
      </Switch>
    </section>
  );
};
