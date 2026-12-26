/** Where the entry store pulls a vault from: its server, with this device's offline copy behind it */
import {
  type EntryRecord,
  encodeBytes,
  recordOpener,
  type SyncContext,
  type SyncServer,
} from "@kennwort/core";
import type { Writing } from "../session/closing.ts";
import type { OpenAccount } from "../session/open-account.ts";
import type { Vault } from "../vaults/vaults.ts";
import type { ServerFor } from "./entry-store.ts";
import { lockedSince } from "./locked.ts";

/**
 * What the store uses of an offline copy: the web app's (apps/web/src/offline/local-copy.ts) keeps
 * it in IndexedDB; the extension, which may keep nothing on the disk, passes none
 */
export type EntryCopy = {
  records: (vaultIdText: string) => Promise<EntryRecord[]>;
  /** Whether the vault's server ever answered this copy, be it with no record at all */
  answered: (vaultIdText: string) => Promise<boolean>;
  /** Keeps records of this account; nothing once the copy holds another one's */
  keepRecords: (
    accountIdText: string,
    vaultIdText: string,
    records: EntryRecord[],
    check: (record: EntryRecord) => boolean,
  ) => Promise<unknown>;
};

/** What the store needs of the open account */
export type Session = Pick<OpenAccount, "opened">;

/**
 * The copy as a server to pull from: the same checks as for the real one, and no writes. It does
 * not answer for a vault it never heard of
 */
export const copyServer = (copy: EntryCopy, vaultIdText: string): SyncServer => ({
  pull: async () => {
    if (await copy.answered(vaultIdText)) return copy.records(vaultIdText);
    throw new Error("the offline copy does not know the vault"); // i18n-ignore: never shown
  },
  push: async () => {
    throw new Error("the offline copy takes no writes"); // i18n-ignore: never shown
  },
});

/**
 * The server with the copy behind it: every record it pulls and every record it took is offered to
 * the copy, which keeps it only if it opens under the vault's checked log (P-09)
 */
const keeping = (
  server: SyncServer,
  keep: Record<"pulled" | "pushed", (records: EntryRecord[]) => unknown>,
): SyncServer => ({
  ...(server.versions && { versions: server.versions }),
  ...(server.history && { history: server.history }),
  ...(server.ages && { ages: server.ages }),
  pull: async () => {
    const records = await server.pull();
    keep.pulled(records);
    return records;
  },
  push: async (record, attachments) => {
    const result = await server.push(record, attachments);
    if (result.ok) keep.pushed([record]);
    return result;
  },
});

/** A write's server: once the write has to end it takes nothing more */
const until = (server: SyncServer, { ended }: Writing): SyncServer => ({
  ...server,
  push: async (record, attachments) => {
    if (ended()) throw new Error("locked"); // i18n-ignore: never shown
    return server.push(record, attachments);
  },
});

/** One pull: `ended` once it is over, whatever came of it */
type Pulling = { ended: Promise<unknown> };

/**
 * The pulls whose records are being checked now. What can wait comes after them, but never after a
 * vault whose server has not answered yet: that may take forever (#293)
 */
export const createChecks = () => {
  const running = new Set<Promise<unknown>>();
  return {
    /** Runs a pull of the server, undefined if it fails; it counts from the answer until its end */
    during: <T>(
      server: SyncServer,
      run: (server: SyncServer) => Promise<T>,
      { ended, end }: Pulling & { end: () => void },
    ) =>
      run({
        ...server,
        pull: async () => {
          const records = await server.pull();
          running.add(ended);
          void ended.then(() => running.delete(ended));
          return records;
        },
      })
        .catch(() => undefined)
        .finally(end),
    over: async () => {
      while (running.size > 0) await Promise.all(running);
    },
  };
};

/**
 * The vault's server for one operation under ctx; offline the token is empty and it fails. What the
 * copy keeps of it belongs to the account that is open now, whichever one is by then (P-22)
 */
export const serversOf =
  (
    serverFor: ServerFor,
    session: Session,
    copy: EntryCopy | undefined,
    checks: Pick<ReturnType<typeof createChecks>, "over">,
  ) =>
  (
    vault: Vault,
    ctx: SyncContext,
    pulling: Pulling = { ended: Promise.resolve() },
    write?: Writing,
  ) => {
    const opened = session.opened();
    if (!opened) return undefined;
    const online = serverFor(opened.token, vault.ring.vaultId, write?.signal);
    const server = write ? until(online, write) : online;
    if (!copy) return server;
    const open = recordOpener(ctx.log, ctx.trust);
    // Under the key of the record's own epoch: one a rotation has not re-encrypted yet stays too
    const check = (record: EntryRecord) => {
      const ring = [ctx.ring, ...(ctx.older ?? [])].find((r) => r.epoch === record.epoch);
      return ring !== undefined && open(record, ring, 0).ok;
    };
    // A lock ends the check of what was pulled, and nothing of it is kept: the next load brings it
    // again
    const locked = lockedSince(session);
    const unlessLocked = (record: EntryRecord) => {
      if (locked()) throw new Error("locked"); // i18n-ignore: never shown
      return check(record);
    };
    const owner = encodeBytes(opened.accountId);
    const keep = (passes: typeof check, records: EntryRecord[]) =>
      copy.keepRecords(owner, vault.idText, records, passes).catch(() => undefined);
    return keeping(server, {
      // Checking for the copy in between would hold up what the person waits for
      pulled: (records) => pulling.ended.then(checks.over).then(() => keep(unlessLocked, records)),
      pushed: (records) => keep(check, records),
    });
  };
