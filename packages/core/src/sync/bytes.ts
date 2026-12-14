/** Bytes on the wire: base64url without padding, parsed by a Zod schema at every boundary */
import { z } from "zod";

/** The most bytes one field carries unless its schema says otherwise: 1 MiB (#181) */
export const MAX_FIELD_BYTES = 1024 * 1024;
/** btoa takes one string; it is built in pieces, since a call takes only so many arguments */
const CHUNK = 0x8000;

const binaryOf = (bytes: Uint8Array) =>
  Array.from({ length: Math.ceil(bytes.length / CHUNK) }, (_, piece) =>
    String.fromCharCode(...bytes.subarray(piece * CHUNK, (piece + 1) * CHUNK)),
  ).join("");

const toBase64Url = (bytes: Uint8Array) =>
  btoa(binaryOf(bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

export const encodeBytes = toBase64Url;

/** Text of at most `max` bytes: the length is checked first, the rest only on text that short */
const sized = (max: number, length?: number) =>
  z
    .string()
    .max(Math.ceil((max * 4) / 3))
    .pipe(
      z
        .string()
        .regex(/^[A-Za-z0-9_-]*$/)
        .transform((text, ctx) => {
          if (text.length % 4 === 1) {
            ctx.addIssue({ code: "custom", message: "not base64url" }); // i18n-ignore: for developers
            return z.NEVER;
          }
          const value = fromBase64Url(text);
          // One encoding per value: unused trailing bits must be zero
          if (toBase64Url(value) !== text) {
            ctx.addIssue({ code: "custom", message: "not canonical base64url" }); // i18n-ignore: for developers
            return z.NEVER;
          }
          if (length !== undefined && value.length !== length) {
            ctx.addIssue({ code: "custom", message: `expected ${length} bytes` }); // i18n-ignore: for developers
            return z.NEVER;
          }
          return value as Uint8Array;
        }),
    );

/**
 * A schema for base64url text that parses to bytes, optionally of an exact length; without one, of
 * at most MAX_FIELD_BYTES
 */
export const bytes = (length?: number) => sized(length ?? MAX_FIELD_BYTES, length);

/** A schema for base64url text that parses to at most `max` bytes */
export const bytesUpTo = (max: number) => sized(max);
