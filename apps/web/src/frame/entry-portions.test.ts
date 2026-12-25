import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { createPortions, FIRST, PORTION } from "./entry-portions.ts";

type Row = { id: string };
const rows = (from: number, to: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    id: `n${String(from + i).padStart(4, "0")}`,
  }));
const byId = (list: Row[]) => list.toSorted((a, b) => a.id.localeCompare(b.id));

const mounted = { dispose: () => {} };
afterEach(() => mounted.dispose());

/** The portions of a list a test sets, with frames that pass when it says so */
const portions = (first: Row[]) => {
  const frames: (() => void)[] = [];
  const [list, setList] = createSignal(first);
  const drawn = createRoot((dispose) => {
    mounted.dispose = dispose;
    return createPortions(list, (run) => frames.push(run));
  });
  flush();
  const change = (to: Row[]) => {
    setList(to);
    flush();
  };
  const frame = () => {
    for (const run of frames.splice(0)) run();
    flush();
  };
  return { drawn, change, frame, waiting: () => frames.length };
};

describe("createPortions (#293)", () => {
  it("gives the first rows at once and a portion more with every frame, then rests", () => {
    const all = rows(1, FIRST + PORTION + 5);
    const p = portions(all);
    expect(p.drawn()).toEqual(all.slice(0, FIRST));
    p.frame();
    expect(p.drawn()).toEqual(all.slice(0, FIRST + PORTION));
    p.frame();
    expect(p.drawn()).toEqual(all);
    expect(p.waiting()).toBe(0);
  });

  it("keeps what is drawn when another vault brings rows in between, and leaves none out", () => {
    const first = rows(100, 99 + FIRST);
    const p = portions(first);
    const all = byId([...first, ...rows(1, PORTION), ...rows(500, 500 + PORTION)]);
    p.change(all);
    expect(p.drawn()).toEqual(first);
    p.frame();
    expect(p.drawn()).toEqual(byId([...rows(1, PORTION), ...first]));
    p.frame();
    p.frame();
    expect(p.drawn()).toEqual(all);
    expect(p.waiting()).toBe(0);
  });

  it("shows a new entry, a changed one and a deleted one at once", () => {
    const all = rows(1, FIRST);
    const p = portions(all);
    const changed = { id: "n0002" };
    const next = [changed, ...all.slice(2), { id: "n9999" }];
    p.change(next);
    expect(p.drawn()).toEqual(next);
    expect(p.drawn()[0]).toBe(changed);
    expect(p.waiting()).toBe(0);
  });

  it("shows what a search finds at once, also among rows not drawn yet", () => {
    const all = rows(1, 10 * PORTION);
    const p = portions(all);
    const found = all.slice(-3);
    p.change(found);
    expect(p.drawn()).toEqual(found);
    p.change([]);
    expect(p.drawn()).toEqual([]);
    p.change(all);
    expect(p.drawn()).toEqual(all.slice(0, FIRST));
  });
});
