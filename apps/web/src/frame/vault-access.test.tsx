import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { createNavigation, type Navigation } from "../navigation.ts";
import type { ListFilter } from "../routes.ts";
import { EntryList } from "./entry-list.tsx";

// #274: from every open vault one click leads to its people and rights
let dispose = () => {};
let nav: Navigation | undefined;
afterEach(() => {
  dispose();
  nav?.dispose();
  document.body.innerHTML = "";
});

const vaultOf = (idText: string, name: string, people: number) => ({
  idText,
  name,
  log: { members: new Map(Array.from({ length: people }, (_, i) => [String(i), {}])) },
});
const vaults = [vaultOf("own", "Persönlich", 1), vaultOf("a", "Büro", 3), vaultOf("b", "Lager", 1)];

const open = (filter: ListFilter) => {
  setLocale("de", { reload: false });
  window.history.replaceState(null, "", "/entries");
  const navigation = createNavigation(window);
  nav = navigation;
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => (
      <EntryList
        nav={navigation}
        filter={filter}
        selected={undefined}
        toasts={createToasts()}
        vaults={vaults}
        entries={[]}
      />
    ),
    root,
  );
  flush();
  return root;
};
const access = (root: ParentNode) => root.querySelector<HTMLAnchorElement>('a[href$="/access"]');

describe("„Zugriff“ of the open vault", () => {
  it.each([
    ["own", "Zugriff · 1", "Zugriff · 1: wer Persönlich sieht"],
    ["a", "Zugriff · 3", "Zugriff · 3: wer Büro sieht"],
    ["b", "Zugriff · 1", "Zugriff · 1: wer Lager sieht"],
  ])("leads from %s to that vault, not to the first one", (id, text, label) => {
    const root = open({ kind: "vault", id });
    const link = access(root);
    expect(link?.textContent?.trim()).toBe(text);
    // The name read aloud holds the words on screen (WCAG 2.5.3)
    expect(link?.getAttribute("aria-label")).toBe(label);
    link?.click();
    flush();
    expect(window.location.pathname).toBe(`/vaults/${id}/access`);
  });

  it("is not there without an open vault", () => {
    for (const filter of [{ kind: "all" }, { kind: "vault", id: "unknown" }] as const) {
      expect(access(open(filter))).toBeNull();
      dispose();
    }
  });
});
