import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntryList } from "./entry-list.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});
const entry = (title: string): ShownEntry =>
  shown({
    idText: title,
    vaultIdText: "v",
    role: "edit",
    rotationDue: false,
    version: 1,
    content: { type: "note", title, fields: [], tags: [], favorite: false, history: [] },
  } as never);

/** 200 entries of which only the first portion is drawn: no frame has passed yet */
const listed = (selected?: string) => {
  setLocale("de", { reload: false });
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 0);
  const go = vi.fn();
  const root = document.createElement("div");
  document.body.append(root);
  const all = Array.from({ length: 200 }, (_, i) => entry(`N${String(i).padStart(3, "0")}`));
  dispose = render(
    () => (
      <EntryList
        nav={{ go, path: () => "/entries" } as never}
        filter={{ kind: "all" }}
        selected={selected}
        entries={all}
        toasts={createToasts()}
      />
    ),
    root,
  );
  flush();
  const press = (key: string) =>
    root
      .querySelector('[role="listbox"]')
      ?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  return { go, press };
};

describe("keys in a list that is still being drawn (#293)", () => {
  it("End opens the last entry of the list, not the last one drawn", () => {
    const { go, press } = listed();
    press("End");
    expect(go).toHaveBeenLastCalledWith("/entries/N199");
  });
  it("ArrowDown goes on from the open entry although it is not drawn yet", () => {
    const { go, press } = listed("N100");
    press("ArrowDown");
    expect(go).toHaveBeenLastCalledWith("/entries/N101");
  });
});
