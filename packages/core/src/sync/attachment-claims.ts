/**
 * Naming an entry's files beside every version (docs/sicherheitsdesign.md, P-29, #195): the server
 * cannot read them out of the content, and stores a version only if each file it names is there
 * whole. So every client that syncs through the core claims, keeps and releases files alike; a
 * tombstone names none, which ends them all.
 */
import { idKey } from "../membership/verify-log.ts";
import { attachmentIds } from "./attachment.ts";
import type { EntryContent } from "./content.ts";
import type { PushResult, SyncServer } from "./memory-server.ts";
import type { EntryRecord } from "./record.ts";

/** The refusal of a version whose files are not all there */
const refused = { ok: false, refused: "missing-file" } as const;

/**
 * Pushes a version with the files its content names. One the server does not have is no reason to
 * keep the whole entry from being changed when the version before named it already: it is lost,
 * or an old client moved the entry without it; then the version goes out without that claim. A
 * file named for the first time must be there, or the entry would point to nothing.
 */
export const pushNaming = async (
  server: SyncServer,
  record: EntryRecord,
  content: EntryContent,
  before: EntryContent | undefined,
): Promise<Exclude<PushResult, { missing: Uint8Array[] }>> => {
  const named = attachmentIds(content);
  const pushed = await server.push(record, named);
  if (pushed.ok || !("missing" in pushed)) return pushed;
  const missing = new Set(pushed.missing.map(idKey));
  const known = new Set(attachmentIds(before ?? { fields: [] }).map(idKey));
  const there = named.filter((id) => !missing.has(idKey(id)));
  const lost = named.filter((id) => missing.has(idKey(id)));
  if (lost.length === 0 || lost.some((id) => !known.has(idKey(id)))) return refused;
  const again = await server.push(record, there);
  return !again.ok && "missing" in again ? refused : again;
};
