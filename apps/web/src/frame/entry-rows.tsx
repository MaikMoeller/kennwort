/** The rows of the list of entries: what each shows, and one row object per entry */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import { Badge, type ListItem, Mark, m } from "@kennwort/ui";
import { expiresUrgently, toChange } from "../entries/to-change.ts";

/** A row of the list; under md it names where the entry lies: its vault, or who shared it */
const rowOf = (entry: ShownEntry, nameOf: (vaultId: string) => string): ListItem => ({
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
  // Red in the last week before an entry expires and after it (#193)
  trailing: toChange(entry)
    ? () => <Badge tone={expiresUrgently(entry) ? "danger" : "warning"}>{m.badge_change()}</Badge>
    : undefined,
});

/**
 * One row per entry, kept while what it shows is the same: the list makes the elements of every new
 * row object anew, and every key press in the search, every opened entry and every vault that syncs
 * gives all entries again (#276). A row shows only what `rowOf` reads, all of it named here.
 */
export const createRows = (nameOf: (vaultId: string) => string) => {
  const rows = new Map<string, { shows: string; row: ListItem }>();
  return (entry: ShownEntry) => {
    const { id, type, title, subtitle, vault, sharedBy } = entry;
    const badge = toChange(entry) && (expiresUrgently(entry) ? "danger" : "warning");
    const shows = JSON.stringify([type, title, subtitle, vault, sharedBy, badge]);
    const known = rows.get(id);
    if (known?.shows === shows) return known.row;
    const row = rowOf(entry, nameOf);
    rows.set(id, { shows, row });
    return row;
  };
};
