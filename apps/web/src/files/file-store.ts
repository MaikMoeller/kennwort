/** The files of the open account: what is being attached and opened, and its end when the app locks */
import { m, type Toasts } from "@kennwort/ui";
import { createDownloads } from "./downloads.ts";
import type { FileDeps } from "./file-deps.ts";
import { createUploads } from "./uploads.ts";

export const createFileStore = (deps: FileDeps, toasts: Toasts) => {
  const uploads = createUploads(deps, (name) => toasts.show(m.file_added({ name }), "success"));
  const downloads = createDownloads(deps);
  // The browser asks before the tab closes on an upload
  const unload = (event: BeforeUnloadEvent) => {
    if (uploads.busy()) event.preventDefault();
  };
  addEventListener("beforeunload", unload);
  return {
    ...downloads,
    ...uploads,
    cancelDownload: downloads.cancel,
    removeFile: deps.removeFile,
    tickOffFile: deps.tickOffFile,
    canSave: deps.save !== undefined,
    close: () => {
      removeEventListener("beforeunload", unload);
      uploads.close();
      downloads.close();
    },
  };
};
export type FileStore = ReturnType<typeof createFileStore>;
