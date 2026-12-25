import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { LinkApi } from "@kennwort/client/session/links-api.ts";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { Session } from "../session/session.ts";
import * as links from "./links.ts";
import { createLinks } from "./links-wiring.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  vi.restoreAllMocks();
  mounted.dispose();
  document.body.innerHTML = "";
});

const router = (password: string) =>
  shown({
    idText: "e1",
    vaultIdText: "v1",
    role: "edit",
    version: 1,
    content: {
      type: "login",
      title: "Router",
      fields: [{ id: "password", name: "Passwort", value: password, kind: "secret" }],
      tags: [],
      favorite: false,
      history: [],
    },
  });

/** The dialog of the router's one-time link, with the entries as they change behind it */
const openDialog = () => {
  setLocale("de", { reload: false });
  const make = vi.spyOn(links, "makeLink").mockResolvedValue({ ok: false, error: "failed" });
  const first = router("Kupfer-Rohr-17!");
  const [entries, setEntries] = createSignal<ShownEntry[]>([first]);
  const wiring = createLinks({} as LinkApi, { opened: () => undefined } as unknown as Session);
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(() => wiring.dialog(entries), root);
  wiring.start(first);
  flush();
  const dialog = () => root.querySelector("dialog");
  const passphrase = () => root.querySelector<HTMLInputElement>('input[type="password"]');
  const typed = passphrase();
  if (!typed) throw new Error("no passphrase field");
  typed.value = "Ahorn 12";
  typed.dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
  return {
    make,
    dialog,
    passphrase,
    button: () => root.querySelector<HTMLButtonElement>('button[type="submit"]'),
    load: (now: ShownEntry[]) => {
      setEntries(now);
      flush();
    },
    submit: () => {
      root.querySelector("form")?.requestSubmit();
      flush();
    },
  };
};

const CHANGED = "Der Eintrag wurde inzwischen geändert.";
const GONE = "Diesen Eintrag gibt es nicht mehr.";

it("puts the entry as it is now into the link, and says that it changed meanwhile", async () => {
  const { make, dialog, passphrase, load, submit } = openDialog();
  const before = dialog();
  load([router("Kupfer-Rohr-17!")]);
  expect(before?.textContent).not.toContain(CHANGED);
  load([router("Messing-Ventil-42!")]);
  expect(dialog()).toBe(before);
  expect(dialog()?.textContent).toContain(CHANGED);
  expect(passphrase()?.value).toBe("Ahorn 12");
  submit();
  await vi.waitFor(() => expect(make).toHaveBeenCalled());
  expect(JSON.stringify(make.mock.calls[0]?.[1])).toContain("Messing-Ventil-42!");
});

it("makes no link of an entry that is gone, says so, and goes on once it is back", () => {
  const { make, dialog, passphrase, button, load, submit } = openDialog();
  load([]);
  expect(dialog()?.textContent).toContain(GONE);
  expect(button()?.disabled).toBe(true);
  submit();
  expect(make).not.toHaveBeenCalled();
  load([router("Kupfer-Rohr-17!")]);
  expect(dialog()?.textContent).not.toContain(GONE);
  expect(passphrase()?.value).toBe("Ahorn 12");
  submit();
  expect(make).toHaveBeenCalledTimes(1);
});
