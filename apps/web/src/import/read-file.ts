/**
 * Reading the export on the device (K-501): the file's bytes go to the chosen vendor's parser in
 * core and never anywhere else. Any table first has its columns mapped (parseTableCsv), starting
 * from a guess by their names. The parsers' errors become texts that say what to do.
 */
import { type Columns, type ImportError, type ImportResult, parseTableCsv } from "@kennwort/core";
import { m } from "@kennwort/ui";
import type { UnlockRequest } from "./import-unlock.tsx";
import { onDisk } from "./open-export.ts";
import type { VendorChoice } from "./vendors.ts";

/** The parts of an entry a table's column can fill, in the order the mapping shows them */
export const TABLE_PARTS = [
  "title",
  "username",
  "password",
  "url",
  "totp",
  "notes",
  "folder",
  "tags",
] as const satisfies readonly (keyof Columns)[];

export type TablePart = (typeof TABLE_PARTS)[number];

/**
 * The entries of the file; a table only with a mapping that names at least one column. Unpacking
 * a ZIP container is asynchronous, so the answer always is.
 */
export const parseChoice = async (
  choice: VendorChoice,
  bytes: Uint8Array,
  columns: Columns = {},
): Promise<ImportResult> =>
  choice.format ? choice.format.parse(bytes) : parseTableCsv(columns)(bytes);

export const readBytes = (file: File) =>
  file.arrayBuffer().then(
    (buffer) => new Uint8Array(buffer),
    () => undefined,
  );

/** The entries of the file; undefined when it cannot be read */
export const readExport = async (
  choice: VendorChoice,
  file: File,
): Promise<ImportResult | undefined> => {
  const open = choice.format?.open;
  // Such an export may be a gigabyte: it stays on the disk, and so do its files until their turn
  if (open) return open(onDisk(file)).catch(() => undefined);
  const bytes = await readBytes(file);
  if (!bytes) return undefined;
  // A parser never throws; should one, the page must not wait for it forever (#195)
  const result = await parseChoice(choice, bytes).catch(() => undefined);
  bytes.fill(0);
  return result;
};

/**
 * The entries of an encrypted file with its password (and a KeePass key file); undefined when either
 * cannot be read. The bytes of both are zeroed once the reader is done; the password string only
 * lives in this call.
 */
export const unlockExport = async (
  { format }: VendorChoice,
  { file, password, keyFile }: UnlockRequest,
): Promise<ImportResult | undefined> => {
  const bytes = await readBytes(file);
  const key = keyFile && (await readBytes(keyFile));
  const open = async () =>
    bytes && !(keyFile && !key) ? format?.unlock?.(bytes, { password, keyFile: key }) : undefined;
  const result = await open().catch(() => undefined);
  bytes?.fill(0);
  key?.fill(0);
  return result;
};

/** Column names that usually hold a part, lowercased, in German and English */
const NAMES: Record<TablePart, readonly string[]> = {
  title: ["title", "titel", "name"],
  username: ["username", "user", "benutzername", "benutzer", "login_username", "e-mail", "email"],
  password: ["password", "passwort", "kennwort", "login_password"],
  url: ["url", "website", "web site", "adresse", "login_uri", "uri"],
  totp: ["totp", "otp", "otpauth", "einmalcode", "login_totp"],
  notes: ["notes", "note", "notizen", "notiz", "bemerkung"],
  folder: ["folder", "ordner", "group", "gruppe"],
  tags: ["tags", "tag"],
};

/** A first mapping from the column names; each column fills at most one part */
export const guessColumns = (columns: readonly string[]): Columns => {
  const taken = new Set<string>();
  const guessed: Columns = {};
  for (const part of TABLE_PARTS) {
    const column = columns.find(
      (c) => !taken.has(c) && NAMES[part].includes(c.trim().toLocaleLowerCase()),
    );
    if (column === undefined) continue;
    taken.add(column);
    guessed[part] = column;
  }
  return guessed;
};

const ERROR_TEXT: Record<ImportError, () => string> = {
  "not-text": () => m.import_error_not_text(),
  "bad-csv": () => m.import_error_bad_csv(),
  "bad-json": () => m.import_error_bad_json(),
  "bad-xml": () => m.import_error_bad_xml(),
  "wrong-format": () => m.import_error_wrong_format(),
  encrypted: () => m.import_error_encrypted(),
  "account-encrypted": () => m.import_error_account_encrypted(),
  "wrong-password": () => m.import_error_wrong_password(),
  damaged: () => m.import_error_damaged(),
  "bad-zip": () => m.import_error_bad_zip(),
  "unsupported-zip": () => m.import_error_unsupported_zip(),
  "too-large": () => m.import_error_too_large(),
  incomplete: () => m.import_error_incomplete(),
  "wrong-key": () => m.import_error_wrong_key(),
  "bad-kdbx": () => m.import_error_bad_kdbx(),
  unsupported: () => m.import_error_unsupported(),
  "too-costly": () => m.import_error_too_costly(),
  "bad-key-file": () => m.import_error_bad_key_file(),
};

/**
 * Errors that read otherwise for a format: Kennwort's own export (K-504) has a passphrase, not a
 * key file; Bitwarden's protected JSON (K-502 Teil 4) has its own KDFs and limits; a CXF file
 * of a later major version is no database
 */
const FORMAT_ERROR_TEXT: Record<string, Partial<Record<ImportError, () => string>>> = {
  "kennwort-json": {
    "wrong-key": () => m.import_error_kennwort_wrong_key(),
    unsupported: () => m.import_error_kennwort_unsupported(),
  },
  "cxf-json": { unsupported: () => m.import_error_cxf_unsupported() },
  "bitwarden-json": {
    unsupported: () => m.import_error_bitwarden_unsupported(),
    "too-costly": () => m.import_error_bitwarden_too_costly(),
  },
};

export const errorText = (error: ImportError, formatId = "") =>
  (FORMAT_ERROR_TEXT[formatId]?.[error] ?? ERROR_TEXT[error])();
