// Issue #177: the dialogs to rename and to delete a vault. Deleting is for everyone and for good,
// so its button stays dead until the vault's name is typed, and the dialog says what goes with it.
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteVaultDialog, RenameVaultDialog } from "./vault-life-dialogs.tsx";

let dispose = () => {};
beforeEach(() => setLocale("de", { reload: false }));
afterEach(() => dispose());

const mount = (view: () => unknown) => {
  const root = document.createElement("div");
  document.body.append(root);
  const stop = render(view as () => never, root);
  dispose = () => {
    stop();
    root.remove();
  };
  flush();
  return root;
};
const type = (root: HTMLElement, text: string) => {
  const input = root.querySelector("input") as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
};
const button = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as
    | HTMLButtonElement
    | undefined;
const submit = (root: HTMLElement) => {
  root.querySelector("form")?.dispatchEvent(new SubmitEvent("submit", { cancelable: true }));
  flush();
};

describe("DeleteVaultDialog", () => {
  const dialog = (onDelete = vi.fn(), over: { entryCount?: number; peopleCount?: number } = {}) =>
    mount(() => (
      <DeleteVaultDialog
        open
        name="Büro"
        entryCount={over.entryCount ?? 12}
        peopleCount={over.peopleCount ?? 4}
        busy={false}
        error={undefined}
        onClose={() => {}}
        onDelete={onDelete}
      />
    ));

  it("takes the name as typed: no spell check, no capital, no autocorrect on the field", () => {
    // Solid 2 leaves an enumerated attribute out for `false` (#241): the autocorrect of a phone
    // would change the very name the person has to type
    const input = dialog().querySelector("input");
    expect(input?.getAttribute("spellcheck")).toBe("false");
    expect(input?.getAttribute("autocapitalize")).toBe("off");
    expect(input?.getAttribute("autocorrect")).toBe("off");
    expect(input?.getAttribute("autocomplete")).toBe("off");
  });

  it("says how many entries and people it concerns, and that it is for good", () => {
    const root = dialog();
    expect(root.querySelector("[role=alertdialog]")).not.toBeNull();
    expect(root.textContent).toContain("Büro löschen?");
    expect(root.textContent).toContain("12 Einträge werden gelöscht.");
    expect(root.textContent).toContain("4 Personen verlieren den Zugriff.");
    expect(root.textContent).toContain("Tresore haben keinen Papierkorb.");
    expect(root.textContent).toContain("Protokoll");
  });

  it("speaks of one entry and of a vault only this person is in", () => {
    const root = dialog(vi.fn(), { entryCount: 1, peopleCount: 1 });
    expect(root.textContent).toContain("1 Eintrag wird gelöscht.");
    expect(root.textContent).toContain("Nur du hast Zugriff.");
  });

  it("deletes only once the vault's name is typed exactly", () => {
    const onDelete = vi.fn();
    const root = dialog(onDelete);
    const confirm = () => button(root, "Endgültig löschen");
    expect(confirm()?.disabled).toBe(true);
    for (const wrong of ["Bür", "büro", "Büro 2"]) {
      type(root, wrong);
      expect(confirm()?.disabled).toBe(true);
      submit(root);
    }
    expect(onDelete).not.toHaveBeenCalled();
    type(root, "Büro");
    expect(confirm()?.disabled).toBe(false);
    submit(root);
    expect(onDelete).toHaveBeenCalledExactlyOnceWith("Büro");
  });

  it("shows what failed and stays open", () => {
    const root = mount(() => (
      <DeleteVaultDialog
        open
        name="Büro"
        entryCount={0}
        peopleCount={1}
        busy={false}
        error="stale"
        onClose={() => {}}
        onDelete={() => {}}
      />
    ));
    expect(root.querySelector("[role=alert]")?.textContent).not.toBe("");
  });
});

describe("RenameVaultDialog", () => {
  const dialog = (onRename = vi.fn()) =>
    mount(() => (
      <RenameVaultDialog
        open
        name="Büro"
        busy={false}
        error={undefined}
        onClose={() => {}}
        onRename={onRename}
      />
    ));

  it("starts with the current name and renames only to another one", () => {
    const onRename = vi.fn();
    const root = dialog(onRename);
    expect((root.querySelector("input") as HTMLInputElement).value).toBe("Büro");
    const confirm = () => button(root, "Umbenennen");
    expect(confirm()?.disabled).toBe(true);
    for (const same of [" Büro ", "   ", "x".repeat(101)]) {
      type(root, same);
      expect(confirm()?.disabled).toBe(true);
      submit(root);
    }
    expect(onRename).not.toHaveBeenCalled();
    type(root, "Werkstatt");
    expect(confirm()?.disabled).toBe(false);
    submit(root);
    expect(onRename).toHaveBeenCalledExactlyOnceWith("Werkstatt");
  });

  it("says why a vault with a key rotation due cannot be renamed yet", () => {
    const root = mount(() => (
      <RenameVaultDialog
        open
        name="Büro"
        busy={false}
        error="rotation-due"
        onClose={() => {}}
        onRename={() => {}}
      />
    ));
    expect(root.querySelector("[role=alert]")?.textContent).toContain("Schlüsselwechsel");
  });
});
