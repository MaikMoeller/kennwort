import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { setLocale } from "../paraglide/runtime.js";
import { Dialog } from "./dialog.tsx";

// A title or a description a person wrote (an entry's name, a file's) has no space to break at: it
// wraps within the card instead of widening it, and a title of several lines is not set solid

it("lets a long title and description wrap within the card, with room between the lines", () => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(
    () => (
      <Dialog
        open
        onClose={() => {}}
        title="Rechnung_Mueller_GmbH_final"
        description="Datei_ohne_Leerzeichen.pdf"
      >
        <p>Inhalt</p>
      </Dialog>
    ),
    root,
  );
  flush();
  const title = root.querySelector("h2");
  const description = root.querySelector("h2 + p");
  expect(title?.className).toContain("wrap-anywhere");
  expect(title?.className).toContain("leading-snug");
  expect(title?.className).not.toContain("leading-none");
  expect(description?.className).toContain("wrap-anywhere");
  expect(title?.parentElement?.className).toContain("min-w-0");
  dispose();
});
