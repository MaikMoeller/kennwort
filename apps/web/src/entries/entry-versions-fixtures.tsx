import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { type EntryContent, EXPIRES_FIELD } from "@kennwort/core";
import { createToasts, setLocale, type Toasts } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, vi } from "vitest";
import { createHistory, type HistoryDeps } from "./entry-versions.tsx";

// What the tests of „Frühere Stände …“ share (issue 194): a dialog opened on an entry with two versions

const mounted = { dispose: () => {} };
/** Takes the rendered dialog away at once (a test that renders a second one) */
export const resetDom = () => {
  mounted.dispose();
  document.body.innerHTML = "";
};
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

/** What the tests read of a toast */
type ShownToast = { text: string; tone?: string | undefined };

export const content = (password: string): EntryContent => ({
  type: "login",
  title: "Sparkasse", // i18n-ignore: test data
  fields: [
    { id: "username", name: "Benutzername", value: "jonas", kind: "text" },
    { id: "password", name: "Passwort", value: password, kind: "secret" },
    { id: "totp", name: "Einmalcode", value: "JBSWY3DPEHPK3PXP", kind: "totp" },
    { id: "empty", name: "Leeres Feld", value: "", kind: "text" },
    { id: "note", name: "Notiz", value: "Zeile eins\nZeile zwei", kind: "note" },
    { id: EXPIRES_FIELD, name: "Läuft ab", value: "2027-03-01", kind: "text" }, // i18n-ignore: test data
  ],
  tags: [],
  favorite: false,
  history: [],
});
export const entry = (role: "edit" | "read" | "rotation" = "edit"): ShownEntry =>
  shown({
    idText: "e1",
    vaultIdText: "v1",
    role: role === "read" ? "read" : "edit",
    rotationDue: role === "rotation",
    version: 2,
    content: content("Neu-2027!"), // i18n-ignore: test data
  });
const anna = new Uint8Array(16).fill(1);
const stranger = new Uint8Array(16).fill(2);
export const DAY = Date.UTC(2027, 0, 15, 10, 30);
export const versions = [
  {
    version: 2,
    epoch: 0,
    author: anna,
    seal: "s2",
    storedAt: DAY,
    content: content("Neu-2027!"), // i18n-ignore: test data
  },
  {
    version: 1,
    epoch: 0,
    author: stranger,
    seal: "s1",
    storedAt: DAY - 86_400_000,
    content: content("Rohr-Ventil-2026!"),
  },
];

export const newest = versions[0] as (typeof versions)[number];

export const setup = (
  listed: Awaited<ReturnType<HistoryDeps["history"]>> | undefined,
  role?: "read" | "rotation",
) => {
  setLocale("de", { reload: false });
  const deps = {
    history: vi.fn(async () => listed ?? { ok: true as const, value: { versions, withoutKey: 0 } }),
    restoreVersion: vi.fn(
      async (
        _vault: string,
        id: string,
        _version: number,
        _seal: string,
      ): ReturnType<HistoryDeps["restoreVersion"]> => ({ ok: true, value: id }),
    ),
    personName: (id: Uint8Array) => (id === anna ? "Anna Weber" : null),
  } satisfies HistoryDeps;
  const toasts: Toasts = createToasts();
  const history = createHistory(deps, toasts);
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(() => history.dialog(), root);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((b) =>
      (b.getAttribute("aria-label") ?? b.textContent?.trim())?.includes(name),
    );
  const click = async (name: string) => {
    const found = button(name);
    expect(found, name).toBeDefined();
    found?.click();
    await settle();
  };
  const text = () => document.querySelector("dialog")?.textContent ?? "";
  return {
    deps,
    history,
    toasts: { toasts: (): readonly ShownToast[] => toasts.toasts() },
    settle,
    click,
    button,
    text,
    open: () => history.start(entry(role)),
  };
};
