/**
 * Keeps the keyboard's place in a list whose rows change by themselves, such as an entry settled on
 * another device (#273): moving or removing a row in the DOM drops the focus to the page. It goes
 * back to the same control of the same row, wherever that is now; if the row is gone, to the row
 * that took its place, then to the last one, then to `fallback`.
 */
import { createEffect } from "solid-js";

type Place = { href: string | null | undefined; row: number; control: number };

/** A row is known by its first link, to the entry; its controls are its links */
const hrefOf = (row: Element) => row.querySelector("a")?.getAttribute("href");

const placeIn = (list: HTMLElement | undefined): Place | undefined => {
  const { activeElement } = document;
  const rows = [...(list?.children ?? [])];
  const row = rows.findIndex((el) => el.contains(activeElement));
  const found = rows[row];
  if (!found) return undefined;
  const control = [...found.querySelectorAll("a")].indexOf(activeElement as HTMLAnchorElement);
  return { href: hrefOf(found), row, control };
};

export const keepRowFocus = (
  rows: () => readonly unknown[],
  list: () => HTMLElement | undefined,
  fallback: () => HTMLElement | undefined,
) =>
  createEffect(
    // Computed before the DOM follows the new rows: the focus is still where the person left it
    () => ({ rows: rows(), place: placeIn(list()) }),
    ({ place }) => {
      const { activeElement, body } = document;
      if (!place || (activeElement && activeElement !== body)) return;
      const now = [...(list()?.isConnected ? (list()?.children ?? []) : [])];
      const same = now.find((row) => hrefOf(row) === place.href);
      const next = now[Math.min(place.row, now.length - 1)];
      const target =
        same?.querySelectorAll("a")[place.control] ?? (same ?? next)?.querySelector("a");
      (target ?? fallback())?.focus({ preventScroll: true });
    },
  );
