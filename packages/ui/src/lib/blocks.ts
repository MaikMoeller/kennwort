/**
 * A long list in blocks of rows, for the browser to skip those far from the screen (#292). A list
 * that grows or shrinks keeps every row in its block: one that went on to another would be made
 * anew, and all below a new row at the top would (#293).
 */

/** The rows of one block and the place of its first one in the list; `id` stays while it changes */
export type Block<T> = { id: symbol; start: number; items: T[] };

/** So many rows a new block takes; one that grows is cut once it would have more than twice as many */
export const BLOCK = 16;

export const blocksOf = <T extends { id: string }>(
  items: readonly T[],
  before: readonly Block<T>[] = [],
): Block<T>[] => {
  const most = before.length > 0 ? 2 * BLOCK : BLOCK;
  const blockOf = new Map(before.flatMap(({ id, items: rows }) => rows.map((row) => [row.id, id])));
  const begun = new Set<symbol>();
  const blocks: Block<T>[] = [];
  for (const [start, item] of items.entries()) {
    const last = blocks.at(-1);
    const own = blockOf.get(item.id);
    // Not begun yet: the row brings its block along
    const brings = own !== undefined && !begun.has(own);
    if (last && last.items.length < most && !brings) last.items.push(item);
    else {
      const id = brings ? own : Symbol();
      begun.add(id);
      blocks.push({ id, start, items: [item] });
    }
  }
  return blocks;
};
