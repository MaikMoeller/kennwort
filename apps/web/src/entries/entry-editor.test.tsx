import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntryEditor } from "./entry-editor.tsx";
import { newInput } from "./entry-input.ts";
import type { TargetVault } from "./target-vault.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

describe("EntryEditor", () => {
  it("offers the first vault even when the vaults load after the dialog opened", async () => {
    setLocale("de", { reload: false });
    const [vaults, setVaults] = createSignal<TargetVault[]>([]);
    const onSave = vi.fn(async () => ({ ok: true as const, value: "e-1" }));
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Neuer Eintrag"
          initial={{ ...newInput("login"), title: "DATEV" }}
          vaults={vaults()}
          onSave={onSave}
          onClose={() => {}}
        />
      ),
      root,
    );
    flush();
    setVaults([
      { idText: "v-office", name: "Büro" },
      { idText: "v-books", name: "Buchhaltung" },
    ]);
    flush();
    const select = root.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("v-office");
    root.querySelector("form")?.requestSubmit();
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "DATEV" }), "v-office");
  });
});

describe("the vault of a new entry (#274)", () => {
  const office = { idText: "v-office", name: "Büro" };
  const books = { idText: "v-books", name: "Buchhaltung" };
  const mount = (first: TargetVault[], opened?: string, loading = false) => {
    setLocale("de", { reload: false });
    const [vaults, setVaults] = createSignal(first);
    const onSave = vi.fn(async () => ({ ok: true as const, value: "e-1" }));
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Neuer Eintrag"
          initial={{ ...newInput("login"), title: "DATEV" }}
          vaults={vaults()}
          opened={opened}
          loading={loading}
          onSave={onSave}
          onClose={() => {}}
        />
      ),
      root,
    );
    flush();
    const select = root.querySelector("select") as HTMLSelectElement;
    const save = () => {
      onSave.mockClear();
      // Past the browser's own check, so that the form's is tested
      root.querySelector("form")?.dispatchEvent(new SubmitEvent("submit", { cancelable: true }));
      return onSave.mock.calls.map((call) => (call as unknown[])[1]);
    };
    const choose = (id: string) => {
      select.value = id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      flush();
    };
    const change = (next: TargetVault[]) => {
      setVaults(next);
      flush();
    };
    const note = () => root.querySelector('[role="alert"]')?.textContent ?? "";
    return { select, save, choose, change, note };
  };

  it("is the one on screen, not the first", () => {
    const { select, save, note } = mount([office, books], "v-books");
    expect(select.value).toBe("v-books");
    expect(note()).toBe("");
    expect(save()).toEqual(["v-books"]);
  });

  it("is asked for when the one on screen cannot be written to", () => {
    const { select, save, choose, note } = mount([office, books], "v-read");
    expect(select.value).toBe("");
    expect(note()).toContain("In diesen Tresor kannst du nicht");
    expect(save()).toEqual([]);
    choose("v-office");
    expect(note()).toBe("");
    expect(save()).toEqual(["v-office"]);
  });

  it("says that there is none left to write to, once the vaults are loaded", () => {
    const { select, save, change, note } = mount([office]);
    change([]);
    expect(select.value).toBe("");
    expect(note()).toContain("keinen Tresor, in den du schreiben kannst");
    expect(save()).toEqual([]);
    change([office]);
    expect(note()).toBe("");
    expect(save()).toEqual(["v-office"]);
  });

  it("says nothing about vaults that still load", () => {
    expect(mount([], "v-office", true).note()).toBe("");
  });

  it.each(["preselected", "chosen"])("never changes by itself when the %s one goes away", (how) => {
    const { select, save, choose, change, note } = mount([office, books]);
    if (how === "chosen") choose("v-office");
    change([{ idText: "v-new", name: "Archiv" }, { ...office }, { ...books }]);
    expect(select.value).toBe("v-office");
    change([{ ...books }]);
    expect(select.value).toBe("");
    expect(note()).toContain("nicht mehr schreiben");
    expect(save()).toEqual([]);
    choose("v-books");
    expect(save()).toEqual(["v-books"]);
  });
});

describe("EntryEditor at a limit of the server (#181)", () => {
  it.each([
    ["storage", "Speicher"],
    ["versions", "Versionen"],
    ["too-large", "zu groß"],
  ] as const)("says why nothing was saved: %s", async (error, word) => {
    setLocale("de", { reload: false });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Neuer Eintrag"
          initial={{ ...newInput("login"), title: "DATEV" }}
          vaults={[{ idText: "v-office", name: "Büro" }]}
          onSave={async () => ({ ok: false as const, error })}
          onClose={() => {}}
        />
      ),
      root,
    );
    flush();
    root.querySelector("form")?.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    flush();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(word);
  });
});

describe("EntryEditor inline", () => {
  type Check = (proceed: () => void) => boolean;
  const mount = () => {
    setLocale("de", { reload: false });
    const onClose = vi.fn();
    const onSave = vi.fn(async () => ({ ok: true as const, value: "e-1" }));
    let check: Check = () => false;
    const release = vi.fn();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Eintrag bearbeiten"
          initial={{ ...newInput("login"), title: "Sparkasse" }}
          onSave={onSave}
          onClose={onClose}
          guard={(next) => {
            check = next;
            return release;
          }}
        />
      ),
      root,
    );
    flush();
    const form = root.querySelector("form") as HTMLFormElement;
    const title = root.querySelector("input") as HTMLInputElement;
    const type = (value: string) => {
      title.value = value;
      title.dispatchEvent(new InputEvent("input", { bubbles: true }));
      flush();
    };
    const key = (init: KeyboardEventInit) => {
      title.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
      flush();
    };
    const button = (name: string) =>
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
    return { form, type, key, button, onClose, onSave, release, check: () => check };
  };

  it("is a form in the pane named by its title, not a dialog", () => {
    const { form } = mount();
    expect(form.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(form.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
      "Eintrag bearbeiten",
    );
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("closes on Esc at once while nothing changed", () => {
    const { key, onClose } = mount();
    key({ key: "Escape" });
    expect(onClose).toHaveBeenCalledWith(undefined);
  });

  it("asks before throwing changes away, and keeps editing on „Weiter bearbeiten“", () => {
    const { type, key, button, onClose } = mount();
    type("Sparkasse Nord");
    key({ key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")?.textContent).toContain("Änderungen verwerfen?");
    button("Weiter bearbeiten")?.click();
    flush();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    button("Abbrechen")?.click();
    flush();
    button("Verwerfen")?.click();
    flush();
    expect(onClose).toHaveBeenCalledWith(undefined);
  });

  it("holds a link back while changed and lets it pass after „Verwerfen“", () => {
    const { type, button, onClose, release, check } = mount();
    const proceed = vi.fn();
    type("Sparkasse Nord");
    expect(check()(proceed)).toBe(true);
    flush();
    expect(proceed).not.toHaveBeenCalled();
    button("Verwerfen")?.click();
    flush();
    expect(release).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(proceed).toHaveBeenCalledOnce();
  });

  it("lets a link pass and closes when nothing changed", () => {
    const { onClose, check } = mount();
    const proceed = vi.fn();
    expect(check()(proceed)).toBe(false);
    expect(onClose).toHaveBeenCalled();
  });

  it("saves on Ctrl+Enter", async () => {
    const { key, onSave } = mount();
    key({ key: "Enter", ctrlKey: true });
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "Sparkasse" }), undefined);
  });
});

// Issue 199: without a connection the form says one thing. Offline it does not save (the app's
// notice „Offline – nur lesen“ says why), and what was typed stays until the connection is back
describe("EntryEditor without a connection", () => {
  const mount = (
    saved: { ok: false; error: "unreachable" | "read-only" },
    startOffline = false,
  ) => {
    setLocale("de", { reload: false });
    const onSave = vi.fn(async () => saved);
    const onClose = vi.fn();
    const [offline, setOffline] = createSignal(startOffline);
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Eintrag bearbeiten"
          initial={{ ...newInput("login"), title: "Sparkasse" }}
          offline={offline()}
          onSave={onSave}
          onClose={onClose}
        />
      ),
      root,
    );
    flush();
    const form = root.querySelector("form") as HTMLFormElement;
    const save = () => root.querySelector("button[type=submit]") as HTMLButtonElement;
    const submit = async () => {
      form.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve, 0));
      flush();
    };
    const alerts = () => [...root.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
    const go = (next: boolean) => {
      setOffline(next);
      flush();
    };
    return { form, save, submit, alerts, onSave, onClose, go };
  };

  it("does not save while offline, by button or by Ctrl+Enter, and says nothing of its own", async () => {
    const e = mount({ ok: false, error: "unreachable" }, true);
    expect(e.save().disabled).toBe(true);
    await e.submit();
    expect(e.onSave).not.toHaveBeenCalled();
    expect(e.alerts()).toEqual([]);
    expect(e.onClose).not.toHaveBeenCalled();
  });

  it("locks saving when the connection drops while the form is open, and frees it again", () => {
    const e = mount({ ok: false, error: "unreachable" });
    expect(e.save().disabled).toBe(false);
    e.go(true);
    expect(e.save().disabled).toBe(true);
    e.go(false);
    expect(e.save().disabled).toBe(false);
  });

  it("leaves the message to the offline notice when a save finds the server gone", async () => {
    const e = mount({ ok: false, error: "unreachable" });
    await e.submit();
    expect(e.onSave).toHaveBeenCalledOnce();
    // The failed request is what tells the app it is offline
    e.go(true);
    expect(e.alerts()).toEqual([]);
    expect(e.onClose).not.toHaveBeenCalled();
    // Back online, that failed try does not come up as an error now
    e.go(false);
    expect(e.alerts()).toEqual([]);
    expect(e.save().disabled).toBe(false);
  });

  it("says that nothing was saved where no offline notice can (a device without a copy)", async () => {
    const e = mount({ ok: false, error: "unreachable" });
    await e.submit();
    expect(e.alerts()).toEqual([
      "Der Server ist nicht erreichbar. Der Eintrag ist nicht gespeichert; deine Eingaben bleiben hier stehen, bis du es noch einmal versuchst.",
    ]);
  });

  it("still says why a vault takes no change while offline", async () => {
    const e = mount({ ok: false, error: "read-only" });
    await e.submit();
    e.go(true);
    expect(e.alerts()).toEqual(["In diesem Tresor darfst du nur lesen."]);
  });
});

// #271: the head is that of the open entry, so nothing changes when the editor opens
describe("EntryEditor: what stands before the title", () => {
  it("is the letter of the title as it is typed, and the icon of a kind that has one", () => {
    setLocale("de", { reload: false });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryEditor
          title="Neuer Eintrag"
          initial={{ ...newInput("login"), title: "DATEV" }}
          vaults={[{ idText: "v", name: "Büro" }]}
          onSave={async () => ({ ok: true, value: "e-1" })}
          onClose={() => {}}
        />
      ),
      root,
    );
    flush();
    const mark = () => root.querySelector('span[aria-hidden="true"]')?.textContent;
    expect(mark()).toBe("D");
    const title = root.querySelector("input[required]") as HTMLInputElement;
    title.value = "bank";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    flush();
    expect(mark()).toBe("B");
    const type = root.querySelectorAll("select")[1] as HTMLSelectElement;
    type.value = "wifi";
    type.dispatchEvent(new Event("change", { bubbles: true }));
    flush();
    expect(mark()).toBeUndefined();
  });
});
