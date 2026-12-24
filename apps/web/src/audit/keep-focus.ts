/**
 * Keeps the keyboard's place when a button goes with its own click („Weitere anzeigen“ after the
 * last row): the focus moves to `target` instead of falling back to the start of the page.
 */
import { createEffect } from "solid-js";

/** Returns what the button calls on its click */
export const keepFocus = (present: () => boolean, target: () => HTMLElement | undefined) => {
  const clicked = { on: false };
  createEffect(present, (there) => {
    if (there || !clicked.on) return;
    clicked.on = false;
    const { activeElement, body } = document;
    if (!activeElement || activeElement === body) target()?.focus({ preventScroll: true });
  });
  return () => {
    clicked.on = true;
  };
};
