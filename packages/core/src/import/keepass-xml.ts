/**
 * KeePass 2's XML export (File → Export → KeePass XML (2.x)), which KeePassXC reads and writes too:
 * `KeePassFile` with `Meta` and `Root`, groups inside groups, entries with `String` pairs of `Key`
 * and `Value` (`ProtectInMemory="True"` or `1` for secrets), `Tags` separated by `;` or `,`, and earlier
 * versions under `History`. The standard keys are Title, UserName, Password, URL and Notes;
 * KeePassXC keeps the one-time code as `otp` (older versions `TOTP Seed`) and more links as
 * `KP2A_URL…`, KeePass 2.47+ its own TOTP secret as `TimeOtp-Secret-Base32`. Times are ISO 8601 in
 * the export and Base64 seconds in KDBX 4. An entry with several codes keeps them all. The recycle bin (`Meta/RecycleBinUUID`) stays out; the
 * folder is the group path below the root group. An entry that expires (`Times/Expires`) brings its
 * `ExpiryTime` as „Läuft ab am“, attached files (`Binary` with `Key` and a `Value` whose `Ref` names
 * one of the binaries, in the XML export those under `Meta/Binaries`, #195) their name and that reference; those of earlier versions
 * stay out. Sources: keepassxreboot/keepassxc,
 * src/format/KdbxXmlReader.cpp, src/core/Totp.h and src/core/EntryAttributes.cpp; Bitwarden's
 * keepass2-xml test data.
 */

import { EXPIRES_FIELD, isDay, utcDayOf } from "../expiry.ts";
import { err } from "../result.ts";
import { parseTotp } from "../totp/otpauth.ts";
import { fromBase64 } from "./base64.ts";
import { custom, type DraftField, historyTime, known, login } from "./entry.ts";
import { type FoundFile, fileField, withFiles } from "./files.ts";
import { gunzip } from "./gunzip.ts";
import { decodeText } from "./text.ts";
import type { ImportedEntry, ImportResult, Parser } from "./types.ts";
import { child, children, childText, parseXml, type XmlElement } from "./xml.ts";

const STANDARD = new Set(["Title", "UserName", "Password", "URL", "Notes"]);
const TOTP_KEYS = new Set(["otp", "TOTP Seed", "TimeOtp-Secret-Base32"]);
/** How KeePass writes yes in an attribute */
const TRUE = /^(true|1)$/i;

type Strings = { key: string; value: string; secret: boolean }[];

const stringsOf = (entry: XmlElement): Strings =>
  children(entry, "String").map((pair) => {
    const value = child(pair, "Value");
    return {
      key: childText(pair, "Key"),
      value: value?.text ?? "",
      secret: TRUE.test(String(value?.attributes.get("ProtectInMemory"))),
    };
  });

const stringValue = (strings: Strings, key: string) =>
  strings.find((s) => s.key === key)?.value ?? "";

/** Seconds from 0001-01-01 to 1970-01-01, both UTC */
const SECONDS_BEFORE_1970 = 62_135_596_800;

/**
 * A time in milliseconds since 1970, 0 if unknown or earlier. KDBX 4 writes Base64 of the seconds
 * since 0001-01-01 as uint64 LE, the XML export ISO 8601 (KdbxXmlReader::readDateTime).
 */
const timeOf = (text: string): number => {
  const binary = fromBase64(text);
  if (!binary) return Math.max(0, Date.parse(text) || 0);
  const seconds = new Uint8Array(8);
  seconds.set(binary.subarray(0, 8));
  const since1 = Number(new DataView(seconds.buffer).getBigUint64(0, true));
  return Math.max(0, (since1 - SECONDS_BEFORE_1970) * 1000);
};

/**
 * The entry's expiry as „Läuft ab am“ (#193): KeePass keeps a moment (`Times/ExpiryTime`) and
 * whether it counts (`Times/Expires`, KdbxXmlReader::parseTimes); Kennwort keeps its day in UTC
 */
const expiryOf = (entry: XmlElement): DraftField[] => {
  const times = child(entry, "Times");
  const time = timeOf(childText(times, "ExpiryTime"));
  const day = utcDayOf(time);
  // A moment past the year 9999, or past what a date can hold, has no day to write
  return TRUE.test(childText(times, "Expires")) && time > 0 && isDay(day)
    ? [known(EXPIRES_FIELD, day)]
    : [];
};

const isExtraUrl = (key: string) => key.startsWith("KP2A_URL");

/** Older passwords from the entry's history, newest last as KeePass keeps them */
const historyOf = (entry: XmlElement, current: string) =>
  children(child(entry, "History"), "Entry")
    .map((old) => ({
      fieldId: "password",
      value: stringValue(stringsOf(old), "Password"),
      replacedAt: historyTime(timeOf(childText(child(old, "Times"), "LastModificationTime"))),
    }))
    .filter((old) => old.value !== "" && old.value !== current);

const UNREADABLE: FoundFile = { size: 0, read: async () => undefined };

/** One of the files: Base64, packed with gzip where it says so, whose last four bytes are its size
 * (unpacking checks it) */
const binaryOf = (node: XmlElement): FoundFile => {
  const bytes = fromBase64(node.text.replace(/\s/g, ""));
  if (!bytes) return UNREADABLE;
  if (!TRUE.test(String(node.attributes.get("Compressed"))))
    return { size: bytes.length, read: async () => bytes.slice() };
  if (bytes.length < 4) return UNREADABLE;
  const size = new DataView(bytes.buffer).getUint32(bytes.length - 4, true);
  return {
    size,
    read: async () => {
      const file = await gunzip(bytes, size);
      return file.ok ? file.value : undefined;
    },
  };
};

/**
 * The files of the entry (KdbxXmlReader::parseEntryBinary): each names one of the database's binaries
 * by its number, or holds it itself, which goes into `inline`. One that was hidden by the inner
 * stream of a database is text by now (kdbx-xml.ts), no file; KDBX 4 writes none like that.
 */
const filesOf = (entry: XmlElement, inline: Map<string, FoundFile>): DraftField[] =>
  children(entry, "Binary").map((file) => {
    const value = child(file, "Value");
    const ref = value?.attributes.get("Ref");
    const name = childText(file, "Key");
    if (!value || ref !== undefined) return fileField(ref, name);
    const key = `inline ${inline.size}`;
    const hidden = ["Protected", "ProtectInMemory"].some((mark) =>
      TRUE.test(String(value.attributes.get(mark))),
    );
    inline.set(key, hidden ? UNREADABLE : binaryOf(value));
    return fileField(key, name);
  });

/**
 * The first one-time code goes into the entry's code field. Every other one the entry holds, as after
 * a change of program (`TOTP Seed` beside `otp`), becomes a field of its own, a code where it can
 * be read as one: none is left behind (issue #323)
 */
const codesOf = (strings: Strings) => {
  const filled = strings.filter((s) => TOTP_KEYS.has(s.key) && s.value.trim() !== "");
  const [first, ...more] = filled;
  const others = more.filter((s) => s.value.trim() !== first?.value.trim());
  const codes = others.map(({ key, value }) =>
    custom(key, value, parseTotp(value).ok ? "totp" : "secret"),
  );
  return { totp: first?.value, codes };
};

const entryOf = (
  entry: XmlElement,
  folder: string,
  inline: Map<string, FoundFile>,
): ImportedEntry => {
  const strings = stringsOf(entry);
  const value = (key: string) => stringValue(strings, key);
  const own: DraftField[] = strings
    .filter(({ key }) => !STANDARD.has(key) && !TOTP_KEYS.has(key) && !isExtraUrl(key))
    .map(({ key, value: v, secret }) => custom(key, v, secret ? "secret" : "text"));
  const { totp, codes } = codesOf(strings);
  return login({
    title: value("Title"),
    username: value("UserName"),
    password: value("Password"),
    urls: [value("URL"), ...strings.filter((s) => isExtraUrl(s.key)).map((s) => s.value)],
    totp,
    fields: [...own, ...codes, ...expiryOf(entry), ...filesOf(entry, inline)],
    notes: value("Notes"),
    tags: childText(entry, "Tags").split(/[;,]/),
    folders: [folder],
    history: historyOf(entry, value("Password")),
  });
};

/** Every entry below the root group with its path, without recursion and without the bin */
const walk = (
  root: XmlElement,
  recycleBin: string,
  inline: Map<string, FoundFile>,
): ImportedEntry[] => {
  const entries: ImportedEntry[] = [];
  // The path as a string: copying a list per level would be quadratic in deeply nested files
  const pending: { group: XmlElement; path: string }[] = [{ group: root, path: "" }];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { group, path } = next;
    if (recycleBin !== "" && childText(group, "UUID") === recycleBin) continue;
    for (const entry of children(group, "Entry")) entries.push(entryOf(entry, path, inline));
    for (const sub of children(group, "Group").reverse()) {
      const name = childText(sub, "Name");
      pending.push({ group: sub, path: path === "" ? name : `${path}/${name}` });
    }
  }
  return entries;
};

/**
 * The entries of a parsed `KeePassFile`, the XML export's or a KDBX database's (kdbx.ts), with their
 * files out of `binaries`
 */
export const keePassEntries = (
  file: XmlElement,
  binaries: ReadonlyMap<string, FoundFile>,
  wipe?: () => void,
): ImportResult => {
  const root = child(child(file, "Root"), "Group");
  if (file.name !== "KeePassFile" || !root) return err("wrong-format");
  const inline = new Map<string, FoundFile>();
  const entries = walk(root, childText(child(file, "Meta"), "RecycleBinUUID"), inline);
  return withFiles(entries, new Map([...binaries, ...inline]), wipe);
};

/** The files of the XML export, by ID (KdbxXmlReader::parseBinaries, readCompressedBinary) */
const binariesOf = (file: XmlElement) =>
  new Map(
    children(child(child(file, "Meta"), "Binaries"), "Binary").map((node) => [
      String(node.attributes.get("ID")),
      binaryOf(node),
    ]),
  );

export const parseKeePassXml: Parser = (input) => {
  const text = decodeText(input);
  if (!text.ok) return text;
  const xml = parseXml(text.value);
  if (!xml.ok) return xml;
  return keePassEntries(xml.value, binariesOf(xml.value));
};
