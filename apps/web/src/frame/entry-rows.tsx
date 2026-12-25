/** The rows of the list of entries: what each shows, and one row object per entry */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import { Badge, type ListItem, Mark, m } from "@kennwort/ui";
import { expiresUrgently, toChange } from "../entries/to-change.ts";

type BadgeTone = "danger" | "warning";

/**
 * The badge „ändern“, red in the last week before an entry expires and after it (#193). Under „Zum
 * Ändern“ every row would carry it: there it only takes room from the title, unless it is red (#325)
 */
const badgeOf = (entry: ShownEntry, inToChange: boolean): BadgeTone | undefined =>
  !toChange(entry)
    ? undefined
    : expiresUrgently(entry)
      ? "danger"
      : inToChange
        ? undefined
        : "warning";

/** A row of the list; under md it names where the entry lies: its vault, or who shared it */
const rowOf = (
  entry: ShownEntry,
  nameOf: (vaultId: string) => string,
  badge: BadgeTone | undefined,
): ListItem => ({
  id: entry.id,
  label: entry.title,
  description: () => (
    <>
      <span class="md:hidden">
        {entry.sharedBy === undefined
          ? nameOf(entry.vault)
          : m.detail_shared_by({ name: entry.sharedBy })}
        {entry.subtitle ? " · " : ""}
      </span>
      {entry.subtitle}
    </>
  ),
  leading: () => {
    // Found once: written into the JSX, each of its uses would look through the title again
    const mark = entryMark(entry);
    return (
      <span class="grid size-10 shrink-0 place-items-center rounded-lg border border-border md:size-8">
        <Mark mark={mark} />
      </span>
    );
  },
  trailing: badge ? () => <Badge tone={badge}>{m.badge_change()}</Badge> : undefined,
});

/**
 * One row per entry, kept while what it shows is the same: the list makes the elements of every new
 * row object anew, and every key press in the search, every opened entry and every vault that syncs
 * gives all entries again (#276). A row shows only what `rowOf` reads, all of it named here.
 * `inToChange` says whether the list is „Zum Ändern“.
 */
export const createRows = (
  nameOf: (vaultId: string) => string,
  inToChange: () => boolean = () => false,
) => {
  const rows = new Map<string, { shows: string; row: ListItem }>();
  return (entry: ShownEntry) => {
    const { id, type, title, subtitle, vault, sharedBy } = entry;
    const badge = badgeOf(entry, inToChange());
    const shows = JSON.stringify([type, title, subtitle, vault, sharedBy, badge]);
    const known = rows.get(id);
    if (known?.shows === shows) return known.row;
    const row = rowOf(entry, nameOf, badge);
    rows.set(id, { shows, row });
    return row;
  };
};
