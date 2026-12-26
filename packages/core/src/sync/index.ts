/** Entries on the device and on the server: sealing, syncing, trash, shares, attached files */

export { AT_ONCE } from "./at-once.ts";
export {
  type Attachment,
  attachFile,
  attachmentField,
  attachmentIds,
  isAttachment,
  MAX_ATTACHMENT_SIZE,
  readAttachment,
  withoutAttachments,
} from "./attachment.ts";
export * from "./attachment-answers.ts";
export {
  REMOVED_ATTACHMENT_SECONDS,
  removeAttachment,
  removedAttachments,
} from "./attachment-history.ts";
export {
  cancelAttachment,
  downloadAttachment,
  type TransferOptions,
  type UploadRefusal,
  uploadAttachment,
} from "./attachment-transfer.ts";
export * from "./attachment-wire.ts";
export { bytes, bytesUpTo, encodeBytes, MAX_FIELD_BYTES } from "./bytes.ts";
export {
  ChangeMark,
  markForChange,
  marksOf,
  mergeMarks,
  secretFieldIds,
  settleMarks,
  withMarks,
} from "./change-marks.ts";
export {
  EntryContent,
  EntryType,
  Field,
  FieldKind,
  HistoryItem,
  mergeContent,
} from "./content.ts";
export {
  type Device,
  type EditBase,
  type Exposure,
  edit,
  emptyDevice,
  inVersionOrder,
  type Known,
  type Pending,
  type Pulled,
  pull,
  type Refused,
  rekey,
  rotateEntries,
  type SyncContext,
  sync,
} from "./device.ts";
export {
  type Connection,
  httpServer,
  type LiveEvent,
  parsedRecords,
  watchVault,
} from "./http.ts";
export * from "./log-append-wire.ts";
export {
  type Age,
  memoryServer,
  type PushRefusal,
  type PushResult,
  type SyncServer,
} from "./memory-server.ts";
export { leaving, moveIn, moveOn } from "./move.ts";
export { newestOf } from "./newest.ts";
export {
  type AcceptError,
  type Author,
  ConflictWire,
  type EntryKey,
  EntryRecord,
  entryKeyFor,
  isSignedBy,
  isTombstone,
  type Opened,
  openRecord,
  openRecordWithKey,
  RecordsWire,
  recordOpener,
  recordToWire,
  type StoredVersion,
  sealRecord,
  sealTombstone,
  TimeWire,
  type VaultKeyring,
  VersionsWire,
} from "./record.ts";
export { refusedByReaders, resaveBy, restoreRefused, writtenByReaders } from "./resave.ts";
export {
  genuineShares,
  makeShare,
  openShared,
  reshare,
  Share,
  type SharedError,
  type ShareReader,
  SharesWire,
  shareToWire,
  WRAPPED_ENTRY_KEY_LENGTH,
} from "./share.ts";
export { parseSse, type SseEvent } from "./sse.ts";
export { tickOff } from "./tick-off.ts";
export { purge, purgeVersion, restore, trash } from "./trash.ts";
export { inTurns } from "./turns.ts";
export * from "./wire.ts";
