import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { Combobox } from "./combobox.tsx";

let dispose = () => {};

afterEach(() => {
  dispose();
  dispose = () => {};
  document.body.innerHTML = "";
});

describe("Combobox touch scrolling", () => {
  it("prevents default on mousedown (keeping input focus) without blocking pointerdown touch scroll", () => {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <Combobox label="Tresor" options={["Büro", "Privat"]} onChange={() => {}} />,
      root,
    );
    flush();
    const listbox = root.querySelector('[role="listbox"]') as HTMLElement;
    const pointer = new Event("pointerdown", { bubbles: true, cancelable: true });
    listbox.dispatchEvent(pointer);
    expect(pointer.defaultPrevented).toBe(false);

    const mouse = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    listbox.dispatchEvent(mouse);
    expect(mouse.defaultPrevented).toBe(true);
  });
});
