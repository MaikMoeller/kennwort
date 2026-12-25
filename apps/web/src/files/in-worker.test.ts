import type { AttachmentPlace } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { type Answer, movedWith, type OpenJob, type SealJob, work } from "./file-work.ts";
import { inWorker } from "./in-worker.ts";

const place: AttachmentPlace = { vaultId: new Uint8Array(16), entryId: new Uint8Array(16) };
const text = "Wartungsvertrag";
const sealing = (): SealJob => ({ kind: "seal", file: new Blob([text]), place });
const never = new AbortController().signal;

/** A worker as the browser runs it, in this thread; `alive` says whether it was ended */
const worker = (does: (job: SealJob | OpenJob) => Promise<Answer> = work) => {
  const it = {
    alive: true,
    onmessage: null as ((event: MessageEvent) => unknown) | null,
    onerror: null as (() => unknown) | null,
    onmessageerror: null,
    terminate: () => {
      it.alive = false;
    },
    postMessage: (job: unknown) => {
      void does(job as SealJob).then(
        (answer) => it.alive && it.onmessage?.(new MessageEvent("message", { data: answer })),
        () => it.onerror?.(),
      );
    },
  };
  return it;
};
const runWith = (one: ReturnType<typeof worker>) => inWorker(() => one as never);

describe("the worker for attached files (#195)", () => {
  it("seals a file and opens it again, each in a worker that is ended", async () => {
    const [first, second] = [worker(), worker()];
    const sealed = await runWith(first)(sealing(), never);
    if (!sealed.ok) throw new Error(sealed.error);
    expect(first.alive).toBe(false);
    const { secret, chunks } = sealed;
    const job: OpenJob = { kind: "open", secret, place, chunks };
    const opened = await runWith(second)(job, never);
    if (!opened.ok) throw new Error(opened.error);
    expect(new TextDecoder().decode(opened.bytes)).toBe(text);
    expect(second.alive).toBe(false);
    // The worker's copy of the key does not stay
    expect(secret.key.every((byte) => byte === 0)).toBe(true);
  });

  it("overwrites the file it read", async () => {
    const read = new TextEncoder().encode(text);
    const file = { arrayBuffer: async () => read.buffer } as unknown as Blob;
    expect((await work({ kind: "seal", file, place })).ok).toBe(true);
    expect(read.every((byte) => byte === 0)).toBe(true);
  });

  it("is ended at once when the person cancels or the app locks", async () => {
    const stopping = new AbortController();
    const hanging = worker(() => new Promise(() => {}));
    const running = runWith(hanging)(sealing(), stopping.signal);
    stopping.abort();
    await expect(running).rejects.toThrow();
    expect(hanging.alive).toBe(false);
    await expect(runWith(worker())(sealing(), stopping.signal)).rejects.toThrow();
  });

  it("says when it cannot start, and when the file cannot be read", async () => {
    const broken = worker(() => Promise.reject(new Error("404")));
    expect(await runWith(broken)(sealing(), never)).toEqual({ ok: false, error: "no-worker" });
    expect(broken.alive).toBe(false);
    const file = { arrayBuffer: () => Promise.reject(new Error("gone")) } as unknown as Blob;
    expect(await runWith(worker())({ kind: "seal", file, place }, never)).toEqual({
      ok: false,
      error: "unreadable-file",
    });
  });

  it("moves the file and its chunks over without a copy", async () => {
    const sealed = await work(sealing());
    if (!sealed.ok || !("chunks" in sealed)) throw new Error("not sealed");
    expect(movedWith(sealed)).toEqual(sealed.chunks.map((chunk) => chunk.buffer));
    expect(movedWith({ ok: false, error: "wrong-digest" })).toEqual([]);
  });
});
