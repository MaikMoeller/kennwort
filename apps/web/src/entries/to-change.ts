/**
 * „Zum Ändern“ (K-306 part 5): entries whose password is weak or used in more than one entry this
 * account can see; and since K-307 entries whose secrets someone who left could read (their marks
 * travel encrypted in the entry, P-11); and since #193 entries within 30 days of the day they
 * expire, counted from the device's own calendar day. Worked out in memory on the device from the decrypted entries each time they
 * change; no value, hash or mark of it is stored or sent anywhere.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { dayOf, daysUntil } from "@kennwort/core";
import { isWeak } from "./password-check.ts";

/**
 * The fields checked: the types' passwords (login, Wi-Fi) and the SSH key's passphrase. A PIN, a
 * card's check number or an API key is short or fixed by design, so calling it weak would say
 * nothing; own secret fields may be any of these and are left out.
 */
const CHECKED = new Set(["password", "passphrase"]);

/** What the check reads of an entry: its fields, as shown or as stored (an import's preview) */
type WithFields = { fields: readonly { id: string; kind: string; value: string }[] };

export const checkedPasswords = (entry: WithFields): string[] =>
  entry.fields
    .filter((f) => f.kind === "secret" && CHECKED.has(f.id) && f.value !== "")
    .map((f) => f.value);

/** Whether one of the entry's checked passwords is weak (K-501 marks them in an import's preview) */
export const hasWeakPassword = (entry: WithFields) => checkedPasswords(entry).some(isWeak);

/** The same per entry, worked out once: every load of a vault asks again for all entries (#293) */
const weakEntries = new WeakMap<ShownEntry, boolean>();
const isWeakEntry = (entry: ShownEntry) => {
  const weak = weakEntries.get(entry) ?? hasWeakPassword(entry);
  weakEntries.set(entry, weak);
  return weak;
};

/**
 * For every password, the entries it is used in, by ID: an entry shared with this account whose
 * vault it is in as well is there twice and still one
 */
const usersOf = (entries: readonly ShownEntry[]) => {
  const users = new Map<string, Map<string, ShownEntry>>();
  for (const entry of entries)
    for (const value of checkedPasswords(entry))
      users.set(value, (users.get(value) ?? new Map()).set(entry.id, entry));
  return users;
};

/** An entry is listed from this many days before it expires, and is urgent from this many (#193) */
export const EXPIRES_SOON_DAYS = 30;
export const EXPIRES_URGENT_DAYS = 7;

/** Whether the entry expires within 30 days or has expired */
export const expiresSoon = (entry: ShownEntry) =>
  entry.expiresIn !== undefined && entry.expiresIn <= EXPIRES_SOON_DAYS;

/** Whether the entry expires within 7 days or has expired */
export const expiresUrgently = (entry: ShownEntry) =>
  entry.expiresIn !== undefined && entry.expiresIn <= EXPIRES_URGENT_DAYS;

/**
 * The entries with `weak`, `reused` and `expiresIn` set: reused is how many entries share one of
 * its passwords, itself included, or 0 when no other entry does; expiresIn the days from `today`
 * (the device's calendar day, YYYY-MM-DD) to the entry's expiry, if it has one
 */
export const markToChange = (
  entries: readonly ShownEntry[],
  today = dayOf(new Date()),
): ShownEntry[] => {
  const users = usersOf(entries);
  return entries.map((entry) => {
    const values = checkedPasswords(entry);
    const reused = Math.max(0, ...values.map((value) => users.get(value)?.size ?? 0));
    return {
      ...entry,
      weak: isWeakEntry(entry),
      reused: reused > 1 ? reused : 0,
      expiresIn: entry.expires === undefined ? undefined : daysUntil(entry.expires, today),
    };
  });
};

/**
 * Whether an entry belongs under „Zum Ändern“: weak, reused, marked because someone who left
 * could read its secrets (K-307, P-11), or about to expire (#193)
 */
export const toChange = (entry: ShownEntry) =>
  entry.weak || entry.reused > 1 || (entry.marks?.length ?? 0) > 0 || expiresSoon(entry);

/**
 * For each entry, the other entries one of its checked passwords stands in, by title; the passwords
 * are gone through once for all of them, so a list can ask for every row it shows (#273)
 */
export const passwordSharers = (entries: readonly ShownEntry[]) => {
  const users = usersOf(entries);
  return (entry: ShownEntry): ShownEntry[] => {
    const same = new Map(checkedPasswords(entry).flatMap((v) => [...(users.get(v) ?? [])]));
    return [...same.values()]
      .filter((other) => other.id !== entry.id)
      .sort((a, b) => a.title.localeCompare(b.title));
  };
};

/** The other entries of one entry: the note „Zum Ändern“ links them, so each can be changed (issue 199) */
export const sharingPassword = (entry: ShownEntry, entries: readonly ShownEntry[]) =>
  passwordSharers(entries)(entry);
