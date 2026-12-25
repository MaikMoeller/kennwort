/**
 * The attached files in the export for KeePass (#195, P-19). Its database is one piece that is
 * encrypted at the end, so unlike in Kennwort's own export (export-files.ts) every file is in memory
 * in plain text until then: that is why it takes so much less (fitsKdbx), and whatever ends the
 * export, they are overwritten.
 */
import { fileLabel } from "@kennwort/client/entries/entry-files.ts";
import { exportVaults, KDBX_EXPORT_ARGON2, type KdbxFile, writeKdbx } from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { openAttached } from "../files/reseal.ts";
import type { SourceVault } from "./export.ts";
import {
  type ExportFilesDeps,
  type ExportRun,
  type FilesError,
  jobsIn,
  type MissingFile,
  takeAll,
} from "./export-files.ts";

/** The database of these vaults; `now` in milliseconds */
export const kdbxOf = (
  vaults: readonly SourceVault[],
  passphrase: string,
  now: number,
  files: readonly KdbxFile[] = [],
) =>
  writeKdbx(exportVaults(vaults), passphrase, Math.floor(now / 1000), {
    argon2: KDBX_EXPORT_ARGON2,
    random: randomBytes,
    files,
  });

type BuiltKdbx =
  | { ok: true; bytes: Uint8Array; missing: MissingFile[] }
  | ({ ok: false } & FilesError);

/** The database with the files of its entries, or why there is none */
export const buildKdbx = async (
  deps: ExportFilesDeps,
  vaults: readonly SourceVault[],
  passphrase: string,
  now: number,
  run: ExportRun,
): Promise<BuiltKdbx> => {
  const files: KdbxFile[] = [];
  try {
    const took = await takeAll(
      deps,
      run,
      jobsIn(vaults, "kdbx"),
      ({ field, from }) =>
        (work, load) =>
          openAttached(work, field, from, load, run.signal),
      ({ at, field }, file) => {
        if (file) files.push({ ...at, name: fileLabel(field), bytes: file.bytes });
      },
    );
    if (!took.ok) return took;
    const bytes = await kdbxOf(vaults, passphrase, now, files);
    if (!run.signal.aborted) return { ok: true, bytes, missing: took.missing };
    return { ok: false, error: "stopped" };
  } finally {
    for (const { bytes } of files) bytes.fill(0);
  }
};
