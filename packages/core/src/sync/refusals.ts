/** What the pulls of one sync refused, taken together */
import { idKey } from "../membership/verify-log.ts";
import type { Refused } from "./device.ts";

/** Every refusal once, from all pulls of one sync: a server must not hide one behind a retry */
export const allRefused = (lists: Refused[][]) => {
  const seen = new Set<string>();
  return lists.flat().filter((refusal) => {
    const key = `${idKey(refusal.entryId)}:${refusal.version}:${refusal.error}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * The highest version of the entry the device refused as written by someone who may not edit: a
 * re-save goes above it, or it would stay the newest version for good (P-09)
 */
export const refusedAbove = (refused: readonly Refused[], entryId: Uint8Array) =>
  Math.max(
    0,
    ...refused
      .filter((r) => r.error === "not-editor" && idKey(r.entryId) === idKey(entryId))
      .map((r) => r.version),
  );
