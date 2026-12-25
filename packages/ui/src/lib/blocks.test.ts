import { describe, expect, it } from "vitest";
import { BLOCK, type Block, blocksOf } from "./blocks.ts";

const rows = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: `n${from + i}` }));
const sizes = (blocks: Block<unknown>[]) => blocks.map((block) => block.items.length);
const ids = (blocks: Block<unknown>[]) => blocks.map((block) => block.id);
/** Which block each row is in */
const places = (blocks: Block<{ id: string }>[]) =>
  new Map(blocks.flatMap((block) => block.items.map((row) => [row.id, block.id])));

describe("blocksOf (#293)", () => {
  it("cuts a new list into blocks and says where each begins", () => {
    const blocks = blocksOf(rows(1, 2 * BLOCK + 3));
    expect(sizes(blocks)).toEqual([BLOCK, BLOCK, 3]);
    expect(blocks.map((block) => block.start)).toEqual([0, BLOCK, 2 * BLOCK]);
    expect(blocksOf([])).toEqual([]);
  });

  it("keeps every row in its block when others come at the top, in the middle and at the end", () => {
    const list = rows(1, 3 * BLOCK);
    const before = blocksOf(list);
    const grown = [
      { id: "top" },
      ...list.slice(0, 20),
      { id: "middle" },
      ...list.slice(20),
      { id: "end" },
    ];
    const after = blocksOf(grown, before);
    expect(after.flatMap((block) => block.items)).toEqual(grown);
    const [was, is] = [places(before), places(after)];
    expect(list.filter((row) => was.get(row.id) !== is.get(row.id))).toEqual([]);
    for (const block of after) expect(grown[block.start]).toBe(block.items[0]);
  });

  it("keeps the rows that stay in their blocks when a search takes the first ones away", () => {
    const list = rows(1, 3 * BLOCK);
    const before = blocksOf(list);
    const found = list.filter((_, i) => i % BLOCK > 4);
    const after = blocksOf(found, before);
    expect(ids(after)).toEqual(ids(before));
    expect(after.flatMap((block) => block.items)).toEqual(found);
  });

  it("cuts a block that grows to more than twice its size, each block once", () => {
    const list = rows(1, BLOCK);
    const before = blocksOf(list);
    const [first, ...rest] = list as [{ id: string }, ...{ id: string }[]];
    const after = blocksOf([first, ...rows(100, 100 + 3 * BLOCK), ...rest], before);
    expect(Math.max(...sizes(after))).toBe(2 * BLOCK);
    expect(new Set(ids(after)).size).toBe(after.length);
    expect(ids(after)[0]).toBe(ids(before)[0]);
  });
});
