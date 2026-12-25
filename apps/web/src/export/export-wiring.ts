/**
 * What the export page (K-504) gets from the open account: who this account is in the company,
 * the vaults the device opened with their entries' content, and the signed audit event the server
 * has to take first (P-20). Kept out of app.tsx, which only passes it on.
 */
import type { StoredEntry } from "@kennwort/client/entries/entries.ts";
import type { RecoveryApi } from "@kennwort/client/session/recovery-api.ts";
import { encodeBytes, signAudit } from "@kennwort/core";
import { overwritten, randomBytes } from "@kennwort/crypto";
import { m } from "@kennwort/ui";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { download, mayExport } from "./export-download.ts";
import type { ExportPageDeps } from "./export-page.tsx";

/** This account in the company's members list, as the pinned root confirmed it */
export const meOf = (store: VaultStore, session: Session) => {
  const shown = store.shown();
  const id = session.opened()?.accountId;
  if (shown.state !== "ready" || !id) return undefined;
  return shown.people.find((p) => encodeBytes(p.accountId) === encodeBytes(id));
};

/** From the call on: whether this account was locked meanwhile, which overwrites its key (P-03) */
export const lockWatch = (session: Session) => () => {
  const key = session.opened()?.accountKey;
  return () => !key || overwritten(key);
};

/** Signs an export into the audit log (P-20); true once the server took it */
export const signedAudit =
  (
    api: Pick<RecoveryApi, "auditAction">,
    session: Session,
    store: VaultStore,
    action: "export" | "audit-export",
  ) =>
  async (subject: string) => {
    const opened = session.opened();
    const companyId = meOf(store, session)?.certificate?.companyId;
    if (!opened || !companyId) return false;
    const event = {
      companyId: encodeBytes(companyId),
      actor: encodeBytes(opened.accountId),
      action,
      subject,
    };
    const signature = signAudit(opened.keyBlock.ed.secretKey, event);
    // Without the server (offline) there is no entry in the log, and so no export
    return api.auditAction(opened.token, event.action, subject, signature).catch(() => false);
  };

export const exportDeps = (
  api: Pick<RecoveryApi, "auditAction">,
  session: Session,
  store: VaultStore,
  entries: {
    stored: () => StoredEntry[];
    unready: () => string[];
    unread: () => ReadonlyMap<string, number>;
    outdated: () => ReadonlyMap<string, number>;
  },
): ExportPageDeps => ({
  allowed: () => mayExport(meOf(store, session)),
  vaults: () => {
    const shown = store.shown();
    if (shown.state !== "ready") return [];
    return shown.vaults.map((vault) => {
      const own = entries.stored().filter((entry) => entry.vaultIdText === vault.idText);
      return {
        idText: vault.idText,
        name: vault.name ?? m.vaults_unnamed(),
        entries: own.map((entry) => entry.content),
        ids: own.map((entry) => entry.idText),
      };
    });
  },
  unready: entries.unready,
  unread: entries.unread,
  outdated: entries.outdated,
  closed: () => {
    const shown = store.shown();
    return shown.state === "ready" ? shown.refused.length : 0;
  },
  audit: signedAudit(api, session, store, "export"),
  watchLock: lockWatch(session),
  save: (file) => download(file),
  now: () => Date.now(),
  newId: () => encodeBytes(randomBytes(16)),
});
