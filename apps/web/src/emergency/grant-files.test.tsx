import type { OpenedVault } from "@kennwort/client/emergency/open.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { ReceivedList } from "./grant-lists.tsx";

// #195 (P-29): emergency access opens entries, and the server hands their files to members only: the
// list says so, instead of showing the reference with the file's key as a password
const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

it("names an entry's files as not reachable, and never shows what opens them", () => {
  setLocale("de", { reload: false });
  const vault = {
    name: "Büro",
    entries: [
      {
        content: {
          title: "Router Lager",
          fields: [
            { id: "password", name: "Passwort", value: "Kupfer-17!", kind: "secret" },
            { id: "attachment:a", name: "Netzplan.pdf", value: '{"key":"GEHEIM"}', kind: "secret" },
          ],
        },
      },
    ],
  } as unknown as OpenedVault;
  const received = {
    grant: { scope: "view", waitSeconds: 86_400 },
    releaseAt: 1,
    releasedAt: 1,
  } as never;
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <ReceivedList
        received={[received]}
        now={10}
        busy={false}
        opened={() => [vault]}
        keyOf={() => "a"}
        toasts={createToasts()}
        onRequest={() => {}}
        onOpen={() => {}}
      />
    ),
    root,
  );
  flush();
  expect(root.textContent).toContain("Netzplan.pdf");
  expect(root.textContent).toContain("Über den Notfallzugriff nicht erreichbar");
  for (const reveal of root.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"))
    reveal.click();
  flush();
  expect(root.textContent).toContain("Kupfer-17!");
  expect(root.innerHTML).not.toContain("GEHEIM");
  expect(root.querySelector('[aria-label="Netzplan.pdf kopieren"]')).toBeNull();
});
