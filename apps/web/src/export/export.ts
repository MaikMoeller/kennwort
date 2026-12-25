/**
 * „Exportieren“ (K-504, P-19): owners and admins take a vault or every vault this device opens
 * out of Kennwort, as its own encrypted JSON (F-13), as KeePass's KDBX 4 or as Bitwarden's CSV.
 * Before a single entry is written into a file, the export is signed into the audit log and the
 * server has taken it (it takes it from owners and admins only); then the file is made here, on
 * the device, and goes straight to a download. Nothing but the audit event reaches the server.
 * Kennwort's own export and KDBX can take the attached files along (export-files.ts, F-18,
 * export-kdbx.ts, #195).
 */
import {
  dayOf,
  type EntryContent,
  type ExportFormat,
  type ExportScope,
  exportSubject,
  exportVaults,
  flatCarries,
  isAttachment,
  writeBitwardenCsv,
  writeKennwortExport,
} from "@kennwort/core";
import type { ExportFile } from "./export-download.ts";
import {
  buildArchive,
  type ExportFilesDeps,
  type ExportRun,
  type FilesError,
  jobsIn,
  type MissingFile,
} from "./export-files.ts";
import { buildKdbx, kdbxOf } from "./export-kdbx.ts";

export { download, type ExportFile, mayExport } from "./export-download.ts";

/** The passphrase of an encrypted export: long enough to stand an offline attack on the file */
export const MIN_PASSPHRASE = 12;

export type SourceVault = {
  idText: string;
  name: string;
  entries: EntryContent[];
  /** The entries' IDs, in their order: their files are sealed for them (F-16) */
  ids?: readonly string[];
};

const FILES: Record<ExportFormat, { extension: string; type: string }> = {
  "kennwort-json": { extension: "json", type: "application/json" },
  csv: { extension: "csv", type: "text/csv;charset=utf-8" },
  kdbx: { extension: "kdbx", type: "application/octet-stream" },
};

/** The vaults the scope names: all of them, or the one with its ID */
export const vaultsIn = (scope: ExportScope, vaults: readonly SourceVault[]) =>
  scope.kind === "all" ? vaults : vaults.filter((v) => v.idText === scope.vaultId);

/** The vaults in the scope whose entries are not all here yet */
export const waitingFor = (scope: ExportScope, deps: Pick<ExportDeps, "vaults" | "unready">) => {
  const unready = new Set(deps.unready?.());
  return vaultsIn(scope, deps.vaults()).filter((vault) => unready.has(vault.idText));
};

type InVault = { vault: string; count: number };
/**
 * What the file will lack because this device could not read it: entries by vault, those of which
 * it holds an older version only, whole vaults
 */
export type LeftOut = { entries: InVault[]; outdated: InVault[]; vaults: number };

export const leftOut = (
  scope: ExportScope,
  deps: Pick<ExportDeps, "vaults" | "unread" | "outdated" | "closed">,
): LeftOut => {
  const named = (counts: ReadonlyMap<string, number> | undefined) =>
    vaultsIn(scope, deps.vaults()).flatMap(({ idText, name }): InVault[] => {
      const count = counts?.get(idText) ?? 0;
      return count > 0 ? [{ vault: name, count }] : [];
    });
  return {
    entries: named(deps.unread?.()),
    outdated: named(deps.outdated?.()),
    vaults: scope.kind === "all" ? (deps.closed?.() ?? 0) : 0,
  };
};

/** `kennwort-export-2026-11-22.json`, by the device's date */
export const fileName = (format: ExportFormat, now: number) =>
  `kennwort-export-${dayOf(new Date(now))}.${FILES[format].extension}`;

/** An export with files is no JSON any more, and says so by its ending */
const withFilesName = (now: number) => `kennwort-export-${dayOf(new Date(now))}.kennwort`;

/** The file of the vaults in the format; the passphrase seals JSON and KDBX, CSV has none */
export const buildExport = async (
  format: ExportFormat,
  vaults: readonly SourceVault[],
  passphrase: string,
  now: number,
): Promise<ExportFile> => {
  const exported = exportVaults(vaults);
  const bytes =
    format === "csv"
      ? new TextEncoder().encode(writeBitwardenCsv(exported))
      : format === "kdbx"
        ? await kdbxOf(vaults, passphrase, now)
        : await writeKennwortExport(passphrase, { version: 1, exportedAt: now, vaults: exported });
  return { bytes, name: fileName(format, now), type: FILES[format].type };
};

export type ExportRequest = {
  format: ExportFormat;
  scope: ExportScope;
  passphrase: string;
  /** Takes the attached files along; CSV cannot */
  withFiles?: ExportRun | undefined;
};

export type ExportDeps = {
  /** The vaults with their entries' content, as this device opened them */
  vaults: () => SourceVault[];
  /** The vaults, by ID, whose entries are not all here yet: none of them is exported (#293) */
  unready?: () => readonly string[];
  /** How many entries of each vault, by ID, this device could not read: the file lacks them */
  unread?: () => ReadonlyMap<string, number>;
  /** How many the file holds in an older version, since this device could not read the newest */
  outdated?: () => ReadonlyMap<string, number>;
  /** How many vaults this device could not open at all; their names are sealed as well */
  closed?: () => number;
  /** Signs the export into the audit log; true once the server took it */
  audit: (subject: string) => Promise<boolean>;
  /** From now on: whether the account was locked meanwhile */
  watchLock: () => () => boolean;
  save: (file: ExportFile) => void;
  /** Where the attached files come from, and what opens and seals them */
  files?: ExportFilesDeps | undefined;
  now: () => number;
  /** 16 random bytes, the export's ID in the log */
  newId: () => string;
};

export type ExportOutcome =
  | {
      ok: true;
      count: number;
      /** Attached files the format or the choice left out */
      files: number;
      /** Those that should have come along and could not */
      missing?: MissingFile[];
      /** What this device could not read, so the file lacks it */
      left: LeftOut;
      name: string;
    }
  | { ok: false; error: "empty" | "unready" | "refused" | "failed" }
  | ({ ok: false } & FilesError);
type Failed = Extract<ExportOutcome, { ok: false }>;
type Built = { ok: true; file: ExportFile; missing?: MissingFile[] } | Failed;

const FAILED = { ok: false, error: "failed" } as const;

const buildWithFiles = async (
  files: ExportFilesDeps,
  run: ExportRun,
  format: Exclude<ExportFormat, "csv">,
  vaults: readonly SourceVault[],
  passphrase: string,
  now: number,
): Promise<Built> => {
  if (format === "kdbx") {
    const built = await buildKdbx(files, vaults, passphrase, now, run);
    if (!built.ok) return built;
    const { bytes, missing } = built;
    return {
      ok: true,
      file: { bytes, name: fileName(format, now), type: FILES.kdbx.type },
      missing,
    };
  }
  const built = await buildArchive(files, vaults, passphrase, now, run);
  if (!built.ok) return built;
  const { start: bytes, chunks, missing } = built;
  const type = "application/octet-stream";
  return { ok: true, file: { bytes, chunks, name: withFilesName(now), type }, missing };
};

/** The file, or `failed` if writing it threw: the page must not hang on a broken entry */
const tryBuild = async (
  deps: ExportDeps,
  request: ExportRequest,
  vaults: readonly SourceVault[],
): Promise<Built> => {
  const { format, passphrase, withFiles } = request;
  const now = deps.now();
  try {
    return withFiles && deps.files && format !== "csv"
      ? await buildWithFiles(deps.files, withFiles, format, vaults, passphrase, now)
      : { ok: true, file: await buildExport(format, vaults, passphrase, now) };
  } catch {
    return FAILED;
  }
};

/** The entries the file holds: CSV and KDBX carry no passkeys */
const countIn = (format: ExportFormat, vaults: readonly SourceVault[]) =>
  vaults
    .flatMap((v) => v.entries)
    .filter((entry) => format === "kennwort-json" || flatCarries(entry)).length;

/** The files attached to the entries in the scope, which only an export with files takes along */
export const filesLeft = (scope: ExportScope, vaults: readonly SourceVault[]) =>
  vaultsIn(scope, vaults)
    .flatMap((v) => v.entries)
    .flatMap((entry) => entry.fields.filter(isAttachment)).length;

/** Files at the entries an export with files does not hold */
const passedOver = (format: ExportFormat, vaults: readonly SourceVault[]) =>
  filesLeft({ kind: "all" }, vaults) - jobsIn(vaults, format).length;

/**
 * Audit first, then the file, then the download; nothing is written if the log refused it or the
 * account was locked meanwhile: what a lock takes off the screen must not end up on the disk
 */
export const runExport = async (
  deps: ExportDeps,
  request: ExportRequest,
): Promise<ExportOutcome> => {
  const vaults = vaultsIn(request.scope, deps.vaults());
  if (vaults.length === 0) return { ok: false, error: "empty" };
  if (waitingFor(request.scope, deps).length > 0) return { ok: false, error: "unready" };
  const left = leftOut(request.scope, deps);
  const locked = deps.watchLock();
  const subject = exportSubject({ format: request.format, scope: request.scope, id: deps.newId() });
  if (!(await deps.audit(subject))) return { ok: false, error: "refused" };
  if (locked()) return FAILED;
  const built = await tryBuild(deps, request, vaults);
  if (!built.ok) return built;
  const { file, missing } = built;
  if (locked()) {
    file.bytes.fill(0);
    return FAILED;
  }
  const name = file.name;
  deps.save(file);
  return {
    ok: true,
    count: countIn(request.format, vaults),
    files: missing ? passedOver(request.format, vaults) : filesLeft(request.scope, vaults),
    ...(missing && { missing }),
    left,
    name,
  };
};
