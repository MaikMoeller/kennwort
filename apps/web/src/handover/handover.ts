/**
 * Handing a vault over to a customer (K-605, Übergabe; docs/sicherheitsdesign.md P-27). The
 * installer's device decrypts the vault in the own company, keeps the contents in memory, puts the
 * customer's company on screen (where the installer has an account of the same person, P-27) and
 * there makes a new vault through the normal paths: genesis signed by the installer (P-05), every
 * entry encrypted, signed and bound anew under the new vault's keys (P-09), the customer added as
 * manager after the pinned root of that company confirmed them, and the installer's own role
 * reduced from managing to editing, signed while still a manager (P-06): editing, so he can still
 * keep the entries up to date during maintenance (docs/handwerk.md). From then on the customer decides: removing the
 * installer rotates the key and writes every entry anew under the customer's signature (P-11), and
 * nothing the installer signs can make him a manager again. The server only stores what any new
 * vault brings: ciphertexts, a log, keys.
 */
import type { StoredEntry } from "@kennwort/client/entries/entries.ts";
import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import type { CreateError, Loaded, Vault } from "@kennwort/client/vaults/vaults.ts";
import type { Certificate, MemberView } from "@kennwort/core";
import { idKey } from "@kennwort/core";
import { runImport, type SaveBatch } from "../import/run.ts";
import type { ChangeError } from "../vaults/vault-members.ts";

/**
 * The entries of a vault as new entries for another company: the content as it is, without the
 * marks „Zum Ändern“, which name accounts of the own company (P-11)
 */
export const handoverWrites = (entries: readonly StoredEntry[], vaultIdText: string) =>
  entries
    .filter((entry) => entry.vaultIdText === vaultIdText)
    .map((entry): ImportWrite => {
      const { toChange: _marks, ...content } = entry.content;
      return { kind: "new", content };
    });

/** Who may take a vault over: certified people of the company other than the installer */
export const customers = (people: readonly MemberView[], me: Uint8Array) =>
  people.filter(
    (person): person is MemberView & { certificate: Certificate } =>
      person.status === "certified" &&
      person.certificate !== undefined &&
      person.leftAt == null &&
      idKey(person.accountId) !== idKey(me),
  );

type Changed = { ok: true } | { ok: false; error: ChangeError };

export type HandoverDeps = {
  create: (
    name: string,
  ) => Promise<{ ok: true; value: string } | { ok: false; error: CreateError }>;
  reload: () => Promise<Loaded | undefined>;
  save: (vaultIdText: string) => SaveBatch;
  add: (vault: Vault, customer: Certificate) => Promise<Changed>;
  /** The installer's own role down to editing */
  reduce: (vault: Vault, accountId: Uint8Array) => Promise<Changed>;
};

/** What failed; "gone" and "left": who was chosen is no member any more, before or after the vault was made */
export type HandoverStep = "gone" | "create" | "entries" | "left" | "customer" | "role";
export type HandoverOutcome =
  | { ok: true; value: { vaultIdText: string; written: number } }
  | { ok: false; step: HandoverStep; vaultIdText?: string };

const vaultIn = (loaded: Loaded | undefined, idText: string) =>
  loaded?.vaults.find((vault) => vault.idText === idText);

type Failed = Extract<HandoverOutcome, { ok: false }>;

/** A new vault with the entries in it, still the installer's alone */
const fillVault = async (
  deps: HandoverDeps,
  { vaultName, writes }: HandedOver,
): Promise<{ ok: true; value: string } | Failed> => {
  const made = await deps.create(vaultName);
  if (!made.ok) return { ok: false, step: "create" };
  const vaultIdText = made.value;
  if (!vaultIn(await deps.reload(), vaultIdText)) return { ok: false, step: "create", vaultIdText };
  const written = await runImport(deps.save(vaultIdText), writes, () => {});
  return written.error ? { ok: false, step: "entries", vaultIdText } : made;
};

export type HandedOver = {
  vaultName: string;
  writes: readonly ImportWrite[];
  /** The vault an earlier try made and filled, before it turned out that its customer had left */
  filledIdText?: string | undefined;
};

export const runHandover = async (
  deps: HandoverDeps,
  handover: HandedOver,
  customer: Certificate,
  me: Uint8Array,
): Promise<HandoverOutcome> => {
  const customerIn = (loaded: Loaded | undefined) =>
    customers(loaded?.people ?? [], me).find(
      (p) => idKey(p.accountId) === idKey(customer.accountId),
    )?.certificate;
  // The people as they are now, before anything is made and before each step that gives the vault
  // away: writing takes time, and whoever left can never manage it
  const before = await deps.reload();
  if (before && !customerIn(before)) return { ok: false, step: "gone" };
  const kept = handover.filledIdText;
  // Not known whether the vault of the earlier try is still there: no second one on a guess
  if (kept !== undefined && !before) return { ok: false, step: "customer", vaultIdText: kept };
  const again = kept !== undefined && vaultIn(before, kept) !== undefined;
  const made = again ? { ok: true as const, value: kept } : await fillVault(deps, handover);
  if (!made.ok) return made;
  const vaultIdText = made.value;
  const now = again ? before : await deps.reload();
  const filled = vaultIn(now, vaultIdText);
  if (!filled) return { ok: false, step: "customer", vaultIdText };
  const taker = customerIn(now);
  if (!taker) return { ok: false, step: "left", vaultIdText };
  const manages = again && filled.log.members.get(idKey(taker.accountId))?.role === "manage";
  const added = manages ? { ok: true as const } : await deps.add(filled, taker);
  if (!added.ok)
    return { ok: false, step: added.error === "left" ? "left" : "customer", vaultIdText };
  // The customer is a manager now; the installer's reduced role is signed on the log as it stands
  const after = await deps.reload();
  const withCustomer = vaultIn(after, vaultIdText);
  // Who left meanwhile manages nothing: the installer stays the one who does
  if (withCustomer && !customerIn(after)) return { ok: false, step: "left", vaultIdText };
  const reduced = withCustomer && (await deps.reduce(withCustomer, me));
  if (!reduced?.ok) return { ok: false, step: "role", vaultIdText };
  await deps.reload();
  return { ok: true, value: { vaultIdText, written: handover.writes.length } };
};
