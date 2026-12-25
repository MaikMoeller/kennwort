/**
 * What of an attached file may be shown inside the app (#195, docs/sicherheitsdesign.md P-29): an
 * image the browser decodes to pixels, or plain text. Both are data, never a document: no frame, no
 * blob: address, nothing that could run or load, so the app's policy (P-16) stays as strict as it is.
 * What a file is, its bytes say; its name only decides whether text is meant as text. SVG and HTML
 * are documents with scripts and are never shown, nor is a PDF, whose viewer needs a frame.
 */
import { imageHead } from "./image-head.ts";

/** More pixels than any camera in use here takes; decoded they already fill some 200 MB */
const MAX_PIXELS = 50_000_000;
/** Longer text is for an editor, not for a dialog */
const MAX_TEXT = 256 * 1024;

const TEXT =
  /\.(txt|text|md|log|csv|tsv|json|ya?ml|toml|ini|conf|cfg|env|pem|crt|cer|csr|pub|key|asc|sql|sh|bat|ps1|rsc)$/i;
const IMAGE = /\.(png|jpe?g|jfif|webp|gif)$/i;

export type Preview = { kind: "image"; type: string } | { kind: "text"; text: string };

/** Whether to offer a look at all, by the name alone: what the file is shows once it is open */
export const mayPreview = (name: string) => TEXT.test(name) || IMAGE.test(name);

/** Controls but tab and line ends: no text a person wrote */
const CONTROLS = /[\p{Cc}--[\t\n\r]]/v;
/**
 * What turns text around or hides in it, so what one reads is not what one would copy; only the two
 * that choose between an emoji and its plain sign stay
 */
const UNSEEN = /[\p{Cf}\p{Zl}\p{Zp}[\p{Default_Ignorable_Code_Point}--[\ufe0e\ufe0f]]]/gv;
const named = (letter: string) =>
  `⟨U+${(letter.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;

const textOf = (bytes: Uint8Array) => {
  if (bytes.length > MAX_TEXT) return undefined;
  try {
    // Drops a leading byte order mark; anything that is not UTF-8 throws
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // A document with markup is none of ours, whatever it is called
    if (CONTROLS.test(text) || /^\s*</.test(text)) return undefined;
    return text.replace(UNSEEN, named);
  } catch {
    return undefined;
  }
};

/** What to show of the opened file; undefined when it is nothing to show here */
export const previewOf = (name: string, bytes: Uint8Array): Preview | undefined => {
  const image = imageHead(bytes);
  if (image) {
    const pixels = image.width * image.height;
    return pixels > 0 && pixels <= MAX_PIXELS ? { kind: "image", type: image.type } : undefined;
  }
  const text = TEXT.test(name) ? textOf(bytes) : undefined;
  return text === undefined ? undefined : { kind: "text", text };
};
