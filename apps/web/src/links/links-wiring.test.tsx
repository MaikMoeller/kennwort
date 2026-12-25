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

it("puts the entry as it is now into the link, changed while the dialog was open", async () => {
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
  const dialog = root.querySelector("dialog");
  expect(dialog).not.toBeNull();
  setEntries([router("Messing-Ventil-42!")]);
  flush();
  expect(root.querySelector("dialog")).toBe(dialog);
  root.querySelector("form")?.requestSubmit();
  flush();
  await vi.waitFor(() => expect(make).toHaveBeenCalled());
  expect(JSON.stringify(make.mock.calls[0]?.[1])).toContain("Messing-Ventil-42!");
});
