// The server of the sync tests with the kit of the contract for attached files (packages/core): Büro
// open, and what its tables hold of files
import type { Target } from "@kennwort/core/contract";
import { attachmentChunks, attachments } from "../db/schema.ts";
import { syncSetup } from "./sync-setup.ts";

export const attachmentSetup = (options: Parameters<typeof syncSetup>[0] = {}) => {
  const setup = syncSetup(options);
  const t: Target = {
    connect: (token) => ({
      fetch: ((url: string, init?: RequestInit) => setup.app.request(url, init)) as typeof fetch,
      baseUrl: "",
      token,
    }),
    listening: setup.app.hub.listening,
  };
  /** The IDs of the files and how many chunks there are, of all of them */
  const held = () => ({
    files: setup.db
      .select()
      .from(attachments)
      .all()
      .map((row) => row.id)
      .sort(),
    chunks: setup.db.select({ id: attachmentChunks.attachmentId }).from(attachmentChunks).all()
      .length,
  });
  return { ...setup, t, held };
};
