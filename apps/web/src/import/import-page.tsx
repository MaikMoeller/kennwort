/**
 * „Importieren“ (K-501): choose the vendor, read where its export is, pick the file (or scan
 * Google Authenticator's QR codes, K-503, or open a KeePass database or a password-protected
 * Bitwarden export with its password, K-502),
 * map a table's columns (or open Kennwort's own encrypted export, K-504), check the preview, import into a vault, then delete the file. The file is read and
 * parsed on the device only (docs/plan.md, Import and export). The plaintext lives in this page's
 * state while the mapping or the preview needs it and no longer: the import's end keeps only
 * counts, and leaving the page drops the rest. The file's bytes are zeroed once parsed; strings
 * JavaScript cannot wipe, so they wait for the garbage collector like every decrypted entry.
 * Kennwort's own export and those of some other managers bring the attached files along
 * (import-files.ts, #195): from the disk one by one, or out of KeePass's database, which waits in
 * memory until the import is through and is overwritten then.
 */
import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { type Columns, csvColumns, type ImportedEntry, type ImportResult } from "@kennwort/core";
import { introClass, m, pageClass } from "@kennwort/ui";
import { createSignal, Match, onCleanup, Switch } from "solid-js";
import type { TargetVault } from "../entries/target-vault.tsx";
import { guardLeaving } from "../files/guard-leaving.ts";
import { type LockTold, watchLock } from "../files/lock-told.ts";
import type { Navigation } from "../navigation.ts";
import { type FileSource, fromArchive, fromPlain } from "./file-source.ts";
import {
  endedInEntry,
  type FilesOutcome,
  filesToImport,
  type ImportFilesDeps,
  importWithFiles,
} from "./import-files.ts";
import { DoneStep, PreviewStep, ProgressStep } from "./import-preview.tsx";
import { QrStep } from "./import-qr.tsx";
import { Alert, FileStep, MapStep, VendorStep } from "./import-steps.tsx";
import { type UnlockRequest, UnlockStep } from "./import-unlock.tsx";
import { openWithFiles } from "./open-export.ts";
import type { Comparable } from "./preview.ts";
import {
  errorText,
  guessColumns,
  parseChoice,
  readBytes,
  readExport,
  unlockExport,
} from "./read-file.ts";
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
      /** The files the export brings, or names without having them */
      source?: FileSource | undefined;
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
  | { step: "done"; outcome: FilesOutcome; weak: number; unplaced: FileSource["unplaced"] };

/** The step if it is this one, for a Match */
const at = <K extends Step["step"]>(step: Step, kind: K) =>
  step.step === kind ? (step as Extract<Step, { step: K }>) : undefined;

/** The step after Kennwort's export with files: they stay on the disk until their entry's turn */
const stepAfter = (
  choice: VendorChoice,
  archive: NonNullable<Awaited<ReturnType<typeof openWithFiles>>>,
): Step => {
  if (archive.ok) {
    const { entries, ...files } = archive.value;
    const source = fromArchive(files);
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
    const withFiles = contents.some(
      (write) => write.kind === "new" && filesToImport([write.content], source).count > 0,
    );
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
    source?.wipe();
    // An entry that is there without all its files is not finished
    const part = endedInEntry(outcome) ? 1 : 0;
    lock.later(outcome.imported - part, total);
    setStep({ step: "done", outcome, weak, unplaced: source?.unplaced ?? [] });
  };
};

/** The steps and what moves between them; the deps are read when the import starts */
const createImportFlow = (deps: () => Pick<ImportDeps, "save" | "files">) => {
  const [step, setStep] = createSignal<Step>({ step: "vendor" });
  const left = { page: false };

  /** The parsed entries to the preview, or the error back to the file step (or unlock step) */
  const parsed = (choice: VendorChoice, result: ImportResult, locked?: File) => {
    // A database that opens after the page was left: nobody will import it
    if (left.page && result.ok) return result.files?.wipe();
    setStep(
      result.ok
        ? {
            step: "preview",
            entries: result.value,
            unsupported: result.skipped ?? 0,
            passkeysLeftOut: result.skippedPasskeys ?? 0,
            source: result.files && fromPlain(result.files),
          }
        : { step: "file", choice, error: errorText(result.error, choice.id), locked },
    );
  };

  const readFile = async (choice: VendorChoice, file: File, unreadable: () => void) => {
    setStep({ step: "file", choice, busy: true });
    if (choice.format) {
      const result = await readExport(choice, file);
      if (!result) return unreadable();
      // A Bitwarden export that turns out password-protected: the same file, with its password
      if (!result.ok && result.error === "encrypted" && opensWhenEncrypted(choice))
        return setStep({ step: "file", choice, locked: file });
      return parsed(choice, result);
    }
    const bytes = await readBytes(file);
    if (!bytes) return unreadable();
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

  /** Whatever goes wrong on the way, the page says so and does not wait for it forever (#195) */
  const onFile = (choice: VendorChoice, file: File) => {
    const unreadable = () => {
      setStep({ step: "file", choice, error: m.import_error_unreadable() });
    };
    return readFile(choice, file, unreadable).catch(unreadable);
  };

  /** Google Authenticator's export links, scanned or pasted: text, so nothing to zero */
  const onLinks = async (choice: VendorChoice, text: string) => {
    setStep({ step: "file", choice, busy: true });
    const result = await parseChoice(choice, new TextEncoder().encode(text));
    if (!result.ok && result.error === "wrong-format")
      return setStep({ step: "file", choice, error: m.import_qr_wrong() });
    parsed(choice, result);
  };

  /** A file the file step already chose (`locked`) stays chosen if the password does not fit */
  const onUnlock = async (choice: VendorChoice, request: UnlockRequest, locked?: File) => {
    setStep({ step: "file", choice, busy: true, locked });
    const archive =
      choice.id === "kennwort-json" && (await openWithFiles(request.file, request.password));
    if (archive) return setStep(stepAfter(choice, archive));
    const result = await unlockExport(choice, request);
    if (!result)
      return setStep({ step: "file", choice, error: m.import_error_unreadable(), locked });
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

  /** A table still being mapped, and files waiting in memory: overwritten before they are let go */
  const dropBytes = () => {
    const now = step();
    if (now.step === "map") now.bytes.fill(0);
    if (now.step === "preview") now.source?.wipe();
  };

  const backToVendor = () => {
    dropBytes();
    setStep({ step: "vendor" });
  };
  // Leaving the page in the middle of it lets the bytes go too
  onCleanup(() => {
    left.page = true;
    dropBytes();
  });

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
              unplaced={done().unplaced}
              onAgain={() => setStep({ step: "vendor" })}
            />
          )}
        </Match>
      </Switch>
    </section>
  );
};
