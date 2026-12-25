// Schemas, sync, the membership log and the import parsers, shared by every client and the server.

export * from "./account/answers.ts";
export {
  type AuditSeen,
  acceptAuditHead,
  forkedAuditHead,
  laterAuditSeen,
  sameAuditSeen,
} from "./account/audit-seen.ts";
export {
  type BiometricContent,
  type BiometricPlace,
  biometricAad,
  biometricBox,
  biometricPlain,
  readBiometricPlain,
  sealedOfBox,
} from "./account/biometric-box.ts";
export {
  type ChangeDeps,
  type ChangingAccount,
  changePassphrase,
  PASSPHRASE_CHANGE_PURPOSE,
  type PassphraseChanged,
  type PassphraseUpload,
  passphraseChangeFields,
  passphraseToWire,
} from "./account/change-passphrase.ts";
export {
  type AccountUpload,
  type CompanyNames,
  type CreateDeps,
  createAccount,
  createCompany,
  type NewAccount,
  type NewCompany,
} from "./account/create.ts";
export * from "./account/deletion-wire.ts";
export {
  EmergencySeen,
  isReplayed,
  mergeEmergency,
  noteGrant,
  noteObjection,
  noteRevocation,
} from "./account/emergency-seen.ts";
export { KEY_BLOCK_PURPOSE, keyBlockFields, proveKeyBlock } from "./account/key-block-proof.ts";
export {
  type ActiveLink,
  activeLinks,
  LinkedCompanies,
  LinkedCompany,
  linkCompany,
  mergeLinked,
  newLinkPassphrase,
  unlinkCompany,
} from "./account/linked.ts";
export {
  type DevicePackage,
  openDevicePackage,
  openRecoveryPackage,
  PAIRING_SECRET_LENGTH,
  RECOVERY_PACKAGE_LENGTH,
  type RecoveryPackage,
  sealDevicePackage,
  sealRecoveryPackage,
  stateHash,
  unlockWithDevicePackage,
} from "./account/pairing.ts";
export {
  type PasskeyUnlockError,
  sealPasskeyUnlock,
  unlockWithPasskey,
} from "./account/passkey-unlock.ts";
export {
  activeSalt,
  addPasskey,
  newPasskeySalt,
  PASSKEY_SALT_LENGTH,
  removePasskey,
  UnlockPasskeys,
} from "./account/passkeys.ts";
export { PrivacyExportWire } from "./account/privacy-wire.ts";
export {
  type Current,
  derivedPersonalVault,
  isRenewedAccount,
  type RekeyDeps,
  type Rekeyed,
  type RekeyUpload,
  rekeyAccount,
  rekeyToWire,
} from "./account/rekey.ts";
export {
  ACCOUNT_RENEWAL_PURPOSE,
  RENEWAL_PURPOSE,
  type RenewDeps,
  renewalFields,
  renewUnlock,
  renewUnlockWithAccountKey,
  type UnlockUpload,
} from "./account/renew.ts";
export * from "./account/requests.ts";
export { isRetiredBox, retiredBoxId } from "./account/retired-unlock.ts";
export {
  LeakCheckChoice,
  leakCheckOn,
  monthOf,
  nextChoice,
  reportDue,
} from "./account/security-prefs.ts";
export {
  AccountState,
  emptyState,
  type MergeError,
  mergeStates,
  openState,
  type StateError,
  sealState,
} from "./account/state.ts";
export {
  type Stored,
  type UnlockError,
  type Unlocked,
  unlockWithAccountKey,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from "./account/unlock.ts";
export {
  AnnouncedWire,
  type DeviceEntry,
  DevicesWire,
  InvitedWire,
  type OpenInvitation,
  OpenInvitationsWire,
  PairingKeyWire,
  type PollAnswer,
  PollWire,
  RootGrantWire,
  SessionWire,
  StaleWire,
  StoredWire,
} from "./account/wire.ts";
export {
  AUDIT_EXPORT_FORMATS,
  type AuditExportFormat,
  auditExportSubject,
  parseAuditExportSubject,
} from "./audit/audit-export-subject.ts";
export {
  type AuditFileHead,
  type AuditRow,
  signatureCheck,
  writeAuditCsv,
  writeAuditJson,
} from "./audit/audit-file.ts";
export {
  AUDIT_GENESIS,
  AuditAction,
  AuditEvent,
  AuditExport,
  type AuditFailure,
  type AuditFields,
  type AuditHead,
  type AuditKey,
  type AuditPartCheck,
  type AuditProblem,
  AuditText,
  auditHash,
  CLIENT_ACTIONS,
  type ClientAction,
  chainAudit,
  isCanonical,
  isClientAction,
  signAudit,
  signerOf,
  verifyAudit,
} from "./audit/chain.ts";
export {
  type AuditStretch,
  addNewer,
  addOlder,
  compareSeen,
  emptyStretch,
  headOf,
  isWhole,
} from "./audit/stretch.ts";
export * from "./audit/wire.ts";
export {
  EnrolmentWire,
  OidcLinkWire,
  OidcProviderWire,
  type OidcStatus,
  OidcStatusWire,
  type OidcTicket,
  OidcTicketWire,
} from "./auth/oidc.ts";
export {
  answerChallenge,
  answerDeletionChallenge,
  answerRecoveryChallenge,
  DELETION_PURPOSE,
  type Derive,
  loginKeyPair,
  type Post,
  recoveryLoginKeyPair,
  type SignInBody,
  type SignInResult,
  signInWithLoginKey,
  signInWithPassphrase,
  signInWithRecoveryKey,
} from "./auth/sign-in.ts";
export * from "./auth/sign-in-wire.ts";
export {
  dayOf,
  daysUntil,
  EXPIRES_FIELD,
  expiryOf,
  isDay,
  utcDayOf,
  utcSecondsOf,
} from "./expiry.ts";
export * from "./export/index.ts";
export {
  AMBIGUOUS,
  DIGITS,
  LOWER,
  MIN_COUNT,
  PASSPHRASE_WORDS,
  PASSWORD_LENGTH,
  type PassphraseOptions,
  type PasswordOptions,
  passphrase,
  passphraseBits,
  password,
  passwordBits,
  type RandomBelow,
  randomBelow,
  type Strength,
  SYMBOLS,
  strengthOf,
  UPPER,
} from "./generator/generator.ts";
export { IMPORT_FORMATS, type ImportFormat } from "./import/formats.ts";
export { migrationBatch } from "./import/google-migration.ts";
export {
  addTotp,
  type CodeCandidate,
  type CodeState,
  codeCandidates,
  codeOf,
  type ImportedCode,
  type VaultLogin,
} from "./import/match-codes.ts";
export { type Columns, csvColumns, parseTableCsv } from "./import/table.ts";
export type {
  FileParser,
  ImportError,
  ImportedEntry,
  ImportResult,
  Parser,
  ZipParser,
} from "./import/types.ts";
export {
  createLeakCheck,
  type FetchRange,
  LEAK_CONCURRENCY,
  type LeakCheck,
  type LeakCounts,
  type LeakError,
} from "./leaks/leak-check.ts";
export { isRangePrefix, parseRange } from "./leaks/range.ts";
export * from "./links/index.ts";
export * from "./membership/index.ts";
export * from "./notifications/index.ts";
export * from "./server/answers.ts";
export * from "./server/wire.ts";
export {
  type Attachment,
  attachFile,
  attachmentField,
  attachmentIds,
  isAttachment,
  MAX_ATTACHMENT_SIZE,
  readAttachment,
  withoutAttachments,
} from "./sync/attachment.ts";
export * from "./sync/attachment-answers.ts";
export {
  REMOVED_ATTACHMENT_SECONDS,
  removeAttachment,
  removedAttachments,
} from "./sync/attachment-history.ts";
export {
  cancelAttachment,
  downloadAttachment,
  type TransferOptions,
  type UploadRefusal,
  uploadAttachment,
} from "./sync/attachment-transfer.ts";
export * from "./sync/attachment-wire.ts";
export { bytes, bytesUpTo, encodeBytes, MAX_FIELD_BYTES } from "./sync/bytes.ts";
export {
  ChangeMark,
  markForChange,
  marksOf,
  mergeMarks,
  secretFieldIds,
  settleMarks,
  withMarks,
} from "./sync/change-marks.ts";
export {
  EntryContent,
  EntryType,
  Field,
  FieldKind,
  HistoryItem,
  mergeContent,
} from "./sync/content.ts";
export {
  type Device,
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
} from "./sync/device.ts";
export {
  type Connection,
  httpServer,
  type LiveEvent,
  parsedRecords,
  watchVault,
} from "./sync/http.ts";
export * from "./sync/log-append-wire.ts";
export {
  memoryServer,
  type PushRefusal,
  type PushResult,
  type SyncServer,
} from "./sync/memory-server.ts";
export { leaving, moveIn, moveOn } from "./sync/move.ts";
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
  sealRecord,
  sealTombstone,
  type VaultKeyring,
} from "./sync/record.ts";
export { refusedByReaders, resaveBy, restoreRefused, writtenByReaders } from "./sync/resave.ts";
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
} from "./sync/share.ts";
export { parseSse, type SseEvent } from "./sync/sse.ts";
export { tickOff } from "./sync/tick-off.ts";
export { purge, purgeVersion, restore, trash } from "./sync/trash.ts";
export { inTurns } from "./sync/turns.ts";
export * from "./sync/wire.ts";
export {
  base32Decode,
  base32Encode,
  parseTotp,
  type TotpError,
  type TotpKey,
  totpCode,
  totpLink,
} from "./totp/otpauth.ts";
