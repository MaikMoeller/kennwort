/** Which entries a list shows: by route filter and search text, sorted by title (see `titleFirst`) */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { matchesSearch, titleFirst } from "@kennwort/client/search.ts";
import { toChange } from "./entries/to-change.ts";
import type { ListFilter } from "./routes.ts";

/** Entries shared with this account show under "Mit mir geteilt" only, apart from the vaults' own */
const inFilter = (entry: ShownEntry, filter: ListFilter) =>
  filter.kind === "shared"
    ? entry.sharedBy !== undefined
    : entry.sharedBy === undefined &&
      (filter.kind === "all" ||
        (filter.kind === "favorites" && entry.favorite) ||
        (filter.kind === "to-change" && toChange(entry)) ||
        (filter.kind === "vault" && entry.vault === filter.id));

/** One collator for all: localeCompare looks its rules up for every pair (#293) */
const byTitle = new Intl.Collator();

export const shownEntries = (entries: readonly ShownEntry[], filter: ListFilter, search: string) =>
  titleFirst(
    entries
      .filter((entry) => inFilter(entry, filter) && matchesSearch(entry, search))
      .sort((a, b) => byTitle.compare(a.title, b.title)),
    search,
  );

/** How many entries of the vaults are „Zum Ändern“: the sidebar's count and the phone's chip */
export const toChangeCount = (entries: readonly ShownEntry[]) =>
  entries.filter((entry) => !entry.sharedBy && toChange(entry)).length;
