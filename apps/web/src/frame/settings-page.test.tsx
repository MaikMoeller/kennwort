import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SettingsPage } from "./settings-page.tsx";

let dispose = () => {};

beforeEach(() => setLocale("de", { reload: false }));

afterEach(() => {
  dispose();
  flush();
  document.body.replaceChildren();
  window.history.replaceState(null, "", window.location.pathname);
});

/** The settings while the app still loads: the export joins once the server has answered */
const loading = () => {
  const [answers, setAnswers] = createSignal(0);
  const onImport = vi.fn();
  const links = () => ({
    onLocale: vi.fn(),
    onAddDevice: vi.fn(),
    onImport: answers() >= 0 ? () => onImport(answers()) : undefined,
    onExport: answers() > 0 ? vi.fn() : undefined,
  });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <SettingsPage {...links()} />, root);
  flush();
  const named = (selector: string, name: string) =>
    [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(name));
  const answer = () => {
    setAnswers((n) => n + 1);
    flush();
  };
  return { named, answer, onImport };
};

it("keeps a tab and the focus on it when an answer arrives between press and release", () => {
  const { named, answer } = loading();
  const tab = named('[role="tab"]', "Daten");
  tab?.focus();
  answer();
  expect(named('[role="tab"]', "Daten")).toBe(tab);
  expect(document.activeElement).toBe(tab);
  tab?.click();
  flush();
  expect(tab?.getAttribute("aria-selected")).toBe("true");
});

it("keeps a row of a group too, shows one that joins and opens what the row opens now", () => {
  const { named, answer, onImport } = loading();
  named('[role="tab"]', "Daten")?.click();
  flush();
  const row = named("button", "Importieren");
  expect(named("button", "Exportieren")).toBeUndefined();
  row?.focus();
  answer();
  expect(named("button", "Importieren")).toBe(row);
  expect(document.activeElement).toBe(row);
  expect(named("button", "Exportieren")).toBeDefined();
  row?.click();
  expect(onImport).toHaveBeenCalledExactlyOnceWith(1);
});

it("preserves existing history.state when syncing the chosen tab into the hash", () => {
  const state = { __TSR_key: "2mxn3k", __TSR_index: 1 };
  window.history.replaceState(state, "", window.location.pathname);
  const { named } = loading();
  named('[role="tab"]', "Daten")?.click();
  flush();
  expect(window.location.hash).toBe("#settings-data");
  expect(window.history.state).toEqual(state);
});
