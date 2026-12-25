/**
 * The security overview (K-603) as data: from the entries this account sees, already marked weak
 * and reused by „Zum Ändern“ (to-change.ts), the list of what to change or renew with every reason, the most
 * urgent first, and the monthly report as counts per vault. Entries shared with this account are left out, as under „Zum Ändern“: they
 * can only be read here and are changed in their own vault. Nothing here holds a password beyond
 * the entries it is given; the report holds no title at all.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { LeakCounts } from "@kennwort/core";
import { checkedPasswords, expiresSoon, expiresUrgently } from "../entries/to-change.ts";

/** How often the list of leaked passwords has an entry's password, by entry ID */
export type LeakedEntries = ReadonlyMap<string, number>;

/** Why an entry is on the list */
export type Reason = "leaked" | "marked" | "reused" | "weak" | "expiring";

/** An entry to change or renew with all its reasons, the most urgent first */
export type ToChange = { entry: ShownEntry; reasons: Reason[] };

const own = (entries: readonly ShownEntry[]) =>
  entries
    .filter((entry) => entry.sharedBy === undefined)
    .sort((a, b) => a.title.localeCompare(b.title));

const isMarked = (entry: ShownEntry) => (entry.marks?.length ?? 0) > 0;

/** The passwords the check looks at: the checked ones of the account's own entries */
export const passwordsToCheck = (entries: readonly ShownEntry[]) =>
  own(entries).flatMap(checkedPasswords);

/** For each entry with a leaked password, the highest count among its checked passwords */
export const leakedByEntry = (entries: readonly ShownEntry[], counts: LeakCounts): LeakedEntries =>
  new Map(
    own(entries).flatMap((entry) => {
      const found = checkedPasswords(entry).map((password) => counts.get(password) ?? 0);
      const most = Math.max(0, ...found);
      return most > 0 ? [[entry.id, most] as const] : [];
    }),
  );

type Step = { reason: Reason; holds: (entry: ShownEntry, leaked: LeakedEntries) => boolean };

/**
 * The order of urgency: how close someone else is to getting in, by the rules „Zum Ändern“ and the
 * leak check already have; nothing is weighed or scored anew.
 * 1. In a breach: the password is public, and attackers try such lists first.
 * 2. Someone who left could read it: known to one person, who has no business with it any more.
 * 3. Expires within 7 days or has expired: not a way in, but the only reason with a date, and past
 *    it the thing stops working; the same days that turn the badge red (#193).
 * 4. Reused: nobody has it yet, but one site that loses it opens the others.
 * 5. Weak: nobody has it yet, and it has to be guessed for this one entry.
 * 6. Expires later, within 30 days: there is still time.
 */
const STEPS: readonly Step[] = [
  { reason: "leaked", holds: (entry, leaked) => leaked.has(entry.id) },
  { reason: "marked", holds: isMarked },
  { reason: "expiring", holds: expiresUrgently },
  { reason: "reused", holds: (entry) => entry.reused > 1 },
  { reason: "weak", holds: (entry) => entry.weak },
  { reason: "expiring", holds: (entry) => expiresSoon(entry) && !expiresUrgently(entry) },
];

/** The most urgent step decides, then the next one; an entry with a further reason comes first */
const bySteps = (a: readonly number[], b: readonly number[]) => {
  const at = a.findIndex((step, i) => step !== b[i]);
  return at < 0 ? b.length - a.length : (a[at] ?? 0) - (b[at] ?? Number.POSITIVE_INFINITY);
};

/**
 * Every own entry with a reason to change or renew it, once, the most urgent first; among equals
 * the nearest expiry, then the title (`own` sorted by it, and the sort is stable)
 */
export const itemsToChange = (
  entries: readonly ShownEntry[],
  leaked: LeakedEntries,
): ToChange[] => {
  const daysLeft = (entry: ShownEntry) => (expiresSoon(entry) ? (entry.expiresIn ?? 0) : 0);
  return own(entries)
    .map((entry) => ({
      entry,
      steps: STEPS.flatMap((step, i) => (step.holds(entry, leaked) ? [i] : [])),
    }))
    .filter(({ steps }) => steps.length > 0)
    .sort((a, b) => bySteps(a.steps, b.steps) || daysLeft(a.entry) - daysLeft(b.entry))
    .map(({ entry, steps }) => ({
      entry,
      reasons: STEPS.filter((_, i) => steps.includes(i)).map((step) => step.reason),
    }));
};

/** An entry that only expires is renewed with a later date, not with a new password (#193) */
export const needsNewPassword = (item: ToChange) => item.reasons.some((r) => r !== "expiring");

/** One vault in the monthly report: only counts; leaked is undefined while the check is off */
export type ReportRow = {
  vault: string;
  name: string;
  entries: number;
  weak: number;
  reused: number;
  leaked: number | undefined;
  marked: number;
};

export const reportOf = (
  entries: readonly ShownEntry[],
  leaked: LeakedEntries | undefined,
  vaultName: (id: string) => string,
): ReportRow[] => {
  const byVault = Map.groupBy(own(entries), (entry) => entry.vault);
  return [...byVault]
    .map(([vault, inVault]) => ({
      vault,
      name: vaultName(vault),
      entries: inVault.length,
      weak: inVault.filter((entry) => entry.weak).length,
      reused: inVault.filter((entry) => entry.reused > 1).length,
      leaked: leaked && inVault.filter((entry) => leaked.has(entry.id)).length,
      marked: inVault.filter(isMarked).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};
