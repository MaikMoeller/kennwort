/**
 * The rows of a long list in portions (#293): making hundreds of rows in one go, as when a large
 * vault has loaded, holds up the page for a good part of a second on a phone. The first portion is
 * there at once, a further one follows after every frame.
 */
import { createEffect, createMemo, createSignal } from "solid-js";

/** About as many as a large screen shows, so what is seen is there at once or a frame later */
export const PORTION = 32;
/** The very first ones: the list around them and its styles are made in the same go */
export const FIRST = 16;
/** So few new rows cost nothing to speak of and come at once: a new entry, a search taken back */
const FEW = 16;

type Drawn<T> = { rows: T[]; ids: ReadonlySet<string>; frame: number; complete: boolean };

/**
 * What was drawn stays, and with every frame the first PORTION of what is new comes with it. A list
 * that changes draws nothing new yet: working it out has already taken its time of this frame
 */
const nextDrawn = <T extends { id: string }>(
  list: readonly T[],
  frame: number,
  before: Drawn<T> | undefined,
): Drawn<T> => {
  const known = before?.ids ?? new Set();
  const fresh = list.filter((item) => !known.has(item.id));
  const later = before?.frame === frame && fresh.length > FEW ? 0 : PORTION;
  const room = known.size > 0 ? later : FIRST;
  const next = new Set(fresh.slice(0, room).map((item) => item.id));
  const rows = list.filter((item) => known.has(item.id) || next.has(item.id));
  const ids = new Set(rows.map((item) => item.id));
  return { rows, ids, frame, complete: rows.length === list.length };
};

/** The items of `list` to draw now; all of them once enough frames have passed */
export const createPortions = <T extends { id: string }>(
  list: () => readonly T[],
  nextFrame: (run: () => void) => unknown = requestAnimationFrame,
) => {
  const [frame, setFrame] = createSignal(0);
  const drawn = createMemo((before?: Drawn<T>) => nextDrawn(list(), frame(), before));
  createEffect(drawn, ({ complete }) => {
    if (!complete) nextFrame(() => setFrame((n) => n + 1));
  });
  return () => drawn().rows;
};
