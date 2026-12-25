import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../paraglide/runtime.js";
import { Badge } from "./badge.tsx";
import { Button, IconButton } from "./button.tsx";
import { Combobox, matching } from "./combobox.tsx";
import { Input, PassphraseInput, SearchInput } from "./input.tsx";
import { List } from "./list.tsx";
import { Tabs } from "./tabs.tsx";
import { createToasts, TOAST_ACTION_MS, TOAST_MS, Toaster } from "./toast.tsx";
import { Tooltip } from "./tooltip.tsx";

// happy-dom has no Popover API; Playwright checks the real one (e2e/components.spec.ts)
HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
  this.dataset.open = "";
};
HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
  delete this.dataset.open;
};

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});
const mount = (view: () => unknown) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view as () => never, root);
  flush();
  return root;
};
const key = (target: Element, name: string) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  flush();
};
const all = (root: ParentNode, selector: string) => [
  ...root.querySelectorAll<HTMLElement>(selector),
];

describe("Button", () => {
  it("is a plain button of the chosen variant; an icon button names itself", () => {
    const root = mount(() => (
      <>
        <Button variant="primary">Speichern</Button>
        <IconButton label="Kopieren">·</IconButton>
      </>
    ));
    const [save, copy] = all(root, "button");
    expect(save?.getAttribute("type")).toBe("button");
    expect(save?.className).toContain("bg-primary");
    expect(copy?.getAttribute("aria-label")).toBe("Kopieren");
    expect(copy?.className).toContain("size-(--control)");
  });
});

describe("Badge", () => {
  it("shows the warning tone for ändern", () => {
    const root = mount(() => <Badge tone="warning">ändern</Badge>);
    expect(root.querySelector("span")?.className).toContain("text-warning");
  });
});

describe("Input and SearchInput", () => {
  it("labels the field and points to its hint", () => {
    const root = mount(() => <Input label="Benutzername" hint="So wie auf der Website" />);
    const input = root.querySelector("input") as HTMLInputElement;
    expect(root.querySelector(`label[for="${input.id}"]`)?.textContent).toBe("Benutzername");
    expect(document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "So wie auf der Website",
    );
  });

  it("focuses the search on its shortcut, but not while someone types elsewhere", () => {
    const root = mount(() => (
      <>
        <input aria-label="Notiz" />
        <SearchInput label="Suchen" shortcut="/" />
      </>
    ));
    const [note, search] = all(root, "input") as HTMLInputElement[];
    note?.focus();
    key(note as Element, "/");
    expect(document.activeElement).toBe(note);
    note?.blur();
    key(document.body, "/");
    expect(document.activeElement).toBe(search);
    expect(search?.getAttribute("aria-keyshortcuts")).toBe("/");
    key(document.body, "x");
  });
});

describe("a field with an error (#326)", () => {
  it("is marked, points to hint and error, and takes the focus when the error comes", () => {
    const [error, setError] = createSignal<string>();
    const root = mount(() => (
      <>
        <button type="submit">Weiter</button>
        <Input label="Benutzername" hint="So wie auf der Website" error={error()} />
      </>
    ));
    const input = root.querySelector("input") as HTMLInputElement;
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    root.querySelector("button")?.focus();
    setError("Gib den Benutzernamen ein.");
    flush();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "So wie auf der Website",
      "Gib den Benutzernamen ein.",
    ]);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe("Gib den Benutzernamen ein.");
    expect(document.activeElement).toBe(input);
    setError(undefined);
    flush();
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });
});

describe("PassphraseInput", () => {
  const field = () => {
    const root = mount(() => (
      <form onSubmit={(event) => event.preventDefault()}>
        <PassphraseInput label="Passphrase" autocomplete="current-password" />
      </form>
    ));
    const input = root.querySelector("input") as HTMLInputElement;
    const button = root.querySelector("button") as HTMLButtonElement;
    const reveal = () => {
      button.click();
      flush();
    };
    return { root, input, button, reveal };
  };

  it("is hidden first, and shows what was typed only while asked to", () => {
    const { input, button, reveal } = field();
    input.value = "Pumpe Kessel";
    expect(input.type).toBe("password");
    expect(button.textContent).toBe("Passphrase aufdecken");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    reveal();
    expect(input.type).toBe("text");
    expect(input.value).toBe("Pumpe Kessel");
    expect(button.textContent).toBe("Passphrase verdecken");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    // For password managers it stays the same field; no spell check sees it while it is text
    expect(input.getAttribute("autocomplete")).toBe("current-password");
    expect(input.getAttribute("spellcheck")).toBe("false");
    reveal();
    expect(input.type).toBe("password");
  });

  it("is hidden again as soon as the form is sent", () => {
    const { root, input, reveal } = field();
    reveal();
    expect(input.type).toBe("text");
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(input.type).toBe("password");
  });
});

/** The text of the options a list shows as chosen */
const chosen = (root: ParentNode) =>
  all(root, '[aria-selected="true"]').map((el) => el.textContent);

describe("List", () => {
  const items = [
    { id: "bank", label: "Sparkasse", description: "weber-haustechnik" },
    { id: "mail", label: "Mail" },
    { id: "wlan", label: "WLAN Büro" },
  ];
  const listed = () => {
    const [selected, setSelected] = createSignal("bank");
    const root = mount(() => (
      <List label="Einträge" items={items} selected={selected()} onSelect={setSelected} />
    ));
    return { root, list: root.querySelector('[role="listbox"]') as HTMLElement };
  };
  it("moves the selection with the arrows, Home and End, and names the active option", () => {
    const { root, list } = listed();
    key(list, "ArrowDown");
    expect(chosen(root)).toEqual(["Mail"]);
    key(list, "End");
    expect(chosen(root)).toEqual(["WLAN Büro"]);
    key(list, "ArrowDown");
    expect(chosen(root)).toEqual(["Sparkasseweber-haustechnik"]);
    key(list, "a");
    expect(
      document.getElementById(list.getAttribute("aria-activedescendant") ?? "")?.textContent,
    ).toContain("Sparkasse");
  });

  it("selects an option on click", () => {
    const { root } = listed();
    (all(root, '[role="option"]')[2] as HTMLElement).click();
    flush();
    expect(chosen(root)).toEqual(["WLAN Büro"]);
  });
  it("renders what an option shows around its text once, not again when keys or clicks read the items", () => {
    const made = vi.fn();
    const [selected, setSelected] = createSignal("bank");
    const root = mount(() => (
      <List
        label="Einträge"
        items={items.map((item) => ({
          ...item,
          leading: () => {
            made(item.id);
            return <span class="lead">{item.id}</span>;
          },
          trailing: item.id === "mail" ? () => <b>ändern</b> : undefined,
        }))}
        selected={selected()}
        onSelect={setSelected}
      />
    ));
    expect(all(root, ".lead").map((el) => el.textContent)).toEqual(["bank", "mail", "wlan"]);
    expect(all(root, "b").map((el) => el.textContent)).toEqual(["ändern"]);
    made.mockClear();
    key(root.querySelector('[role="listbox"]') as HTMLElement, "ArrowDown");
    (all(root, '[role="option"]')[2] as HTMLElement).click();
    flush();
    expect(chosen(root)).toEqual(["wlanWLAN Büro"]);
    expect(made).not.toHaveBeenCalled();
  });
});

// #292
describe("List: longer than the screen", () => {
  const long = Array.from({ length: 100 }, (_, i) => ({
    id: `n${i + 1}`,
    label: `Eintrag ${i + 1}`,
    leading: () => <i>{i + 1}</i>,
  }));
  const options = (root: ParentNode) => all(root, '[role="option"]');
  const places = (root: ParentNode) =>
    options(root).map((el) => [el.getAttribute("aria-posinset"), el.getAttribute("aria-setsize")]);

  it("says every option's place in the whole list, also after one is gone", () => {
    const [shown, setShown] = createSignal(long);
    const root = mount(() => <List label="Einträge" items={shown()} onSelect={() => {}} />);
    expect(places(root)).toEqual(long.map((_, i) => [String(i + 1), "100"]));
    setShown(long.slice(1));
    flush();
    expect(options(root).map((el) => el.textContent)).toEqual(
      long.slice(1).map((item, i) => `${i + 2}${item.label}`),
    );
    expect(places(root)).toEqual(long.slice(1).map((_, i) => [String(i + 1), "99"]));
  });

  it("changes only the option chosen before and the one chosen now", async () => {
    const [selected, setSelected] = createSignal<string | undefined>("n3");
    const root = mount(() => (
      <List label="Einträge" items={long} selected={selected()} onSelect={setSelected} />
    ));
    const changed = new Set<string>();
    const watch = new MutationObserver((records) => {
      for (const { target } of records) changed.add((target as Element).id.split("-").at(-1) ?? "");
    });
    for (const option of options(root)) watch.observe(option, { attributes: true });
    key(root.querySelector('[role="listbox"]') as HTMLElement, "End");
    await vi.waitFor(() => expect([...changed].sort()).toEqual(["n100", "n3"]));
    expect(chosen(root)).toEqual(["100Eintrag 100"]);
    setSelected(undefined);
    flush();
    expect(chosen(root)).toEqual([]);
    watch.disconnect();
  });

  it("gives only the options near the screen what stands before their text", () => {
    const [near, setNear] = createSignal({ from: 0, to: 16 });
    const root = mount(() => (
      <List label="Einträge" items={long} near={near()} onSelect={() => {}} />
    ));
    const marked = () => all(root, "i").map((el) => Number(el.textContent));
    expect(marked()).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    const [first, last] = [options(root)[0], options(root)[99]];
    setNear({ from: 90, to: 100 });
    flush();
    expect(marked()).toContain(100);
    expect(marked()).toContain(91);
    expect(marked()).not.toContain(1);
    // The rows themselves and their text stay: the browser's own search finds and marks them
    expect(options(root)).toHaveLength(100);
    expect([options(root)[0], options(root)[99]]).toEqual([first, last]);
    expect(first?.textContent).toBe("Eintrag 1");
  });
});

describe("Tabs", () => {
  it("shows one panel and moves with left, right, Home and End", () => {
    const changes: string[] = [];
    const root = mount(() => (
      <Tabs
        label="Eintrag"
        onChange={(id) => changes.push(id)}
        tabs={[
          { id: "fields", label: "Felder", content: () => <p>Felder</p> },
          { id: "access", label: "Zugriff", content: () => <p>Zugriff</p> },
          { id: "history", label: "Verlauf", content: () => <p>Verlauf</p> },
        ]}
      />
    ));
    const tabs = all(root, '[role="tab"]');
    const visible = () => all(root, '[role="tabpanel"]:not([hidden])').map((p) => p.textContent);
    expect(visible()).toEqual(["Felder"]);
    key(tabs[0] as Element, "ArrowRight");
    expect(visible()).toEqual(["Zugriff"]);
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    key(tabs[1] as Element, "End");
    key(tabs[2] as Element, "ArrowRight");
    expect(visible()).toEqual(["Felder"]);
    key(tabs[0] as Element, "Enter");
    expect(changes).toEqual(["access", "history", "fields"]);
  });
  it("opens on the initial tab and starts over when the parent gives another", () => {
    const [initial, setInitial] = createSignal("access");
    const root = mount(() => (
      <Tabs
        label="Eintrag"
        initial={initial()}
        tabs={[
          { id: "fields", label: "Felder", content: () => <p>Felder</p> },
          { id: "access", label: "Zugriff", content: () => <p>Zugriff</p> },
        ]}
      />
    ));
    const visible = () => all(root, '[role="tabpanel"]:not([hidden])').map((p) => p.textContent);
    expect(visible()).toEqual(["Zugriff"]);
    key(all(root, '[role="tab"]')[1] as Element, "Home");
    expect(visible()).toEqual(["Felder"]);
    setInitial("fields");
    flush();
    setInitial("access");
    flush();
    expect(visible()).toEqual(["Zugriff"]);
  });
  it("keeps the chosen tab when only the tabs' labels change", () => {
    const [count, setCount] = createSignal(1);
    const root = mount(() => (
      <Tabs
        label="Eintrag"
        tabs={[
          { id: "fields", label: "Felder", content: () => <p>Felder</p> },
          { id: "history", label: `Verlauf (${count()})`, content: () => <p>Verlauf</p> },
        ]}
      />
    ));
    const visible = () => all(root, '[role="tabpanel"]:not([hidden])').map((p) => p.textContent);
    key(all(root, '[role="tab"]')[0] as Element, "End");
    expect(visible()).toEqual(["Verlauf"]);
    setCount(2);
    flush();
    expect(all(root, '[role="tab"]')[1]?.textContent).toBe("Verlauf (2)");
    expect(visible()).toEqual(["Verlauf"]);
  });
});

describe("Combobox", () => {
  it("filters ignoring case and spaces at the ends", () => {
    expect(matching(["Büro", "Buchhaltung", "Persönlich"], " bü ")).toEqual(["Büro"]);
    expect(matching(["Büro", "Buchhaltung"], "")).toEqual(["Büro", "Buchhaltung"]);
  });

  it("filters while typing, moves with the arrows and takes an option with Enter; Esc closes, then clears", () => {
    const taken: string[] = [];
    const root = mount(() => (
      <Combobox
        label="Tresor"
        options={["Persönlich", "Büro", "Buchhaltung"]}
        onChange={(v) => taken.push(v)}
      />
    ));
    const input = root.querySelector('[role="combobox"]') as HTMLInputElement;
    input.value = "bu";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
    expect(all(root, '[role="option"]').map((o) => o.textContent)).toEqual(["Buchhaltung"]);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    key(input, "ArrowDown");
    expect(
      document.getElementById(input.getAttribute("aria-activedescendant") ?? "")?.textContent,
    ).toBe("Buchhaltung");
    key(input, "Enter");
    expect(taken).toEqual(["Buchhaltung"]);
    expect(input.value).toBe("Buchhaltung");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    key(input, "Escape");
    expect(input.value).toBe("");
  });

  it("says when nothing matches", () => {
    const root = mount(() => <Combobox label="Tresor" options={["Büro"]} onChange={() => {}} />);
    const input = root.querySelector('[role="combobox"]') as HTMLInputElement;
    input.value = "xyz";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
    expect(root.textContent).toContain("Keine Treffer");
  });
});

describe("Toasts", () => {
  // #325: it came up under a resting mouse and covered the button there for good
  it("stay for a pointer moved onto them, not for one they came up under nor on a phone", () => {
    const device = { mouse: true };
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: device.mouse && query === "(any-hover: hover)",
    }));
    vi.useFakeTimers();
    try {
      const toasts = createToasts();
      const root = mount(() => <Toaster toasts={toasts} />);
      const region = root.querySelector("section") as HTMLElement;
      const pointer = (type: string) =>
        region.dispatchEvent(new PointerEvent(type, { bubbles: true }));
      toasts.show("Kopiert");
      pointer("pointerenter");
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(0);

      toasts.show("Kopiert");
      pointer("pointerenter");
      pointer("pointermove");
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(1);
      pointer("pointerleave");
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(0);

      device.mouse = false;
      toasts.show("Kopiert");
      pointer("pointermove");
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("expire after a while, but not while held", () => {
    vi.useFakeTimers();
    try {
      const toasts = createToasts();
      const root = mount(() => <Toaster toasts={toasts} />);
      toasts.show("Kopiert");
      flush();
      expect(root.querySelector('[role="status"]')?.textContent).toContain("Kopiert");
      toasts.hold(true);
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(1);
      toasts.hold(false);
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes on its button", () => {
    const toasts = createToasts();
    const root = mount(() => <Toaster toasts={toasts} />);
    toasts.show("Gespeichert", "success");
    flush();
    (root.querySelector('button[aria-label="Schließen"]') as HTMLButtonElement).click();
    flush();
    expect(toasts.toasts()).toEqual([]);
  });
});

describe("Toasts with buttons", () => {
  // #326: with the keyboard one landed on the body, and Tab started over at the top of the page
  it("give the focus back to where it came from, else to the page", () => {
    const toasts = createToasts();
    const root = mount(() => (
      <>
        <main tabindex={-1}>
          <button type="button">Liste</button>
        </main>
        <Toaster toasts={toasts} />
      </>
    ));
    const list = root.querySelector("main button") as HTMLElement;
    const shown = () => [...root.querySelectorAll<HTMLElement>("section button")];
    const undo = { label: "Undo", run: () => {} };
    toasts.show("Weg", "success", undefined, undo);
    flush();
    list.focus();
    shown()[0]?.focus();
    shown()[0]?.click();
    flush();
    expect(document.activeElement).toBe(list);

    toasts.show("Weg", "success", undefined, undo);
    flush();
    shown()[1]?.focus();
    list.remove();
    shown()[1]?.click();
    flush();
    expect(document.activeElement).toBe(root.querySelector("main"));
  });

  // #326: undoing takes longer to reach than reading takes, above all with the keyboard
  it("offer an action once, longer than a message without one stays", () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn();
      const toasts = createToasts();
      const root = mount(() => <Toaster toasts={toasts} />);
      const action = () =>
        [...root.querySelectorAll("button")].find((b) => b.textContent === "Rückgängig");
      toasts.show("Gelöscht", "success", undefined, { label: "Rückgängig", run });
      vi.advanceTimersByTime(TOAST_ACTION_MS - 1);
      flush();
      const button = action();
      button?.click();
      button?.click();
      flush();
      expect(run).toHaveBeenCalledTimes(1);
      expect(toasts.toasts()).toEqual([]);

      toasts.show("Gelöscht", "success", undefined, { label: "Rückgängig", run });
      vi.advanceTimersByTime(TOAST_ACTION_MS);
      flush();
      expect(action()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  // The button that had the focus goes with its message, and no focusout says so
  it("expire again after one was closed with the focus in it", () => {
    vi.useFakeTimers();
    try {
      const toasts = createToasts();
      const root = mount(() => <Toaster toasts={toasts} />);
      const id = toasts.show("Gelöscht");
      flush();
      root.querySelector("button")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      toasts.dismiss(id);
      toasts.show("Wiederhergestellt");
      vi.advanceTimersByTime(TOAST_MS);
      flush();
      expect(toasts.toasts()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Tooltip", () => {
  it("stays open while the pointer rests on it and takes its Esc listener away when it goes", () => {
    vi.useFakeTimers();
    const shown = vi.fn();
    const hidden = vi.fn();
    vi.spyOn(HTMLElement.prototype, "showPopover").mockImplementation(shown);
    vi.spyOn(HTMLElement.prototype, "hidePopover").mockImplementation(hidden);
    let open = false;
    shown.mockImplementation(() => {
      open = true;
    });
    hidden.mockImplementation(() => {
      open = false;
    });
    vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return selector === ":popover-open" ? open : false;
    });
    const removed = vi.spyOn(document, "removeEventListener");
    const root = mount(() => (
      <Tooltip text="Kopieren">{(trigger) => <button type="button" {...trigger} />}</Tooltip>
    ));
    const button = root.querySelector("button") as HTMLElement;
    const tip = root.querySelector('[role="tooltip"]') as HTMLElement;
    button.dispatchEvent(new PointerEvent("pointerenter"));
    button.dispatchEvent(new PointerEvent("pointerleave"));
    tip.dispatchEvent(new PointerEvent("pointerenter"));
    vi.advanceTimersByTime(500);
    expect(open).toBe(true);
    tip.dispatchEvent(new PointerEvent("pointerleave"));
    vi.advanceTimersByTime(500);
    expect(open).toBe(false);
    button.dispatchEvent(new PointerEvent("pointerenter"));
    removed.mockClear();
    dispose();
    dispose = () => {};
    expect(removed).toHaveBeenCalledWith("keydown", expect.any(Function));
    vi.useRealTimers();
  });
});
