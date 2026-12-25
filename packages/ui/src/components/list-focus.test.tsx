// A click may focus the option itself (tabindex -1). When a sync adds or deletes an entry above it,
// its row can move to another block and is made anew: the keys must go on working (#292)
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { List, type ListItem } from "./list.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.replaceChildren();
});

const item = (n: number): ListItem => ({ id: `id-${n}`, label: `Item ${n}` });
const cases: [string, number, (all: ListItem[]) => ListItem[]][] = [
  ["added", 16, (all) => [item(0), ...all]],
  ["deleted", 17, (all) => all.slice(1)],
];

it.each(cases)("keys go on after a click when an entry above is %s", (_what, clicked, change) => {
  const [items, setItems] = createSignal(Array.from({ length: 40 }, (_, i) => item(i + 1)));
  const [selected, setSelected] = createSignal<string>();
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => <List label="Entries" items={items()} selected={selected()} onSelect={setSelected} />,
    root,
  );
  flush();
  const option = root.querySelectorAll<HTMLElement>('[role="option"]')[clicked - 1];
  option?.focus();
  option?.click();
  flush();
  setItems(change);
  flush();
  expect(root.contains(document.activeElement)).toBe(true);
  const arrow = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true });
  document.activeElement?.dispatchEvent(arrow);
  flush();
  expect(selected()).toBe(`id-${clicked + 1}`);
});
