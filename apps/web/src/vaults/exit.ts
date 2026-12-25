/**
 * Leaving a vault (K-307 part b, P-11), without any interface: a manager's client signs the entries
 * the person wrote last anew, then `remove` for each person and `rotate` right after, with the new vault key wrapped to every member the log
 * still names (rotateVaultKey); then it writes every entry again under the new key, marked "to
 * change" for what the person could read, and makes the entries' shares again under their new
 * entry keys, as a revoke does (P-10). After unlock it catches up on what its vaults still owe:
 * people who left the company, and a removal the server kept without its rotation (dueExits).
 */

import type { Rotated } from "@kennwort/client/entries/entry-rotation.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import type { ShareApi } from "@kennwort/client/session/shares-api.ts";
import type { Loaded, Vault, VaultDeps } from "@kennwort/client/vaults/vaults.ts";
import {
  dueExits,
  type Exposure,
  encodeBytes,
  genuineShares,
  idKey,
  type Keyring,
  type LogEntry,
  pastExposures,
  removeMember,
  renameVault,
  reshare,
  rotateVaultKey,
  type Trust,
  type VaultRole,
  verifyLog,
  type WrappedKey,
} from "@kennwort/core";
import type { Session } from "../session/session.ts";
import { changeRole, type DemoteStores, mayEdit } from "./demote.ts";
import { catchUpRenewals } from "./renewals.ts";
import { type ChangeError, fromIdKey } from "./vault-members.ts";

export type ExitDeps = { api: VaultDeps & ShareApi; session: Session };

/** What leaving needs of the app's stores: the vaults loaded anew, the entries written anew */
export type ExitStores = {
  /** Loads the vaults and their entries anew; undefined when that failed */
  reload: () => Promise<Loaded | undefined>;
  rotate: (
    vaultIdText: string,
    exposure: Exposure | undefined,
  ) => Promise<{ ok: true; value: Rotated } | { ok: false; error: SaveError }>;
  /** Whether the vault still has entries from before its current epoch */
  behind: (vaultIdText: string) => boolean;
  /** Whether the device refused an entry as written by someone reduced to reading (demote.ts) */
  restorable: (vaultIdText: string) => boolean;
} & DemoteStores;

export type ExitError = ChangeError | SaveError | "not-member" | "uncertified-member";
type Done = { ok: true } | { ok: false; error: ExitError };

/** Signed times never go back (P-06): at least the newest entry's time */
const timeFor = (vault: Vault) => Math.max(Math.floor(Date.now() / 1000), vault.log.time);

type Signer = { accountId: Uint8Array; edSecretKey: Uint8Array };
type Exit = { entries: LogEntry[]; wrappedKeys: WrappedKey[]; ring: Keyring };

/**
 * The entries that take these people out and rotate the key: each removal checked against the log
 * as it then stands, the rotation for the members after the last one
 */
const exitEntries = (
  signer: Signer,
  vault: Vault,
  trust: Trust,
  remove: readonly Uint8Array[],
): { ok: true; value: Exit } | { ok: false; error: "not-member" | "uncertified-member" } => {
  const time = timeFor(vault);
  const now = { ...trust, now: time };
  const vaultId = vault.ring.vaultId;
  let log = vault.entries;
  let state = vault.log;
  for (const accountId of remove) {
    const entry = removeMember(signer, state, vaultId, accountId, time);
    const checked = verifyLog(vaultId, [...log, entry], now);
    if (!checked.ok) return { ok: false, error: "not-member" };
    log = [...log, entry];
    state = checked.value;
  }
  const rotation = rotateVaultKey(signer, state, vaultId, now, time);
  if (!rotation.ok) return rotation;
  const entries = [...log.slice(vault.entries.length), rotation.value.entry];
  const { wrappedKeys, ring } = rotation.value;
  return { ok: true, value: { entries, wrappedKeys, ring } };
};

const authorOf = (session: Session) => {
  const opened = session.opened();
  return opened
    ? {
        token: opened.token,
        signer: { accountId: opened.accountId, edSecretKey: opened.keyBlock.ed.secretKey },
        author: { id: opened.accountId, edSecretKey: opened.keyBlock.ed.secretKey },
      }
    : undefined;
};

/**
 * The shares of every entry the rotation wrote anew, made again under its new entry key: only those
 * genuine under the key of the version it replaced, signed by someone who still edits the vault,
 * and to nobody who left the vault or the company. An entry someone wrote in between keeps its
 * shares as they are.
 */
const shareAgain = async (deps: ExitDeps, loaded: Loaded, vault: Vault, rotated: Rotated) => {
  const me = authorOf(deps.session);
  if (!me) return;
  const now = { ...loaded.trust, now: Math.floor(Date.now() / 1000) };
  // Whoever left the vault, and whoever left the company, which a server may still list shares to
  const gone = new Set([
    ...pastExposures(vault.entries).map((e) => e.account),
    ...[...loaded.left].map((key) => encodeBytes(fromIdKey(key))),
  ]);
  for (const [key, after] of rotated.after) {
    const before = rotated.before.get(key);
    if (!before?.key || !after.key || after.version !== before.version + 1) continue;
    const place = { vaultId: vault.ring.vaultId, entryId: after.entryId };
    const listed = await deps.api.entryShares(me.token, place.vaultId, place.entryId);
    const remaining = genuineShares(
      listed ?? [],
      before.key.entryKey,
      place,
      vault.log,
      now,
    ).filter((share) => !gone.has(encodeBytes(share.recipient)));
    const again = reshare(me.author, after.key.entryKey, remaining, now, now.now);
    await Promise.all(again.map((share) => deps.api.putShare(me.token, share)));
  }
};

/** Writes the vault's entries anew under its current key and makes their shares again */
const rewrite = async (deps: ExitDeps, stores: ExitStores, loaded: Loaded, idText: string) => {
  const vault = loaded.vaults.find((v) => v.idText === idText);
  // The newest exit: the context marks for every other one as well (SyncContext.exposures). After
  // a member only renewed her keys (P-12) there may be none: nobody left, nothing to mark
  const exposure = vault && pastExposures(vault.entries).at(-1);
  if (!vault) return { ok: false, error: "unreachable" } as const;
  const rotated = await stores.rotate(idText, exposure);
  if (!rotated.ok) return rotated;
  await shareAgain(deps, loaded, vault, rotated.value);
  return { ok: true } as const;
};

/**
 * The name sealed anew under the new key and bound by its own entry (issue #177), also for a name
 * from before names were signed; if that fails, the older key still reads the name
 */
const nameAgain = async (
  deps: ExitDeps,
  me: { token: string; signer: Signer },
  vault: Vault,
  trust: Trust,
  exit: Exit,
) => {
  if (vault.name === undefined) return;
  // Checked at the time the exit's entries were signed with (timeFor), as exitEntries does
  const now = exit.entries.at(-1)?.time ?? timeFor(vault);
  // The log as this vault's state knows it, then the exit's entries
  const entries = [...vault.entries.slice(0, vault.log.seq + 1), ...exit.entries];
  const log = verifyLog(vault.ring.vaultId, entries, { ...trust, now });
  if (!log.ok) return;
  const named = renameVault(me.signer, log.value, exit.ring, vault.name, log.value.time);
  await deps.api.appendLog(me.token, named.entry, undefined, undefined, named.name);
};

/**
 * The removals and the rotation, then the entries under the new key. Each log entry goes to the
 * server in turn: a refused one leaves the rest unsent, and a removal without its rotation is
 * caught up later.
 */
const removeAndRewrite = async (
  deps: ExitDeps,
  stores: ExitStores,
  vault: Vault,
  trust: Trust,
  remove: readonly Uint8Array[],
): Promise<Done> => {
  const me = authorOf(deps.session);
  if (!me) return { ok: false, error: "locked" };
  const exit = exitEntries(me.signer, vault, trust, remove);
  if (!exit.ok) return exit;
  for (const entry of exit.value.entries) {
    const keys = entry.action === "rotate" ? exit.value.wrappedKeys : undefined;
    const appended = await deps.api.appendLog(me.token, entry, undefined, keys);
    if (appended !== "ok") return { ok: false, error: appended };
  }
  await nameAgain(deps, me, vault, trust, exit.value);
  const loaded = await stores.reload();
  if (!loaded) return { ok: false, error: "unreachable" };
  return rewrite(deps, stores, loaded, vault.idText);
};

/** Why the entries of whoever leaves could not be signed anew, if that stops or changes the exit */
type Held = "rotation-first" | "unreachable" | "locked";

/**
 * Before the removal: what these people wrote last, signed anew by this device (#320). A device
 * that starts anew afterwards refuses every version of theirs, so without this an exit that breaks
 * off would lose them. rotation-first: a rotation is due, or a limit is reached, and only a
 * rotation writes beyond it. Someone who keeps writing the same entry holds nothing up
 */
const resaveAll = async (
  stores: ExitStores,
  vault: Vault,
  remove: readonly Uint8Array[],
): Promise<Held | undefined> => {
  for (const accountId of remove) {
    if (!mayEdit(vault.log.members.get(idKey(accountId))?.role)) continue;
    const saved = await stores.resave(vault.idText, accountId);
    if (saved.ok) continue;
    const { error } = saved;
    if (error === "unreachable" || error === "locked") return error;
    if (error === "rotation-due" || error === "versions" || error === "storage")
      return "rotation-first";
  }
  return undefined;
};

/**
 * Takes these people out of the vault and rotates its key (P-11); with nobody to remove, only the
 * rotation a removal still owes. Where their entries cannot be signed anew otherwise, a rotation
 * goes first and does it: once at most, and the removal follows whatever became of it. What stops
 * the removal too, the removal says itself; nothing else may keep someone in the vault, such as
 * renewed keys nobody confirmed, which take no new vault key.
 */
export const exitVault = async (
  deps: ExitDeps,
  stores: ExitStores,
  vault: Vault,
  trust: Trust,
  remove: readonly Uint8Array[],
): Promise<Done> => {
  const held = await resaveAll(stores, vault, remove);
  if (!held) return removeAndRewrite(deps, stores, vault, trust, remove);
  if (held !== "rotation-first") return { ok: false, error: held };
  const rotated = await removeAndRewrite(deps, stores, vault, trust, []);
  if (!rotated.ok && (rotated.error === "unreachable" || rotated.error === "locked"))
    return rotated;
  const loaded = await stores.reload();
  const next = loaded?.vaults.find((v) => v.idText === vault.idText);
  if (!loaded || !next) return { ok: false, error: "unreachable" };
  // What they wrote under the first new key; a limit reached again no longer changes anything
  const again = await resaveAll(stores, next, remove);
  if (again === "unreachable" || again === "locked") return { ok: false, error: again };
  return removeAndRewrite(deps, stores, next, loaded.trust, remove);
};

/** The vaults this account manages that owe a removal or a rotation */
export const dueVaults = (loaded: Loaded) =>
  loaded.vaults.filter((v) => v.role === "manage" && dueExits(v.log, loaded.left).rotate);

/**
 * What a manager's client owes after unlock (P-11): every vault it manages that still names
 * someone who left the company, or kept a removal without its rotation, gets both now; one whose
 * rotation left entries in an older epoch (the writing failed, or the server hid them from the
 * rotating device) gets them written anew. Each vault is tried once per log state (`tried`), so a
 * failing exit does not loop through every load; gives the vaults that failed.
 */
export const catchUp = async (
  deps: ExitDeps,
  stores: ExitStores,
  loaded: Loaded,
  tried: Set<string>,
): Promise<{ idText: string; error: ExitError }[]> => {
  const failed: { idText: string; error: ExitError }[] = [];
  // A vault that still names someone's replaced bundle waits for its rekey entry (renewals.ts)
  const ready = loaded.vaults.filter((v) => v.role === "manage" && v.log.superseded.length === 0);
  for (const vault of ready) {
    const due = dueExits(vault.log, loaded.left);
    const attempt = `${vault.idText}:${vault.log.seq}`;
    const behind = stores.behind(vault.idText);
    // A demotion whose last step did not run: written anew once no rotation is due (demote.ts)
    const restore = !vault.log.rotationDue && stores.restorable(vault.idText);
    if ((!due.rotate && !behind && !restore) || tried.has(attempt)) continue;
    tried.add(attempt);
    const done = due.rotate
      ? await exitVault(deps, stores, vault, loaded.trust, due.remove.map(fromIdKey))
      : behind
        ? await rewrite(deps, stores, loaded, vault.idText)
        : await stores.restore(vault.idText);
    if (!done.ok) failed.push({ idText: vault.idText, error: done.error });
  }
  return failed;
};

/**
 * Exits one at a time: a reload in the middle of an exit starts a catch-up, which waits until the
 * exit is done and then sees the vault as the exit left it, instead of writing the same entries
 * at the same time
 */
export const createExits = (deps: ExitDeps, stores: ExitStores) => {
  const tried = new Set<string>();
  let last: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(run: () => Promise<T>) => {
    const next = last.then(run);
    last = next.catch(() => undefined);
    return next;
  };
  return {
    /**
     * Takes the person out, and with them everyone the vault still names who left the company
     * (`left`): the new key must not reach them while their own catch-up is still to come
     */
    remove: (vault: Vault, trust: Trust, accountId: Uint8Array, left: ReadonlySet<string>) => {
      const others = dueExits(vault.log, left).remove.filter((key) => key !== idKey(accountId));
      const remove = [accountId, ...others.map(fromIdKey)];
      return oneAtATime(() => exitVault(deps, stores, vault, trust, remove));
    },
    /** Another role for a member; down to reading with the re-save of their entries (demote.ts) */
    changeRole: (vault: Vault, accountId: Uint8Array, role: VaultRole) =>
      oneAtATime(() => changeRole(deps, stores, vault, accountId, role)),
    /**
     * First the rekey entries of renewed keys (P-12): when the server took any, the vaults load
     * anew, and that load catches up on the rotation they want
     */
    catchUp: (loaded: Loaded) =>
      oneAtATime(async () => {
        if (!(await catchUpRenewals(deps, loaded, tried)))
          return catchUp(deps, stores, loaded, tried);
        await stores.reload();
        return [];
      }),
  };
};

export type Exits = ReturnType<typeof createExits>;
