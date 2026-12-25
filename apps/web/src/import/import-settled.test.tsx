import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { PreviewStep } from "./import-preview.tsx";
import type { Comparable } from "./preview.ts";

// Issue #339: an import stopped because its answers got lost, and the person imports the file again.
// What the server stored of it is marked as a duplicate first, or it would be there twice
const page = { dispose: () => {} };
afterEach(() => {
  page.dispose();
  document.body.innerHTML = "";
});

const note = (title: string) => ({
  content: { type: "note" as const, title, fields: [], tags: [], favorite: false, history: [] },
  folders: [],
});
const stored = (title: string): Comparable => ({
  id: title,
  type: "note",
  title,
  username: "",
  website: "",
  fields: [],
});

/** The preview of two notes after a lost answer; the test answers the question that follows */
const preview = () => {
  setLocale("de", { reload: false });
  const [existing, setExisting] = createSignal<Comparable[]>([]);
  const [vaults, setVaults] = createSignal([
    { idText: "buero", name: "Büro" },
    { idText: "privat", name: "Privat" },
  ]);
  const imported: ImportWrite[][] = [];
  const asked: ((settled: boolean) => void)[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  page.dispose = render(
    () => (
      <PreviewStep
        entries={[note("Tor"), note("Lager")]}
        unsupported={0}
        passkeysLeftOut={0}
        vaults={vaults()}
        existing={(vault) => (vault === "buero" ? existing() : [])}
        settled={() => new Promise((resolve) => asked.push(resolve))}
        canWrite={true}
        onImport={(_, writes) => imported.push(writes)}
        onBack={() => {}}
      />
    ),
    root,
  );
  flush();
  const start = () => {
    const found = [...root.querySelectorAll("button")].find((b) =>
      b.textContent?.endsWith("importieren"),
    );
    if (!found) throw new Error("no button");
    return found;
  };
  const click = () => {
    start().click();
    flush();
  };
  const answer = async (settled: boolean, there: string[] = []) => {
    setExisting(there.map(stored));
    asked.shift()?.(settled);
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  const titles = () =>
    imported.map((writes) => writes.map((w) => (w.kind === "new" ? w.content.title : "")));
  return { root, start, click, answer, asked, titles, setVaults };
};

it("imports only what the server has not stored, and only once", async () => {
  const p = preview();
  p.click();
  p.click();
  expect(p.asked).toHaveLength(1);
  expect(p.titles()).toEqual([]);
  await p.answer(true, ["Tor"]);
  expect(p.titles()).toEqual([["Lager"]]);
});

it("imports nothing when all of it is there, and says so", async () => {
  const p = preview();
  p.click();
  await p.answer(true, ["Tor", "Lager"]);
  expect(p.titles()).toEqual([]);
  expect(p.root.textContent).toContain("2 Einträge gibt es schon");
  expect(p.start().disabled).toBe(true);
});

it("imports nothing while the server does not answer, says so, and can be tried again", async () => {
  const p = preview();
  p.click();
  await p.answer(false);
  expect(p.titles()).toEqual([]);
  expect(p.root.querySelector("[role=alert]")?.textContent).toContain("Verbindung zum Server");
  expect(p.start().disabled).toBe(false);
  p.click();
  await p.answer(true);
  expect(p.titles()).toEqual([["Tor", "Lager"]]);
  expect(p.root.querySelector("[role=alert]")?.textContent ?? "").toBe("");
});

it("keeps the vault while it asks, and imports nothing if that one is gone by then", async () => {
  const p = preview();
  const select = p.root.querySelector("select") as HTMLSelectElement;
  expect(select.disabled).toBe(false);
  p.click();
  expect(select.disabled).toBe(true);
  p.setVaults([{ idText: "privat", name: "Privat" }]);
  flush();
  await p.answer(true, ["Tor"]);
  expect(p.titles()).toEqual([]);
  expect(select.disabled).toBe(false);
});

it("imports nothing once the person has left the preview", async () => {
  const p = preview();
  p.click();
  page.dispose();
  await p.answer(true);
  expect(p.titles()).toEqual([]);
});
