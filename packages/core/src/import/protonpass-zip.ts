/**
 * Proton Pass's unencrypted export as it is downloaded: a ZIP with `Proton Pass/data.json`, read
 * by the JSON parser (protonpass-json.ts), and the attached files (#195) under `Proton Pass/files/`,
 * each by the name its item gives in `files`. Source: Proton's own export
 * and import (ProtonMail/WebClients, packages/pass/lib/export/archive.ts, `archivePath`, and
 * packages/pass/lib/import/providers/protonpass/protonpass.zip.reader.ts).
 */
import { type FoundFile, withFiles } from "./files.ts";
import { originalName, readProtonPass } from "./protonpass-json.ts";
import { inMemory } from "./source.ts";
import type { ZipParser } from "./types.ts";
import { openZipped, type Zip, zippedFiles } from "./zip.ts";

const DATA = "Proton Pass/data.json"; // i18n-ignore: file name in the vendor's ZIP
const FILES = "Proton Pass/files/"; // i18n-ignore: folder in the vendor's ZIP

/** The attached files, but for those of the trash */
const attachedIn = (zip: Zip, trashed: readonly string[]) => {
  const left = new Set(trashed);
  return new Map(
    zippedFiles(zip, FILES)
      .filter(({ path }) => !left.has(path))
      .map(({ path, file }): [string, FoundFile] => [path, { ...file, name: originalName(path) }]),
  );
};

export const openProtonPassZip = openZipped(DATA, (data, zip) => {
  const read = readProtonPass(data);
  return read.ok ? withFiles(read.value.entries, attachedIn(zip, read.value.trashed)) : read;
});
export const parseProtonPassZip: ZipParser = inMemory(openProtonPassZip);
