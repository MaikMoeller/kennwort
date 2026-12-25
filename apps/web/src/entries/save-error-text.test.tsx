import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { SAVE_ERROR_TEXTS } from "@kennwort/client/entries/save-error-text.ts";
import { m, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RemoveDialog } from "../files/remove-dialog.tsx";
import { ErrorNote } from "./entry-trash.tsx";

// Each place says the reason a save failed for: only a server that did not answer is told as one

const end = { dispose: () => {} };
beforeEach(() => void setLocale("de", { reload: false }));
afterEach(() => {
  end.dispose();
  document.body.innerHTML = "";
});
const errors = Object.keys(SAVE_ERROR_TEXTS) as SaveError[];
const CONNECTION = /nicht erreichbar|antwortet nicht/;

it.each(errors)("the trash tells %s as what it is", (error) => {
  end.dispose = render(() => <ErrorNote error={error} />, document.body);
  flush();
  const text = document.body.textContent ?? "";
  expect(text).not.toBe("");
  expect(CONNECTION.test(text)).toBe(error === "unreachable");
});

it.each(errors)("removing a file tells %s as what it is", async (error) => {
  const root = document.createElement("div");
  document.body.append(root);
  end.dispose = render(
    () => (
      <RemoveDialog
        name="plan.pdf"
        remove={async () => ({ ok: false, error })}
        onClose={() => {}}
      />
    ),
    root,
  );
  flush();
  const confirm = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === m.file_remove_confirm(),
  );
  confirm?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
  const text = document.querySelector("[role=alert]")?.textContent ?? "";
  expect(text).not.toBe("");
  expect(CONNECTION.test(text)).toBe(error === "unreachable");
  const limits: SaveError[] = ["too-large", "versions", "storage", "missing-file"];
  if (limits.includes(error)) expect(text).toBe(SAVE_ERROR_TEXTS[error]());
});
