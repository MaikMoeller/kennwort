/**
 * The entries of every vault this account opened (K-306, P-09, P-21): each vault has its device
 * state in memory; loading pulls and checks every record against the vault's checked log, a change
 * is synced at once as the next version, or not made at all (write-now.ts). Unlocked content lives
 * only in memory. With the offline copy (K-308 part b) every record that passed the checks is kept there as
 * the server sent it, still sealed; a vault opened anew first pulls from the copy, so offline the
 * entries are there, and online the server is checked against what this device saw (E-13, E-15).
 * After someone left (K-307, P-11) every write knows who left and marks what they could read, no
 * write goes out while a rotation is due, and a manager's rotation writes every entry anew.
 * An entry in the trash, and one deleted for good (P-09), is none of `entries`: nothing fills it in,
 * exports it or counts it; the trash shows what `trashed` gives.
 */
import {
  type Connection,
  type Device,
  type EntryRecord,
  emptyDevice,
  httpServer,
  idKey,
  type Pulled,
  type PushRefusal,
  pastExposures,
  pull,
  type Refused,
  type SyncContext,
  type SyncServer,
  sync,
  type Trust,
} from "@kennwort/core";
import { createSignal } from "solid-js";
import { type Writing, writing } from "../session/closing.ts";
import type { Vault } from "../vaults/vaults.ts";
import { withPulled } from "./device-merge.ts";
import { entryFiles } from "./entry-files.ts";
import { entryImport } from "./entry-import.ts";
import { entryLive } from "./entry-live.ts";
import { entryMove } from "./entry-move.ts";
import { entryResave } from "./entry-resave.ts";
import { entryRotation } from "./entry-rotation.ts";
import {
  copyServer,
  createChecks,
  type EntryCopy,
  type Session,
  serversOf,
} from "./entry-servers.ts";
import { gapsOf, holdsUnknown, storedIn } from "./entry-shown.ts";
import { entryTrash, isTrashed } from "./entry-trash.ts";
import { entryWrites } from "./entry-writes.ts";
import { lockedSince, ownAccount } from "./locked.ts";
import { telling } from "./lost-answers.ts";
import { writesNow } from "./write-now.ts";

/** `signal` ends the requests of a write the lock does not wait for any longer */
export type ServerFor = (token: string, vaultId: Uint8Array, signal?: AbortSignal) => SyncServer;

/** The sync server of the app: same origin, the session's token */
export const httpServerFor =
  (send: typeof fetch = fetch): ServerFor =>
  (token, vaultId, signal) => {
    const until: typeof fetch = (input, init) => send(input, { ...init, signal: signal ?? null });
    const connection: Connection = { fetch: signal ? until : send, baseUrl: "", token };
    return httpServer(connection, vaultId);
  };

export type VaultState = {
  vault: Vault;
  device: Device;
  refused: Refused[];
  /** The vault answered this device once, now or in the copy: only then can it be empty (#273) */
  answered: boolean;
  /** Its server was asked for the first time and the answer is not checked yet (#293) */
  loading?: boolean;
};
/**
 * rotation-due: someone left and the vault key is not rotated yet, so nothing is written (P-11).
 * too-large, versions, storage: the server's limits (#181); missing-file: a file the change adds is
 * not on the server (P-29). gone: someone deleted the entry for good or
 * moved it meanwhile, so there is nothing to change
 */
export type SaveError =
  | "locked"
  | "read-only"
  | "unreachable"
  | "not-saved"
  | "rotation-due"
  | "gone"
  | PushRefusal;
/** Told of every record a sync sends, before it does */
export type Sending = (record: EntryRecord) => void;

const contextOf = (session: Session, vault: Vault, trust: Trust): SyncContext | undefined => {
  const opened = session.opened();
  if (!opened) return undefined;
  const now = Math.floor(Date.now() / 1000);
  return {
    author: { id: opened.accountId, edSecretKey: opened.keyBlock.ed.secretKey },
    ring: vault.ring,
    older: vault.older,
    log: vault.log,
    trust: { ...trust, now },
    lastSeen: vault.log.hash,
    now,
    exposures: pastExposures(vault.entries),
  };
};

/** Syncs what a change makes of the vault's device; why not, or what came back */
export type SyncDevice = (
  state: VaultState,
  change: (device: Device) => Device,
  sending?: Sending,
) => Promise<"locked" | "unreachable" | Pulled>;

/** Pulling and syncing one vault under its context as things are now; nothing while locked */
const vaultSync = (deps: {
  trust: () => Trust | undefined;
  session: Session;
  serverOf: ReturnType<typeof serversOf>;
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void;
}) => {
  const { session, serverOf, update } = deps;
  /** The vault's sync context and server as things are now; nothing while locked */
  const openOf = (state: VaultState, write?: Writing) => {
    const trust = deps.trust();
    const ctx = trust && contextOf(session, state.vault, trust);
    const server = ctx && serverOf(state.vault, ctx, undefined, write);
    return ctx && server ? { ctx, server } : undefined;
  };

  /** Pulls a vault anew into its device as it is now; nothing while locked or without an answer */
  const pullNow = async (state: VaultState) => {
    const open = openOf(state);
    const pulled =
      open &&
      (await pull(state.device, open.server, open.ctx, lockedSince(session)).catch(
        () => undefined,
      ));
    if (!pulled) return undefined;
    update(state.vault.idText, (s) => ({
      ...s,
      device: withPulled(s.device, pulled.device),
      refused: pulled.refused,
      answered: true,
    }));
    return pulled;
  };

  /**
   * Syncs what a change makes of the vault's device and keeps what the device then knows. The change
   * itself is never in the vault's state: stored or not, nothing of it waits. A lock meanwhile leaves
   * it two seconds (closing.ts)
   */
  const syncDevice: SyncDevice = async (state, change, sending) => {
    const opened = session.opened();
    if (!opened) return "locked";
    return writing(opened, async (write) => {
      const open = openOf(state, write);
      if (!open) return "locked";
      const server = telling(open.server, sending);
      const synced = await sync(change(state.device), server, open.ctx, write.ended).catch(
        () => undefined,
      );
      if (!synced) return write.ended() ? "locked" : "unreachable";
      update(state.vault.idText, (s) => ({
        ...s,
        device: withPulled(s.device, synced.device),
        answered: true,
      }));
      return synced;
    });
  };
  return { pullNow, syncDevice, serverNow: openOf };
};

/** A vault's state as its load begins: what the device knew of it stays until the answer */
const loadingState = (vault: Vault, before: VaultState | undefined): VaultState => ({
  vault,
  device: before?.device ?? emptyDevice(),
  refused: before?.refused ?? [],
  answered: before?.answered ?? false,
  loading: before?.loading ?? true,
});

export const createEntryStore = (serverFor: ServerFor, onScreen: Session, copy?: EntryCopy) => {
  const session = ownAccount(onScreen);
  const [states, setStates] = createSignal<VaultState[]>([]);
  let trust: Trust | undefined;
  /** Only the newest load writes: an older one that ends later would bring back old vaults */
  let generation = 0;
  const checks = createChecks();
  const serverOf = serversOf(serverFor, session, copy, checks);
  /** Changes one vault's state as it is now, never a copy read before an await */
  // A plain mirror of the signal: Solid 2 hands back the old value until the next flush, and a
  // save or a pull must build on the state as it is right now
  let all: VaultState[] = [];
  const write = (next: VaultState[]) => {
    all = next;
    setStates(next);
  };
  const update = (vaultIdText: string, change: (state: VaultState) => VaultState) =>
    write(all.map((s) => (s.vault.idText === vaultIdText ? change(s) : s)));
  const current = (vaultIdText: string) => all.find((s) => s.vault.idText === vaultIdText);

  /** Pulls every vault anew; a vault that does not answer keeps what it had */
  const load = async (vaults: Vault[], checkedBy: Trust) => {
    const mine = ++generation;
    session.hold();
    trust = checkedBy;
    const before = new Map(all.map((s) => [s.vault.idText, s]));
    // Known at once, so a change made while the vaults still pull has a vault to go to
    write(vaults.map((vault) => loadingState(vault, before.get(vault.idText))));
    await Promise.all(
      vaults.map(async (vault) => {
        if (copy && !before.has(vault.idText))
          await pullFrom(vault, checkedBy, mine, () => copyServer(copy, vault.idText));
        await pullFrom(vault, checkedBy, mine, (ctx, pulling) => serverOf(vault, ctx, pulling));
        if (mine === generation) update(vault.idText, (s) => ({ ...s, loading: false }));
      }),
    );
  };

  /** One pull of a vault; what refuses is what this pull refused, from the copy or the server */
  const pullFrom = async (
    vault: Vault,
    checkedBy: Trust,
    mine: number,
    source: (ctx: SyncContext, pulling: { ended: Promise<void> }) => SyncServer | undefined,
  ) => {
    const { promise: ended, resolve: end } = Promise.withResolvers<void>();
    const ctx = contextOf(session, vault, checkedBy);
    const server = ctx && source(ctx, { ended });
    const start = current(vault.idText)?.device;
    if (!ctx || !server || !start) return;
    const run = (from: SyncServer) => pull(start, from, ctx, lockedSince(session));
    const pulled = await checks.during(server, run, { ended, end });
    if (!pulled || mine !== generation) return;
    update(vault.idText, (s) => ({
      ...s,
      device: withPulled(s.device, pulled.device),
      refused: pulled.refused,
      answered: true,
    }));
  };

  const { pullNow, syncDevice, serverNow } = vaultSync({
    trust: () => trust,
    session,
    serverOf,
    update,
  });

  const writes = writesNow({ current, ready: () => trust !== undefined, syncDevice });
  const { writeNow, writeEntry } = writes;
  const trash = entryTrash({ ...writes, serverNow, states: () => all });

  /**
   * Pulls one vault anew and gives what the device then knows of the entry: a revoke starts from
   * the newest version, not from a key an older pull left (review of K-305 part 6b). Nothing when
   * the server does not answer or the device refused the entry (rolled back, missing).
   */
  const refresh = async (vaultIdText: string, entryId: Uint8Array) => {
    const state = current(vaultIdText);
    const pulled = state && (await pullNow(state));
    if (!pulled) return undefined;
    if (pulled.refused.some((r) => idKey(r.entryId) === idKey(entryId))) return undefined;
    return current(vaultIdText)?.device.known.get(idKey(entryId));
  };

  const entries = () => storedIn(states(), (content) => !isTrashed(content));
  /** What lies in the trash of the vaults, until a tombstone ends it: a wrong clock hides nothing */
  const trashed = () => storedIn(states(), isTrashed);
  const incomplete = () => states().some(holdsUnknown);
  const refused = () => states().flatMap((s) => s.refused);
  return {
    load,
    ...trash,
    trashed,
    refresh,
    ...entryWrites(writeEntry, current, (state) => serverNow(state)?.server),
    ...entryFiles(writeEntry),
    ...entryImport(writeNow),
    ...entryRotation({ current, states, pullNow, syncDevice }),
    ...entryResave({ current, pullNow, syncDevice, serverNow }),
    ...entryLive({ states: () => all, current, pullNow }),
    ...entryMove({ writeNow, current, pullNow }),
    entries,
    incomplete,
    gaps: gapsOf(states),
    refused,
  };
};

export type EntryStore = ReturnType<typeof createEntryStore>;
