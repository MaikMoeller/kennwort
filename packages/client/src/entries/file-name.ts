/**
 * The name of an attached file as this device shows it and saves it (docs/sicherheitsdesign.md, P-29,
 * #195). It comes from whoever attached the file, so it is never trusted: no path leaves the folder
 * for downloads, no character without a glyph hides or turns around an ending ("gpj.exe" shown as
 * "exe.jpg"), and Windows gets no name it keeps for a device. Every ending stays, also in
 * "Rechnung.pdf.exe": what the file is must be there to see.
 */

/**
 * Controls, format characters (bidi overrides, zero-width), lone surrogates, line separators, and
 * whatever else Unicode has a device show nothing for, letters like U+3164 among them
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
/** Spaces of any width, and the empty Braille pattern, which looks like one and is none */
const SPACES = /[\s\u2800]+/g;
/** What Windows refuses in a name; the separators / and \ are gone before */
const REFUSED = /[<>:"|?*]/g;
/** Names Windows keeps for devices, with or without an ending (Microsoft, "Naming Files") */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?=\s*(\.|$))/i;
/** Common file systems take 255 bytes; the browser may add " (1)" to it */
const MAX_BYTES = 200;
/** How much of a long name's end stays, endings included */
const TAIL = 40;

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** The start of the text, as long as it and what follows stay in the limit */
const headFor = (letters: readonly string[], rest: string) => {
  const room = MAX_BYTES - byteLength(rest);
  const start = letters.slice(0, room);
  const last = start.findLastIndex((_, i) => byteLength(start.slice(0, i + 1).join("")) <= room);
  return start.slice(0, last + 1).join("");
};

/** A long name loses its middle, so its start and its endings stay */
const shortened = (name: string) => {
  if (byteLength(name) <= MAX_BYTES) return name;
  const letters = [...name];
  const rest = `…${letters.slice(-TAIL).join("")}`;
  return `${headFor(letters.slice(0, -TAIL), rest)}${rest}`;
};

/** The name to show and to save under; `fallback` when nothing of it is left */
export const safeFileName = (name: string, fallback: string): string => {
  const last = name.normalize("NFC").replace(UNSEEN, "").split(/[/\\]/).at(-1) ?? "";
  const plain = last
    .replace(SPACES, " ")
    .replace(REFUSED, "_")
    // Windows drops dots and spaces at the end, and with them what the name seemed to be
    .replace(/[. ]+$/, "")
    .trimStart();
  return plain === "" ? fallback : shortened(plain.replace(DEVICE, "_$1"));
};
