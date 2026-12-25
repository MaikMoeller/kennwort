/** What the app says of a file (#195): how large it is, how far it is, and why it did not work */

import type { RemovedFile } from "@kennwort/client/entries/entry-files.ts";
import { SAVE_ERROR_TEXTS } from "@kennwort/client/entries/save-error-text.ts";
import { getLocale, m } from "@kennwort/ui";
import type { Download, DownloadError } from "./downloads.ts";
import type { ResealError } from "./reseal.ts";
import type { Upload, UploadError } from "./uploads.ts";

/** The size as the limit is given, in MiB; small ones in KiB, none below one */
export const sizeText = (size: number) => {
  const format = (value: number, unit: string) =>
    `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(value)} ${unit}`; // i18n-ignore: units
  const kib = Math.max(1, Math.round(size / 1024));
  return kib < 1024 ? format(kib, "KiB") : format(size / 1024 / 1024, "MiB");
};

const day = (seconds: number) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(seconds * 1000);
/** When a file was taken out of its entry, and until when the server keeps it */
export const removedText = (file: RemovedFile): string =>
  m.file_removed_at({ date: day(file.removedAt), until: day(file.until) });

const UPLOAD_ERRORS: Record<UploadError, () => string> = {
  ...SAVE_ERROR_TEXTS,
  "too-large": m.file_error_too_large,
  "attachment-size": m.file_error_server_size,
  attachments: m.file_error_storage,
  "open-attachments": m.file_error_open_uploads,
  unreachable: m.file_error_unreachable,
  "no-worker": m.file_error_worker,
  "unreadable-file": m.file_error_unreadable,
  "read-only": m.file_error_read_only,
  "rotation-due": m.file_error_rotation_due,
  "not-saved": m.file_error_not_saved,
  gone: m.file_error_not_saved,
  "wrong-size": m.file_error_not_saved,
  "wrong-digest": m.file_error_not_saved,
  "not-authentic": m.file_error_not_saved,
  "wrong-padding": m.file_error_not_saved,
};
export const uploadError = (error: UploadError | undefined) =>
  UPLOAD_ERRORS[error ?? "not-saved"]();

export const uploadText = (upload: Upload): string =>
  ({
    waiting: m.file_waiting,
    sealing: m.file_sealing,
    uploading: () => m.file_uploading({ percent: upload.percent }),
    saving: m.file_saving,
    failed: () => uploadError(upload.error),
  })[upload.step]();

/** Why a file did not come along with an export */
export const resealError = (error: ResealError): string =>
  ({
    newer: m.file_unreadable_newer,
    damaged: m.file_unreadable_damaged,
    missing: m.file_error_missing,
    tampered: m.file_error_tampered,
    "no-worker": m.file_error_worker,
  })[error]();

/** Any other error is a check the file did not pass (F-16) */
const DOWNLOAD_ERRORS: Partial<Record<DownloadError, () => string>> = {
  unreachable: m.file_error_unreachable,
  missing: m.file_error_missing,
  damaged: m.file_unreadable_damaged,
  newer: m.file_unreadable_newer,
  "no-worker": m.file_error_worker,
};
export const downloadText = (download: Download, canSave: boolean): string => {
  if (download.step === "loading") return m.file_loading({ percent: download.percent });
  if (download.step === "checking") return m.file_checking();
  if (download.error === "no-preview")
    return canSave ? m.file_preview_none() : m.file_preview_none_app();
  return DOWNLOAD_ERRORS[download.error ?? "unreachable"]?.() ?? m.file_error_tampered();
};
