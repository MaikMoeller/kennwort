/**
 * What the page „Protokoll“ (#184) gets from the open account: the log from the server, the people
 * and vaults this device checked, the head it remembers in the sealed account state (P-20) and the
 * signed entry an export has to leave first.
 */
import type { AuditApi } from "@kennwort/client/session/audit-api.ts";
import type { RecoveryApi } from "@kennwort/client/session/recovery-api.ts";
import type { StateDeps } from "@kennwort/client/session/state-sync.ts";
import {
  type AuditSeen,
  acceptAuditHead,
  encodeBytes,
  forkedAuditHead,
  laterAuditSeen,
  sameAuditSeen,
} from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { m } from "@kennwort/ui";
import { untrack } from "solid-js";
import { download } from "../export/export-download.ts";
import { lockWatch, meOf, signedAudit } from "../export/export-wiring.ts";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { peopleOf } from "../vaults/vault-views.ts";
import { AuditPage, type AuditPageDeps } from "./audit-page.tsx";
import { headToKeep } from "./audit-remember.ts";

type Wiring = { api: AuditApi & StateDeps & Pick<RecoveryApi, "auditAction">; session: Session };

const sameAccount = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  a === b || (a !== undefined && b !== undefined && encodeBytes(a) === encodeBytes(b));

export const auditDeps = (
  { api, session }: Wiring,
  store: VaultStore,
  allowed: () => boolean,
): AuditPageDeps => {
  // The page belongs to the account it was opened with: what it still does after a switch to
  // another company must neither read nor write that one
  const owner = untrack(session.opened)?.accountId;
  const mine = () => {
    const opened = session.opened();
    return opened && sameAccount(opened.accountId, owner) ? opened : undefined;
  };
  return {
    allowed,
    open: store.reload,
    companyId: () => {
      const companyId = meOf(store, session)?.certificate?.companyId;
      return companyId && encodeBytes(companyId);
    },
    me: () => {
      const accountId = mine()?.accountId;
      return accountId && encodeBytes(accountId);
    },
    people: () => peopleOf(store),
    vaults: () => {
      const shown = store.shown();
      if (shown.state !== "ready") return [];
      return shown.vaults.map((v) => ({ id: v.idText, name: v.name ?? m.vaults_unnamed() }));
    },
    vaultName: store.nameOf,
    page: async (place) => {
      const token = mine()?.token;
      return token ? api.auditPage(token, place) : undefined;
    },
    seen: () => mine()?.state.auditSeen,
    remember: async (stretch, seen) => {
      if (!mine()) return undefined;
      const found: { other?: AuditSeen | undefined } = {};
      // Compared with the state as the server holds it now, merged with this device's, at every try
      await session.updateState(api, (state) => {
        const { keep, other } = headToKeep(stretch, seen, state.auditSeen);
        found.other = other;
        // Another head stays on this device too, whatever state the server serves next
        return other ? state : keep && { ...state, auditSeen: keep };
      });
      return found.other;
    },
    reportMismatch: async (seen, forked) => {
      if (!mine()) return undefined;
      const saved = await session.updateState(api, (state) => {
        const auditSeen = laterAuditSeen(state.auditSeen, forked ? forkedAuditHead(seen) : seen);
        return auditSeen && { ...state, auditSeen };
      });
      return saved.ok ? saved.value.auditSeen : undefined;
    },
    accept: async (seen, head) => {
      if (!mine()) return { state: "failed" };
      const found: { now?: AuditSeen | undefined; changed: boolean } = { changed: false };
      const saved = await session.updateState(api, (state) => {
        found.now = state.auditSeen;
        found.changed = !sameAuditSeen(state.auditSeen, seen);
        return found.changed
          ? state
          : { ...state, auditSeen: acceptAuditHead(state.auditSeen, head) };
      });
      if (!saved.ok) return { state: "failed" };
      return found.changed
        ? { state: "changed", seen: found.now }
        : { state: "accepted", seen: acceptAuditHead(seen, head) };
    },
    watchLock: lockWatch(session),
    sign: signedAudit(api, session, store, "audit-export"),
    save: (file) => download(file),
    now: () => Date.now(),
    newId: () => encodeBytes(randomBytes(16)),
  };
};

/** Einstellungen → „Protokoll“: a part of its own (parts/parts.ts), with what it is wired to */
export const AuditSection = (props: Wiring & { store: VaultStore; allowed: () => boolean }) => (
  <AuditPage deps={auditDeps(props, props.store, () => props.allowed())} />
);
