import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { Menu } from "./menu.tsx";

HTMLElement.prototype.hidePopover ??= () => {};

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.replaceChildren();
});

it("keeps an item and the focus on it when the items are made anew, and does what it says now", () => {
  const [turn, setTurn] = createSignal(0);
  const chosen = vi.fn();
  const items = () => [
    { label: "Verschieben", disabled: turn() === 0, onSelect: () => chosen("move", turn()) },
    { label: "Löschen", onSelect: () => chosen("delete", turn()) },
    ...(turn() > 0 ? [{ label: "Teilen", onSelect: () => {} }] : []),
  ];
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <Menu trigger="Mehr" items={items()} />, root);
  flush();
  const all = () => [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  const [move, remove] = all();
  expect(move?.disabled).toBe(true);
  remove?.focus();
  setTurn(1);
  flush();
  expect(all().map((item) => item.textContent)).toEqual(["Verschieben", "Löschen", "Teilen"]);
  expect(all().slice(0, 2)).toEqual([move, remove]);
  expect(all()[1]).toBe(remove);
  expect(document.activeElement).toBe(remove);
  expect(move?.disabled).toBe(false);
  remove?.click();
  expect(chosen).toHaveBeenCalledExactlyOnceWith("delete", 1);
});
