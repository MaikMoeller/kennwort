import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { ShownFile } from "@kennwort/client/entries/entry-files.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileDeps } from "./file-deps.ts";
import { createFileStore } from "./file-store.ts";
import { work } from "./file-work.ts";
import { type Office, office } from "./files.test-kit.ts";
import { png } from "./images.test-kit.ts";
import type { FileWork } from "./in-worker.ts";

// #195 (P-29): attaching and opening files in the open app, against a server that keeps the order,
// goes away, forgets, or hands out something else than it was given
beforeEach(() => setLocale("de", { reload: false }));

const inThread = ((job, signal) => {
  signal.throwIfAborted();
  // As a message copies it; the test DOM's files cannot be cloned
  return work(job.kind === "open" ? structuredClone(job) : job);
}) as FileWork;
const text = (content: string, name: string) => new File([content], name, { type: "text/plain" });

const filesIn = (o: Office, more: Partial<FileDeps> = {}) => {
  const saved: { name: string; text: string; bytes: Uint8Array }[] = [];
  const toasts = createToasts();
  const store = createFileStore(
    {
      connection: () => ({ fetch: o.fetch, baseUrl: "", token: "t" }),
      contentOf: (entry) => o.store.entries().find((e) => e.idText === entry.id)?.content,
      addFile: o.store.addFile,
      removeFile: o.store.removeFile,
      tickOffFile: o.store.tickOffFile,
      work: inThread,
      save: (bytes, name) => saved.push({ name, text: new TextDecoder().decode(bytes), bytes }),
      decode: async () => ({ close: () => {} }) as ImageBitmap,
      ...more,
    },
    toasts,
  );
  const entry = (): ShownEntry => {
    flush();
    const found = o.store.entries().find((e) => e.idText === o.entryId);
    if (!found) throw new Error("no entry");
    return shown(found);
  };
  const names = () => entry().files?.map((f) => f.name);
  const settled = (step?: string) =>
    vi.waitFor(() => {
      flush();
      const open = store.uploads().map((u) => u.step);
      expect(open).toEqual(step ? [step] : []);
    });
  const first = () => {
    const [file] = entry().files ?? [];
    if (!file) throw new Error("no file");
    return file;
  };
  const failure = () => {
    flush();
    return store.downloads()[0]?.error;
  };
  return { store, saved, toasts, entry, names, settled, first, failure };
};
/** Büro with „Vertrag.txt“ attached to the router */
const withContract = async (more: Partial<FileDeps> = {}) => {
  const o = await office();
  const f = filesIn(o, more);
  f.store.addFiles(f.entry(), [text("Wartung bis 2027", "Vertrag.txt")]);
  await f.settled();
  return { o, ...f };
};

describe("attaching a file", () => {
  it("uploads it whole before the entry names it, one after the other", async () => {
    const o = await office();
    const pushed: string[][] = [];
    const f = filesIn(o, {
      addFile: (...args) => {
        pushed.push([...o.state.asked]);
        return o.store.addFile(...args);
      },
    });
    f.store.addFiles(f.entry(), [text("a", "../a.txt"), text("b", "b.txt")]);
    flush();
    expect(f.store.busy()).toBe(true);
    await f.settled();
    expect(f.names()).toEqual(["a.txt", "b.txt"]);
    expect(pushed.map((asked) => asked.filter((a) => a.startsWith("PUT")).length)).toEqual([1, 2]);
    expect(f.toasts.toasts().map((t) => t.text)).toEqual([
      "a.txt ist angehängt.",
      "b.txt ist angehängt.",
    ]);
    // The name is clean in the entry already, for every other app
    expect(o.store.entries()[0]?.content.fields.at(-2)?.name).toBe("a.txt");
  });

  it("does not even read a file over 25 MiB", async () => {
    const o = await office();
    const f = filesIn(o);
    const read = vi.fn();
    const huge = { name: "Film.mp4", size: 25 * 1024 * 1024 + 1, type: "", arrayBuffer: read };
    f.store.addFiles(f.entry(), [huge as unknown as File]);
    await f.settled("failed");
    expect(f.store.uploads()[0]?.error).toBe("too-large");
    expect(read).not.toHaveBeenCalled();
    f.store.cancel(f.store.uploads()[0]?.key ?? "");
    await f.settled();
    expect(o.state.asked).toEqual([]);
  });

  it("goes on after the connection broke, without sealing it again", async () => {
    const o = await office();
    const sealing = vi.fn(inThread);
    const f = filesIn(o, { work: sealing as unknown as FileWork });
    o.state.down = true;
    f.store.addFiles(f.entry(), [text("a", "a.txt")]);
    await f.settled("failed");
    expect(f.store.uploads()[0]?.error).toBe("unreachable");
    expect(f.store.busy()).toBe(false);
    o.state.down = false;
    f.store.retry(f.store.uploads()[0]?.key ?? "");
    await f.settled();
    expect(f.names()).toEqual(["a.txt"]);
    expect(sealing).toHaveBeenCalledTimes(1);
  });

  it("only saves the entry again when its answer got lost", async () => {
    const o = await office();
    const state = { lost: true };
    const f = filesIn(o, {
      addFile: async (...args) => {
        const saved = await o.store.addFile(...args);
        if (!state.lost) return saved;
        state.lost = false;
        return { ok: false, error: "unreachable" };
      },
    });
    f.store.addFiles(f.entry(), [text("a", "a.txt")]);
    await f.settled("failed");
    f.store.retry(f.store.uploads()[0]?.key ?? "");
    await f.settled();
    expect(f.names()).toEqual(["a.txt"]);
    expect(o.state.asked.filter((a) => a.startsWith("PUT"))).toHaveLength(1);
  });

  it("uploads anew what the server swept before the entry was saved", async () => {
    const o = await office();
    const state = { swept: false };
    const f = filesIn(o, {
      addFile: async (vault, entry, field) => {
        if (state.swept) return o.store.addFile(vault, entry, field);
        state.swept = true;
        o.sweep(vault, entry, field.id.replace("attachment:", ""));
        return o.store.addFile(vault, entry, field);
      },
    });
    f.store.addFiles(f.entry(), [text("a", "a.txt")]);
    await f.settled("failed");
    expect(f.store.uploads()[0]?.error).toBe("missing-file");
    f.store.retry(f.store.uploads()[0]?.key ?? "");
    await f.settled();
    expect(f.names()).toEqual(["a.txt"]);
  });

  it("takes a cancelled one off the server, and leaves the entry alone", async () => {
    const o = await office();
    const f = filesIn(o, { addFile: async () => ({ ok: false, error: "not-saved" }) });
    f.store.addFiles(f.entry(), [text("a", "a.txt")]);
    await f.settled("failed");
    f.store.cancel(f.store.uploads()[0]?.key ?? "");
    await f.settled();
    await vi.waitFor(() => expect(o.state.asked.at(-1)).toMatch(/^DELETE /));
    expect(f.names()).toEqual([]);
  });

  it("ends everything when the app locks", async () => {
    const o = await office();
    const signals: AbortSignal[] = [];
    const hanging = ((_job: unknown, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise(() => {});
    }) as unknown as FileWork;
    const f = filesIn(o, { work: hanging });
    f.store.addFiles(f.entry(), [text("a", "a.txt"), text("b", "b.txt")]);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    f.store.close();
    flush();
    expect(signals[0]?.aborted).toBe(true);
    expect(f.store.uploads()).toEqual([]);
  });
});

describe("opening a file", () => {
  it("saves it under its clean name and overwrites the plaintext", async () => {
    const f = await withContract();
    await f.store.save(f.entry(), f.first());
    expect(f.saved.map(({ name, text: content }) => [name, content])).toEqual([
      ["Vertrag.txt", "Wartung bis 2027"],
    ]);
    expect(f.saved[0]?.bytes.every((byte) => byte === 0)).toBe(true);
    flush();
    expect(f.store.downloads()).toEqual([]);
  });

  it("shows text, and an image as pixels only until it is closed or the app locks", async () => {
    const closed = vi.fn();
    const f = await withContract({
      decode: async () => ({ close: closed }) as unknown as ImageBitmap,
    });
    await f.store.view(f.entry(), f.first());
    flush();
    expect(f.store.shown()).toMatchObject({ kind: "text", text: "Wartung bis 2027" });
    f.store.addFiles(f.entry(), [new File([png(4, 4)], "Plan.png")]);
    await f.settled();
    const plan = f.entry().files?.[1] as ShownFile;
    await f.store.view(f.entry(), plan);
    flush();
    expect(f.store.shown()?.kind).toBe("image");
    expect(closed).not.toHaveBeenCalled();
    f.store.close();
    flush();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(f.store.shown()).toBeUndefined();
  });

  it("shows nothing of a page that calls itself a text", async () => {
    const f = await withContract();
    f.store.addFiles(f.entry(), [text("<svg onload=alert(1)>", "Notiz.txt")]);
    await f.settled();
    await f.store.view(f.entry(), f.entry().files?.[1] as ShownFile);
    expect(f.failure()).toBe("no-preview");
    expect(f.store.shown()).toBeUndefined();
  });

  it("says when the server has it no more, or does not answer", async () => {
    const f = await withContract();
    f.o.state.lie = () => undefined;
    await f.store.save(f.entry(), f.first());
    expect(f.failure()).toBe("missing");
    f.o.state.down = true;
    await f.store.save(f.entry(), f.first());
    expect(f.failure()).toBe("unreachable");
    // Tried again, it opens
    f.o.state.down = false;
    f.o.state.lie = undefined;
    await f.store.save(f.entry(), f.first());
    expect(f.failure()).toBeUndefined();
    expect(f.saved).toHaveLength(1);
  });

  it("gives out no byte of a file the server changed, swapped or cut", async () => {
    const f = await withContract();
    f.store.addFiles(f.entry(), [text("Wartung bis 2099", "Falsch.txt")]);
    await f.settled();
    const [contract, other] = f.entry().files ?? [];
    if (!contract || !other) throw new Error("no files");
    const idOf = (file: ShownFile) => file.fieldId.replace("attachment:", "");
    const seen = new Map<string, Uint8Array>();
    f.o.state.lie = (path, chunk) => {
      seen.set(path.includes(idOf(other)) ? "other" : "contract", chunk);
      return chunk;
    };
    await f.store.save(f.entry(), other);
    f.saved.length = 0;
    const lies: [string, (chunk: Uint8Array) => Uint8Array | undefined][] = [
      ["wrong-digest", (chunk) => chunk.with(100, (chunk[100] ?? 0) ^ 1)],
      ["wrong-digest", () => seen.get("other")],
      ["wrong-size", (chunk) => chunk.slice(0, -1)],
      ["wrong-size", () => new Uint8Array()],
    ];
    for (const [error, lie] of lies) {
      f.o.state.lie = (_path, chunk) => lie(chunk);
      await f.store.save(f.entry(), contract);
      expect(f.failure()).toBe(error);
      await f.store.view(f.entry(), contract);
      expect(f.failure()).toBe(error);
    }
    expect(f.saved).toEqual([]);
    expect(f.store.shown()).toBeUndefined();
  });

  it("reads a shared entry's file through the share", async () => {
    const f = await withContract();
    f.o.state.asked.length = 0;
    await f.store.save({ ...f.entry(), sharedBy: "Anna" }, f.first());
    expect(f.saved).toHaveLength(1);
    expect(f.o.state.asked).toHaveLength(1);
    const { vault, id } = f.entry();
    expect(f.o.state.asked[0]?.startsWith(`GET ${vault}/${id}/attachments/`)).toBe(true);
  });

  it("hands nothing over once it was cancelled or the app locked", async () => {
    const stops: ((bytes: unknown) => void)[] = [];
    const slow = ((job: { kind: string }, signal: AbortSignal) =>
      job.kind === "seal"
        ? inThread(job as never, signal)
        : new Promise((resolve) => stops.push(resolve))) as unknown as FileWork;
    const f = await withContract({ work: slow });
    const bytes = new TextEncoder().encode("Wartung");
    for (const end of [() => f.store.cancelDownload(f.first().fieldId), () => f.store.close()]) {
      const saving = f.store.save(f.entry(), f.first());
      await vi.waitFor(() => expect(stops).toHaveLength(1));
      end();
      stops.pop()?.({ ok: true, bytes });
      await saving;
      expect(f.saved).toEqual([]);
      flush();
      expect(f.store.downloads()).toEqual([]);
    }
    expect(bytes.every((byte) => byte === 0)).toBe(true);
  });
});
