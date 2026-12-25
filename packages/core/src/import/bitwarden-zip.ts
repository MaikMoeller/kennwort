/**
 * Bitwarden's export with attached files (#195), format ".zip (with attachments)": `data.json` as in
 * the JSON export (bitwarden-json.ts) and the files under `attachments/`, one folder for each item
 * that has any. Bitwarden names the folder after the item, not after its ID: signs a file system
 * refuses become `_`, and of several items with one name and files the second gets `_1`, the third
 * `_2`. Source: bitwarden/clients, libs/tools/export-vault-core/src/services/
 * individual-vault-export.service.ts (getDecryptedExportZip). Folders named by the ID are what Proton
 * Pass's importer reads (ProtonMail/WebClients, packages/pass/lib/import/providers/bitwarden/
 * bitwarden.archive.reader.ts), so they count as well.
 *
 * `data.json` does not say which items have files. Where a folder could belong to more than one item,
 * nobody can tell whose it is: its files are named as unplaced, never put into the wrong entry.
 *
 * A company can forbid item types (cards, say). Bitwarden then leaves those items out of `data.json`
 * but still exports their files: one folder more than there are items of a name gives that away. If
 * only the item left out has files, nothing in the export does (docs/import-export.md says so).
 */
import { readBitwardenJson } from "./bitwarden-json.ts";
import { type FoundFile, fileField, withFiles } from "./files.ts";
import { inMemory } from "./source.ts";
import type { ZipParser } from "./types.ts";
import { openZipped, type Zip, zippedFiles } from "./zip.ts";

type Item = { id: string; name: string };
type InFolder = { path: string; folder: string; name: string; file: FoundFile };

const filesIn = (zip: Zip): InFolder[] =>
  zippedFiles(zip, "attachments/").map(({ path, file }) => {
    const slash = path.indexOf("/");
    const [folder, name] = [path.slice(0, Math.max(0, slash)), path.slice(slash + 1)];
    return { path, folder, name, file: { ...file, name, entry: folder || undefined } };
  });

/** An item's name as a folder, as Bitwarden writes it */
const folderName = (name: string) => name.replace(/[/\\><:"|?*]/g, "_").replace(/__+/g, "_");

/** A folder an item may have */
type Claim = { folder: string; item: Item };

/**
 * The item each folder belongs to; none for one nobody can tell. Items with one name take their
 * folders in order, but only those with files. So the folders say whose they are only when there is
 * one for each of the items and none of them could be another item's: `Bank_1` is the second `Bank`,
 * or an item of that name. In doubt the whole group goes without, since a file in the wrong entry is
 * worse than one the person attaches. A folder more than the group has items, and nobody else's, is
 * that of an item the export left out, so any of the group's folders could be.
 */
const ownersOf = (items: readonly Item[], folders: ReadonlySet<string>) => {
  const sameName = [...Map.groupBy(items, ({ name }) => name).values()];
  const groups: Claim[][] = [
    ...sameName.map((same) =>
      same.map((item, i) => {
        const folder = folderName(item.name);
        return { folder: i === 0 ? folder : `${folder}_${i}`, item };
      }),
    ),
    ...items.map((item) => [{ folder: item.id, item }]),
  ];
  const claims = Map.groupBy(groups.flat(), ({ folder }) => folder);
  const oneTooMany = (group: readonly Claim[]) => {
    const next = `${(group[0] as Claim).folder}_${group.length}`;
    return folders.has(next) && !claims.has(next);
  };
  const certain = groups.filter(
    (group) =>
      !oneTooMany(group) &&
      group.every(
        ({ folder }) => folders.has(folder) && (claims.get(folder) as Claim[]).length === 1,
      ),
  );
  return new Map(certain.flat().map(({ folder, item }) => [folder, item]));
};

/** Which files each item has; what lies in no folder is nobody's, not that of an item without a name */
const placed = (items: readonly Item[], files: readonly InFolder[]) => {
  const folders = new Set(files.map(({ folder }) => folder).filter((folder) => folder !== ""));
  const owners = ownersOf(items, folders);
  return Map.groupBy(files, ({ folder }) => owners.get(folder));
};

export const openBitwardenZip = openZipped(
  "data.json", // i18n-ignore: file name in the vendor's ZIP
  (data, zip) => {
    const files = filesIn(zip);
    const read = readBitwardenJson(data, (items) => {
      const of = placed(items, files);
      return (item) => (of.get(item) ?? []).map(({ path, name }) => fileField(path, name));
    });
    return read.ok ? withFiles(read.value, new Map(files.map((f) => [f.path, f.file]))) : read;
  },
);
export const parseBitwardenZip: ZipParser = inMemory(openBitwardenZip);
