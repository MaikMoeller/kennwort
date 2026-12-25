import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { EntryContent } from "@kennwort/core";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Download, Shown } from "./downloads.ts";
import type { FileStore } from "./file-store.ts";
import { FilesCard } from "./files-card.tsx";
import type { Upload } from "./uploads.ts";

// #195: the card „Dateien“ in the entry's detail; what it does with bytes is tested in
// file-store.test.ts, the real worker, canvas and choice of files in e2e/files.spec.ts
const mounted = { dispose: () => {} };
beforeEach(() => setLocale("de", { reload: false }));
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

const reference = (size: number) =>
  JSON.stringify({
    version: 1,
    id: "A".repeat(22),
    key: "A".repeat(43),
    digest: "A".repeat(43),
    type: "",
    size,
  });
const field = (id: string, name: string, value = reference(2048)) => ({
  id: `attachment:${id}`,
  name,
  value,
  kind: "secret" as const,
});
const entry = (
  fields: ReturnType<typeof field>[],
  role: "read" | "edit" = "edit",
  more: Partial<EntryContent> = {},
): ShownEntry =>
  shown({
    idText: "e1",
    vaultIdText: "v1",
    role,
    version: 1,
    content: {
      type: "login",
      title: "Router",
      fields,
      tags: [],
      favorite: false,
      history: [],
      ...more,
    },
  });

const card = (of: ShownEntry, more: Partial<FileStore> = {}, offline = false) => {
  const [uploads, setUploads] = createSignal<Upload[]>([]);
  const [downloads, setDownloads] = createSignal<Download[]>([]);
  const [onScreen, setOnScreen] = createSignal<Shown>();
  const calls = {
    addFiles: vi.fn(),
    retry: vi.fn(),
    cancel: vi.fn(),
    cancelDownload: vi.fn(),
    save: vi.fn(),
    view: vi.fn(),
    removeFile: vi.fn(async () => ({ ok: true as const, value: "e1" })),
    tickOffFile: vi.fn(async () => ({ ok: true as const, value: "e1" })),
    closeShown: () => void setOnScreen(undefined),
  };
  const store = {
    uploads,
    downloads,
    shown: onScreen,
    canSave: true,
    ...calls,
    ...more,
  } as unknown as FileStore;
  const toasts = createToasts();
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <FilesCard entry={of} host={{ deps: {} as never, store }} offline={offline} toasts={toasts} />
    ),
    root,
  );
  flush();
  const button = (label: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const named = (text: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  return { root, calls, toasts, setUploads, setDownloads, setOnScreen, button, named };
};
const upload = (more: Partial<Upload>): Upload => ({
  key: "upload-0",
  entry: "e1",
  name: "Plan.png",
  size: 3 * 1024 * 1024,
  step: "waiting",
  percent: 0,
  ...more,
});

describe("the files of an entry", () => {
  it("names each with its size and what can be done with it, and never shows its key", () => {
    const c = card(entry([field("a", "Vertrag.pdf"), field("b", "Plan.png")]));
    expect(c.root.textContent).toContain("Vertrag.pdf2 KiB");
    expect(c.root.innerHTML).not.toContain("AAAA");
    c.button("Vertrag.pdf herunterladen")?.click();
    expect(c.calls.save.mock.calls[0]?.[1]).toMatchObject({ fieldId: "attachment:a" });
    // No look at a PDF: it can only be saved
    expect(c.button("Vertrag.pdf ansehen")).toBeNull();
    c.button("Plan.png ansehen")?.click();
    expect(c.calls.view).toHaveBeenCalledTimes(1);
  });

  it("lets a reader open files, but neither attach nor delete one", () => {
    const c = card(entry([field("a", "Vertrag.pdf")], "read"));
    expect(c.button("Vertrag.pdf herunterladen")).not.toBeNull();
    expect(c.button("Vertrag.pdf löschen")).toBeNull();
    expect(c.named("Datei hinzufügen")).toBeUndefined();
  });

  it("says offline why nothing works, and holds every button back", () => {
    const c = card(entry([field("a", "Vertrag.pdf")]), {}, true);
    expect(c.root.querySelector('[role="note"]')?.textContent).toContain("Offline");
    expect(c.button("Vertrag.pdf herunterladen")?.disabled).toBe(true);
    expect(c.button("Vertrag.pdf löschen")?.disabled).toBe(true);
    expect(c.named("Datei hinzufügen")?.disabled).toBe(true);
  });

  it("says why a file cannot be opened, and still lets it be deleted", () => {
    const c = card(entry([field("a", "Alt.pdf", '{"version":2}'), field("b", "Neu.pdf", "x")]));
    expect(c.root.textContent).toContain("Aktualisiere die App");
    expect(c.root.textContent).toContain("beschädigt");
    expect(c.button("Alt.pdf herunterladen")).toBeNull();
    expect(c.button("Neu.pdf löschen")).not.toBeNull();
  });

  it("shows how far an upload is, and lets it be cancelled or tried again", () => {
    const c = card(entry([]));
    c.setUploads([upload({ step: "uploading", percent: 40 })]);
    flush();
    expect(c.root.textContent).toContain("3 MiB · wird hochgeladen, 40 %");
    expect(c.root.querySelector("progress")?.value).toBe(40);
    c.button("Plan.png abbrechen")?.click();
    expect(c.calls.cancel).toHaveBeenCalledWith("upload-0");
    c.setUploads([upload({ step: "failed", error: "attachments" })]);
    flush();
    expect(c.root.querySelector('[role="alert"]')?.textContent).toContain("Speicher eurer Firma");
    c.button("Plan.png noch einmal versuchen")?.click();
    expect(c.calls.retry).toHaveBeenCalledWith("upload-0");
    c.setUploads([upload({ step: "failed", error: "too-large" })]);
    flush();
    expect(c.root.querySelector('[role="alert"]')?.textContent).toContain("größer als 25 MiB");
    expect(c.button("Plan.png noch einmal versuchen")).toBeNull();
    // Another entry's upload is not shown here
    c.setUploads([upload({ entry: "e2" })]);
    flush();
    expect(c.root.textContent).not.toContain("Plan.png");
  });
});

describe("files that were deleted or are to change", () => {
  it("lists the files taken out of the entry apart, as long as they can be opened", () => {
    const now = Math.floor(Date.now() / 1000);
    // Another file than the one it has: what counts is the ID in the reference
    const { name, value, id } = field(
      "a",
      "Alt.txt",
      reference(2048).replace("A".repeat(22), `${"B".repeat(21)}A`),
    );
    const item = {
      fieldId: id,
      value: JSON.stringify({ name, reference: value }),
      replacedAt: now,
    };
    const removed = entry([field("b", "Neu.txt")], "edit", { history: [item] });
    const c = card(removed);
    const earlier = c.root.querySelector('ul[aria-label="Frühere Dateien"]');
    expect(earlier?.textContent).toContain("Alt.txt");
    expect(earlier?.textContent).toContain("gelöscht am");
    expect(c.root.querySelector('ul[aria-label="Dateien"]')?.textContent).not.toContain("Alt.txt");
    expect(c.root.innerHTML).not.toContain("AAAA");
    expect(c.button("Alt.txt löschen")).toBeNull();
    c.button("Alt.txt herunterladen")?.click();
    expect(c.calls.save.mock.calls[0]?.[1]).toMatchObject({ fieldId: "attachment:a" });
    mounted.dispose();
    // Through a share the server gives only the files the entry names now
    const shared = card({ ...removed, sharedBy: "Jonas" });
    expect(shared.root.textContent).not.toContain("Alt.txt");
  });

  it("offers to tick off a file someone who left could read, only to who may edit", async () => {
    const toChange = [{ account: "MMMM", at: 5, fields: ["attachment:a", "password"] }];
    const files = [field("a", "Vertrag.pdf"), field("b", "Plan.png")];
    const c = card(entry(files, "edit", { toChange }));
    const label = (name: string) => `${name} abhaken: bleibt, wie sie ist`;
    expect(c.button(label("Plan.png"))).toBeNull();
    c.button(label("Vertrag.pdf"))?.click();
    expect(c.calls.tickOffFile).toHaveBeenCalledWith("v1", "e1", "attachment:a");
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    expect(c.toasts.toasts().map((t) => t.text)).toEqual(["Vertrag.pdf ist abgehakt."]);
    mounted.dispose();
    const reader = card(entry(files, "read", { toChange }));
    expect(reader.root.textContent).toContain("zum Ändern");
    expect(reader.button(label("Vertrag.pdf"))).toBeNull();
  });
});

describe("what can be done with a file", () => {
  it("says when a file was tampered with", () => {
    const c = card(entry([field("a", "Vertrag.pdf")]));
    c.setDownloads([
      { key: "attachment:a", entry: "e1", step: "failed", percent: 0, error: "wrong-digest" },
    ]);
    flush();
    expect(c.root.querySelector('[role="alert"]')?.textContent).toContain("nicht bestanden");
  });

  it("asks before it deletes a file, and says so when it is done", async () => {
    const c = card(entry([field("a", "Vertrag.pdf")]));
    c.button("Vertrag.pdf löschen")?.click();
    flush();
    expect(document.querySelector('dialog[role="alertdialog"]')?.textContent).toContain(
      "„Vertrag.pdf“ verschwindet",
    );
    expect(c.calls.removeFile).not.toHaveBeenCalled();
    c.named("Löschen")?.click();
    await vi.waitFor(() => {
      flush();
      expect(c.toasts.toasts().map((t) => t.text)).toEqual(["Vertrag.pdf ist gelöscht."]);
    });
    expect(c.calls.removeFile).toHaveBeenCalledWith("v1", "e1", "attachment:a");
  });

  it("takes files dropped on it, and keeps the browser from opening any dropped beside it", () => {
    const c = card(entry([]));
    const dropped = (target: EventTarget, type = "drop") => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const file = new File(["x"], "Plan.png");
      Object.assign(event, { dataTransfer: { types: ["Files"], files: [file] } });
      target.dispatchEvent(event);
      return event;
    };
    const section = c.root.querySelector("section") as HTMLElement;
    dropped(section, "dragover");
    flush();
    expect(c.root.textContent).toContain("Dateien hier ablegen");
    expect(dropped(section).defaultPrevented).toBe(true);
    expect(c.calls.addFiles).toHaveBeenCalledTimes(1);
    expect(dropped(document.body).defaultPrevented).toBe(true);
    expect(c.calls.addFiles).toHaveBeenCalledTimes(1);
  });

  it("shows text as text, whatever is in it", () => {
    const c = card(entry([field("a", "Notiz.txt")]));
    const text = "a <img src=x onerror=alert(1)>";
    c.setOnScreen({ entry: "e1", name: "Notiz.txt", kind: "text", text });
    flush();
    expect(document.querySelector("dialog pre")?.textContent).toBe(text);
    expect(document.querySelector("dialog img, dialog iframe")).toBeNull();
  });

  it("says in the mobile app that saving works in the browser", () => {
    const c = card(entry([field("a", "Vertrag.pdf")]), { canSave: false });
    expect(c.button("Vertrag.pdf herunterladen")).toBeNull();
    expect(c.root.textContent).toContain("Speichern geht im Browser");
  });
});
