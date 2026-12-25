/**
 * Attached files in the demo (#195): the stand-in for the chunk routes of the real server
 * (apps/server/src/sync/attachment-routes.ts), in the tab's memory. Chunks are the only bodies that
 * are no JSON, so they are answered here, before demo-routes.ts.
 */
import { type DemoStore, membersOfLog } from "./demo-store.ts";

const ID = "([A-Za-z0-9_-]{22})";
const FILES = new RegExp(
  `^/api/vaults/${ID}/entries/${ID}/attachments(?:/${ID})?(?:/chunks/(\\d+))?$`,
);

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** The answer for a file's address; undefined for any other */
export const demoFiles = (
  store: DemoStore,
  method: string,
  path: string,
  token: string | undefined,
  body: BodyInit | null | undefined,
): Response | undefined => {
  const [, vaultId = "", entryId, fileId, index] = FILES.exec(path) ?? [];
  if (!entryId) return undefined;
  const caller = token ? store.sessions.get(token) : undefined;
  if (!caller) return json(401, { error: "unauthorized" });
  const vault = store.vaults.get(vaultId);
  if (!vault || !membersOfLog(vault.log).has(caller)) return json(404, { error: "not-found" });
  if (method === "POST" && typeof body === "string") {
    const { id } = JSON.parse(body) as { id: string };
    const file = store.files.get(id) ?? [];
    store.files.set(id, file);
    return json(200, { next: file.length });
  }
  const file = store.files.get(fileId ?? "");
  if (method === "DELETE") return json(store.files.delete(fileId ?? "") ? 200 : 404);
  if (method === "PUT" && file && body instanceof Uint8Array && Number(index) === file.length) {
    file.push(Uint8Array.from(body));
    return json(200, { next: file.length });
  }
  const chunk = method === "GET" ? file?.[Number(index)] : undefined;
  return chunk ? new Response(chunk) : json(404, { error: "not-found" });
};
