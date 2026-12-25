/** What of the export (K-504) the app has at hand from the start: who may, and the download */
import type { MemberView } from "@kennwort/core";

/** Owners and admins export, once the root key confirms their role (as they invite, members.ts) */
export const mayExport = (me: MemberView | undefined) =>
  me?.status === "certified" && (me.role === "owner" || me.role === "admin");

export type ExportFile = {
  bytes: Uint8Array;
  /** What follows the bytes: the sealed files (F-18) */
  chunks?: readonly Blob[];
  name: string;
  type: string;
};
/**
 * The file as a download: a Blob, a link clicked once and the address revoked at once, so no
 * address to the plaintext outlives the click; the bytes are overwritten after
 */
export const download = (file: ExportFile, doc: Document = document) => {
  const url = URL.createObjectURL(
    new Blob([file.bytes as Uint8Array<ArrayBuffer>, ...(file.chunks ?? [])], { type: file.type }),
  );
  const link = doc.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
  file.bytes.fill(0);
};
