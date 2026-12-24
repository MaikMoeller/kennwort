import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { Disclosure } from "./disclosure.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

it("starts folded, and its summary opens and folds what belongs to it", () => {
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => <Disclosure summary={<h2>Firmenschlüssel</h2>}>Vergleichscode</Disclosure>,
    root,
  );
  flush();
  const details = root.querySelector("details");
  const summary = details?.querySelector("summary");
  expect(details?.open).toBe(false);
  expect(summary?.textContent).toBe("Firmenschlüssel");
  expect(summary?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(details?.textContent).toContain("Vergleichscode");
  summary?.click();
  expect(details?.open).toBe(true);
  summary?.click();
  expect(details?.open).toBe(false);
});
