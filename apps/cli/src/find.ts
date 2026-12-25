/**
 * Finding vaults, entries and fields for `search`, `get` and `run` (K-606), on the entries as the client shows
 * them (packages/client, entries.ts). The search looks only at titles, usernames and addresses:
 * a terminal keeps what it printed in its scrollback, and the query lands in the shell's history,
 * so neither secrets nor notes take part, not even the notes the app's own search reads. `get`
 * takes an entry only by its ID or its whole title and never guesses from a part.
 */
import type { ShownEntry, ShownField } from "@kennwort/client/entries/entries.ts";
import { folded } from "@kennwort/client/search.ts";
import { isAttachment, totpCode } from "@kennwort/core";
import { isId } from "./id.ts";

/** What the search compares the query with: title, username and every address */
const searched = (entry: ShownEntry) => [
  entry.title,
  entry.username,
  ...entry.fields.filter((f) => f.kind === "url").map((f) => f.value),
];

const byTitle = (a: ShownEntry, b: ShownEntry) => a.title.localeCompare(b.title);

export const searchEntries = (entries: readonly ShownEntry[], query: string) => {
  const needle = folded(query.trim());
  return entries
    .filter((entry) => searched(entry).some((text) => folded(text).includes(needle)))
    .sort(byTitle);
};

export type Found =
  | { ok: true; value: ShownEntry }
  | { ok: false; error: "not-found" | "no-such-entry-id" }
  | { ok: false; error: "ambiguous"; candidates: ShownEntry[] };

/**
 * The entry with this ID or, unless the text is written like an ID (id.ts), the one whose whole
 * title it is; two such are named, not picked
 */
export const findEntry = (entries: readonly ShownEntry[], ref: string): Found => {
  const byId = entries.find((entry) => entry.id === ref);
  if (byId) return { ok: true, value: byId };
  if (isId(ref)) return { ok: false, error: "no-such-entry-id" };
  const wanted = folded(ref.trim());
  const named = entries.filter((entry) => folded(entry.title) === wanted);
  const [only] = named;
  if (named.length === 1 && only) return { ok: true, value: only };
  return named.length === 0
    ? { ok: false, error: "not-found" }
    : { ok: false, error: "ambiguous", candidates: named };
};

export type FoundVault =
  | { ok: true; value: string }
  | { ok: false; error: "vault-not-found" | "no-such-vault-id" }
  | { ok: false; error: "vault-ambiguous"; candidates: string[] };

/**
 * The vault a reference of `run` means, by its ID or, unless the text is written like an ID
 * (id.ts), by its whole name; two of the name are not picked from
 */
export const findVault = (
  names: ReadonlyMap<string, string | undefined>,
  ref: string,
): FoundVault => {
  if (names.has(ref)) return { ok: true, value: ref };
  if (isId(ref)) return { ok: false, error: "no-such-vault-id" };
  const wanted = folded(ref.trim());
  const named = [...names].filter(([, name]) => name !== undefined && folded(name) === wanted);
  const [only, ...others] = named.map(([id]) => id);
  if (only === undefined) return { ok: false, error: "vault-not-found" };
  return others.length === 0
    ? { ok: true, value: only }
    : { ok: false, error: "vault-ambiguous", candidates: [only, ...others] };
};

export type Picked =
  | { ok: true; value: ShownField }
  | { ok: false; error: "no-field" | "ambiguous-field"; fields: string[] };

const noField = (fields: readonly ShownField[]): Picked => ({
  ok: false,
  error: "no-field",
  fields: fields.map((f) => f.id),
});

/**
 * The field named by its ID or label; without a name the password, else the first secret field.
 * The error names the fields there are by their IDs, never a value. An attached file is none of them:
 * its field holds the file's key (P-29).
 */
export const pickField = (entry: ShownEntry, ref: string | undefined): Picked => {
  const wanted = ref === undefined ? undefined : folded(ref.trim());
  const fields = entry.fields.filter((f) => !isAttachment(f));
  const field =
    wanted === undefined
      ? (fields.find((f) => f.id === "password") ?? fields.find((f) => f.kind === "secret"))
      : (fields.find((f) => f.id === ref) ?? fields.find((f) => folded(f.label) === wanted));
  return field ? { ok: true, value: field } : noField(fields);
};

/** The one field with this ID, else with this label, for `run`: two such are named, not picked from */
export const pickOnly = (entry: ShownEntry, ref: string): Picked => {
  const wanted = folded(ref.trim());
  const fields = entry.fields.filter((f) => !isAttachment(f));
  const byId = fields.filter((f) => f.id === ref);
  const found = byId.length > 0 ? byId : fields.filter((f) => folded(f.label) === wanted);
  const [only, ...others] = found;
  if (!only) return noField(fields);
  return others.length === 0
    ? { ok: true, value: only }
    : { ok: false, error: "ambiguous-field", fields: found.map((f) => f.id) };
};

/** The field's value to print; for a TOTP field the code of now, never the key */
export const readField = (
  field: ShownField,
  nowMs: number,
): { ok: true; value: string } | { ok: false; error: "empty-field" | "invalid-totp" } => {
  if (field.value === "") return { ok: false, error: "empty-field" };
  if (field.kind !== "totp") return { ok: true, value: field.value };
  const code = totpCode(field.value, nowMs);
  return code.ok ? { ok: true, value: code.value.code } : { ok: false, error: "invalid-totp" };
};
