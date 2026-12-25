/**
 * Base64 as KeePass writes it, in KDBX 4 times, protected values and XML key files: the standard
 * alphabet with padding, checked the way KeePassXC checks it (src/core/Tools.cpp, isBase64), so
 * `atob`'s leniency never decides what a value is.
 */
const PADDING = /={1,2}$/;
/**
 * Looked for one sign at a time: a pattern over the whole text keeps a way back for each of its
 * signs, and a file of a few MiB overflows the stack (#195)
 */
const FOREIGN = /[^a-z0-9+/]/i;

const isBase64 = (text: string) =>
  text.length % 4 === 0 && !FOREIGN.test(text.replace(PADDING, ""));

/** The bytes, or `undefined` for text that is no such Base64 */
export const fromBase64 = (text: string): Uint8Array | undefined =>
  isBase64(text) ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : undefined;
