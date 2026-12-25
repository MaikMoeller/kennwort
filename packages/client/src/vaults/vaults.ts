/**
 * The vaults of this account (K-305, P-05, P-06), without any interface: load each vault's log,
 * check it with verifyLog under the pinned root and the certificates it confirms, open the vault
 * key only as the log binds it, read the name sealed with it, and remember how far each log
 * reached in the account state, so a shorter or rewritten log later is an attack (E-07). The keys
 * of earlier epochs open only to read what a rotation has not re-encrypted yet (P-11). The name is
 * the one the log binds (issue #177); a vault counts as deleted only by a manager's signed entry.
 */
import {
  type AccountState,
  boundName,
  bytes,
  type Certificate,
  certificateOf,
  checkMembers,
  createVault,
  derivedPersonalVault,
  earlierRoots,
  encodeBytes,
  idKey,
  isMember,
  type Keyring,
  type LogEntry,
  type LogState,
  type MemberView,
  openRings,
  remember,
  renameVault,
  type Trust,
  trustedRoot,
  type VaultRole,
  verifyLog,
  withEarlierCertificates,
} from "@kennwort/core";
import { overwritten } from "@kennwort/crypto";
import { rememberCertificates } from "../root/certificates.ts";
import type { MembersApi } from "../session/members-api.ts";
import type { OpenAccount, Opened, UpdateState } from "../session/open-account.ts";
import type { StateDeps } from "../session/state-sync.ts";
import type { Appended, ListedVault, VaultApi } from "../session/vaults-api.ts";

export type VaultDeps = VaultApi & Pick<MembersApi, "company" | "members"> & StateDeps;

export type Vault = {
  idText: string;
  /** undefined until a manager named it under the current key */
  name: string | undefined;
  role: VaultRole;
  /** The key of the log's current epoch: every version is written under it */
  ring: Keyring;
  /** Keys of earlier epochs, to read versions a rotation has not re-encrypted yet (P-11) */
  older: Keyring[];
  log: LogState;
  /** The checked log itself: who left and when, for the change marks and the exit report */
  entries: LogEntry[];
};
/** A vault this client does not trust: shown as such, never opened */
export type Refused = { idText: string; error: string };
/** A vault a manager deleted, by the checked log that ends with the deletion: forgotten, not opened */
export type Gone = { idText: string; log: LogState; entries: LogEntry[] };
/** People of the company as the pinned root confirms them, for names and to add to a vault */
export type Loaded = {
  vaults: Vault[];
  refused: Refused[];
  /** Deleted while this account was a member: the server serves only their log any more */
  deleted: Gone[];
  people: MemberView[];
  /** The pinned root and the certificates it confirmed: what entries are checked against (P-09) */
  trust: Trust;
  /**
   * Accounts that left the company, hex as the log keys them, by the server's word: a manager's
   * client removes them from its vaults and rotates the keys (dueExits, P-11)
   */
  left: ReadonlySet<string>;
};

const seconds = () => Math.floor(Date.now() / 1000);

type Checked = { trust: Trust; people: MemberView[] };

/**
 * The pinned root and every certificate it confirms, the newest remembered (P-07); nothing at all
 * if the root does not match
 */
export const trustOf = async (
  api: VaultDeps,
  opened: Opened,
  updateState: UpdateState,
): Promise<Checked | undefined> => {
  const [company, members] = await Promise.all([
    api.company(opened.token),
    api.members(opened.token),
  ]);
  if (!company || !members) return undefined;
  const root = trustedRoot(opened.state.rootFingerprint, company.rootPublicKey);
  if (!root) return undefined;
  const retired = opened.state.retiredRoots;
  const seen = opened.state.certificates;
  const people = withEarlierCertificates(
    checkMembers(root, members, seen, retired),
    members,
    earlierRoots(root, company.id, company.rootChanges),
    seen,
  );
  await rememberCertificates(api, opened, updateState, root, people);
  const certificates = new Map<string, Certificate>();
  // Earlier certificates of accounts that renewed their keys: what their old keys signed (P-12)
  const history = new Map<string, Certificate[]>();
  for (const view of people) {
    // A replaced root's certificate of someone who left before the change: for the logs it signed
    if ((view.status === "certified" || view.status === "former") && view.certificate)
      certificates.set(idKey(view.accountId), view.certificate);
    if (view.previous?.length) history.set(idKey(view.accountId), view.previous);
  }
  const trust = { rootPublicKey: root, certificates, history, retired, now: seconds() };
  return { trust, people };
};

const openOne = async (
  api: VaultDeps,
  opened: Opened,
  trust: Trust,
  listed: ListedVault,
): Promise<Vault | Refused | Gone> => {
  const idText = encodeBytes(listed.id);
  const [entries, keys] = await Promise.all([
    api.vaultLog(opened.token, listed.id),
    listed.deleted ? undefined : api.vaultKeys(opened.token, listed.id),
  ]);
  if (!entries) return { idText, error: "unreachable" };
  const checked = verifyLog(listed.id, entries, trust, opened.state.logs[idText]);
  if (!checked.ok) return { idText, error: checked.error };
  const log = checked.value;
  // Deleted only by a manager's signed entry, never by the server's word (issue #177)
  if (log.deleted) return { idText, log, entries };
  if (listed.deleted) return { idText, error: "not-deleted" };
  if (!keys) return { idText, error: "unreachable" };
  const wrapped = keys.find((key) => key.epoch === log.epoch)?.wrapped;
  const member = log.members.get(idKey(opened.accountId));
  if (!wrapped || !member) return { idText, error: "no-key" };
  // A server that still lists the vault after this account's access ran out gets no opening
  if (!isMember(log, opened.accountId, seconds())) return { idText, error: "expired" };
  const rings = openRings(opened.keyBlock, opened.accountId, log, listed.id, keys);
  if (!rings.ok) return { idText, error: rings.error };
  const ring = rings.value.current;
  // The name the log binds, under the key of its own epoch: a rotation seals it anew, and until
  // then the older key, which every member left holds, still reads it. Another name than the
  // bound one is an earlier one played back
  const name = boundName(log, [ring, ...rings.value.older], listed);
  if (!name.ok) return { idText, error: name.error };
  return {
    idText,
    name: name.value,
    role: member.role,
    ring,
    older: rings.value.older,
    log,
    entries,
  };
};

/** The logs that reached further than the account state remembers, written back in one go */
const rememberLogs = (vaults: (Vault | Gone)[]) => (state: AccountState) => {
  const logs = { ...state.logs };
  let changed = false;
  for (const vault of vaults) {
    const known = logs[vault.idText];
    if (known && known.seq >= vault.log.seq) continue;
    logs[vault.idText] = remember(vault.log);
    changed = true;
  }
  return changed ? { ...state, logs } : undefined;
};

export const loadVaults = async (
  api: VaultDeps,
  session: OpenAccount,
): Promise<{ ok: true; value: Loaded } | { ok: false; error: "unreachable" | "untrusted" }> => {
  const opened = session.opened();
  if (!opened) return { ok: false, error: "unreachable" };
  const [listed, checked] = await Promise.all([
    api.vaults(opened.token),
    trustOf(api, opened, session.updateState),
  ]);
  if (!listed) return { ok: false, error: "unreachable" };
  if (!checked) return { ok: false, error: "untrusted" };
  const { trust, people } = checked;
  const open = (list: ListedVault[]) =>
    Promise.all(list.map((one) => openOne(api, opened, trust, one)));
  const first = await open(listed);
  // The list comes before the logs: a rename in between looks like an earlier name played back.
  // Asked once more, an honest server serves name and log together; a lying one stays refused
  const raced = first.some((r) => "error" in r && r.error === "name-rollback");
  const again = raced ? await api.vaults(opened.token) : undefined;
  const results = again ? await open(again) : first;
  const vaults = results.filter((r): r is Vault => "ring" in r);
  const refused = results.filter((r): r is Refused => "error" in r);
  const deleted = results.filter((r): r is Gone => !("ring" in r) && !("error" in r));
  const seen = [...vaults, ...deleted];
  if (seen.some((v) => (opened.state.logs[v.idText]?.seq ?? -1) < v.log.seq))
    await session.updateState(api, rememberLogs(seen));
  // Never this account itself: a server that calls it gone would have it sign its own removal
  const me = idKey(opened.accountId);
  const left = new Set(
    people
      .filter((p) => p.leftAt != null)
      .map((p) => idKey(p.accountId))
      .filter((key) => key !== me),
  );
  return { ok: true, value: { vaults, refused, deleted, people, trust, left } };
};

/** limit: the company or the account has as many vaults as the server allows (#181) */
export type CreateError = "uncertified" | "unreachable" | "refused" | "exists" | "limit" | "locked";

/**
 * The personal vault's ID, derived from the account key: every device of the account picks the same
 * one, so two devices opening an empty account at once make one personal vault, not two. After the
 * account renewed its AK (P-12) the state keeps the ID the first AK gave.
 */
export const personalVaultId = (opened: Opened) => {
  const kept = bytes(16).safeParse(opened.state.personalVault ?? "");
  return kept.success ? kept.data : derivedPersonalVault(opened.accountKey, opened.accountId);
};

const appendedError = (appended: Exclude<Appended, "ok">): CreateError =>
  appended === "unreachable" ? "unreachable" : appended === "stale" ? "exists" : "refused";

/**
 * A new vault with this account as its manager, named under its key by a second signed entry
 * (P-05, issue #177). The personal vault may be taken already by another device of the account:
 * then its genesis decides, and only the first one counts ("exists" for the other).
 */
export const newVault = async (
  api: VaultDeps,
  session: OpenAccount,
  name: string,
  personal = false,
): Promise<{ ok: true; value: string } | { ok: false; error: CreateError }> => {
  const opened = session.opened();
  if (!opened) return { ok: false, error: "unreachable" };
  const checked = await trustOf(api, opened, session.updateState);
  // Locked meanwhile (P-03): the personal vault's ID would come from the overwritten AK
  if (overwritten(opened.accountKey)) return { ok: false, error: "locked" };
  const me = checked && certificateOf(checked.trust, opened.accountId);
  if (!me) return { ok: false, error: "uncertified" };
  const signer = { accountId: opened.accountId, edSecretKey: opened.keyBlock.ed.secretKey };
  const pick = personal ? () => personalVaultId(opened) : undefined;
  const made = createVault(signer, me, seconds(), pick);
  const { token } = opened;
  const created = await api.newVault(token, made.ring.vaultId);
  if (created === "limit") return { ok: false, error: "limit" };
  if (created === "failed" || (created === "taken" && !personal))
    return { ok: false, error: created === "taken" ? "refused" : "unreachable" };
  const appended = await api.appendLog(token, made.genesis, made.wrappedKey);
  if (appended !== "ok") return { ok: false, error: appendedError(appended) };
  const log = verifyLog(made.ring.vaultId, [made.genesis], checked.trust);
  if (!log.ok) return { ok: false, error: "refused" };
  const named = renameVault(signer, log.value, made.ring, name, log.value.time);
  const bound = await api.appendLog(token, named.entry, undefined, undefined, named.name);
  if (bound !== "ok") return { ok: false, error: "unreachable" };
  return { ok: true, value: encodeBytes(made.ring.vaultId) };
};
