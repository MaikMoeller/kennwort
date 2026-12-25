import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush, onCleanup } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { EntryDetail } from "./entry-detail.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

const entry = (idText: string, title: string) =>
  shown({
    idText,
    vaultIdText: "v1",
    role: "edit",
    version: 1,
    content: { type: "login", title, fields: [], tags: [], favorite: false, history: [] },
  });

/** The pane with the entry `selected`; the files card stands for every dialog opened in the view */
const pane = () => {
  setLocale("de", { reload: false });
  const [entries, setEntries] = createSignal<ShownEntry[]>([
    entry("e1", "Bank"),
    entry("e2", "DATEV"),
  ]);
  const [selected, setSelected] = createSignal("e1");
  const cards = { made: 0, gone: 0 };
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <EntryDetail
        nav={{ go: () => {}, path: () => "/" } as never}
        filter={{ kind: "all" }}
        selected={selected()}
        toasts={createToasts()}
        entries={entries()}
        files={() => {
          cards.made += 1;
          onCleanup(() => {
            cards.gone += 1;
          });
          return <p>Dateien</p>;
        }}
      />
    ),
    root,
  );
  flush();
  return { root, cards, setEntries, setSelected };
};

it("keeps the view of an entry, with what is open in it, when the vaults load anew", () => {
  const { root, cards, setEntries } = pane();
  setEntries([entry("e1", "Hausbank"), entry("e2", "DATEV")]);
  flush();
  expect(root.querySelector("h1")?.textContent).toBe("Hausbank");
  expect(cards).toEqual({ made: 1, gone: 0 });
});

it("makes a new view for another entry, so nothing revealed carries over", () => {
  const { root, cards, setSelected } = pane();
  setSelected("e2");
  flush();
  expect(root.querySelector("h1")?.textContent).toBe("DATEV");
  expect(cards).toEqual({ made: 2, gone: 1 });
});
