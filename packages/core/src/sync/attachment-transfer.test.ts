// Uploading and downloading a file's chunks (#195, P-29): what goes over the wire, in which order,
// and what the client makes of answers it does not expect. The contract runs both against a server.
import { describe, expect, it } from "vitest";
import { cancelAttachment, downloadAttachment, uploadAttachment } from "./attachment-transfer.ts";
import { encodeBytes } from "./bytes.ts";
import { id, vaultId } from "./test/fixtures.ts";

const place = { vaultId, entryId: id(0xe1) };
const file = {
  id: id(0xf1),
  chunks: [new Uint8Array(1024 * 1024 + 41).fill(1), new Uint8Array(8192 + 41).fill(2)],
};
const base = "https://kennwort.test";
const files = `${base}/api/vaults/${encodeBytes(vaultId)}/entries/${encodeBytes(place.entryId)}/attachments`;
const chunk = (index: number) => `${files}/${encodeBytes(file.id)}/chunks/${index}`;
const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

/** A server that gives these answers in turn, and what it was asked */
const answering = (...answers: (() => Response)[]) => {
  const asked: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const answer = answers[asked.length];
    asked.push({ url, init });
    if (!answer) throw new Error(`not expected: ${url}`);
    return answer();
  }) as unknown as typeof globalThis.fetch;
  return { asked, connection: { baseUrl: base, token: "t", fetch } };
};
const urls = (asked: { url: string }[]) => asked.map(({ url }) => url);

describe("uploading (P-29)", () => {
  it("announces the padded length, then sends every chunk in order", async () => {
    const { asked, connection } = answering(
      json({ next: 0 }, 201),
      json({ next: 1 }),
      json({ next: 2 }),
    );
    expect(await uploadAttachment(connection, place, file)).toEqual({ ok: true, value: undefined });
    expect(asked).toEqual([
      {
        url: files,
        init: {
          method: "POST",
          headers: { authorization: "Bearer t", "content-type": "application/json" },
          body: JSON.stringify({ id: encodeBytes(file.id), length: 1024 * 1024 + 8192 }),
        },
      },
      ...file.chunks.map((body, index) => ({
        url: chunk(index),
        init: {
          method: "PUT",
          headers: { authorization: "Bearer t", "content-type": "application/octet-stream" },
          body,
        },
      })),
    ]);
  });

  it("goes on with the chunk the server needs next, or has nothing left to send", async () => {
    const half = answering(json({ next: 1 }), json({ next: 2 }));
    expect((await uploadAttachment(half.connection, place, file)).ok).toBe(true);
    expect(urls(half.asked)).toEqual([files, chunk(1)]);
    const whole = answering(json({ next: 2 }));
    expect((await uploadAttachment(whole.connection, place, file)).ok).toBe(true);
    expect(urls(whole.asked)).toEqual([files]);
  });

  it("says how far it is, and hands every request the way to stop it", async () => {
    const steps: [number, number][] = [];
    const { signal } = new AbortController();
    const { asked, connection } = answering(json({ next: 1 }), json({ next: 2 }));
    const onProgress = (done: number, total: number) => steps.push([done, total]);
    await uploadAttachment(connection, place, file, { signal, onProgress });
    expect(steps).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(asked.map(({ init }) => init.signal)).toEqual([signal, signal]);
  });

  it("names the limit that keeps the file out", async () => {
    for (const limit of ["attachment-size", "attachments", "open-attachments"]) {
      const { connection } = answering(json({ error: "limit", limit }, 403));
      expect(await uploadAttachment(connection, place, file)).toEqual({ ok: false, error: limit });
    }
  });

  it("throws at any other refusal, as every request of the sync does", async () => {
    for (const answer of [
      json({ error: "not-found" }, 404),
      json({ error: "limit", limit: "vaults" }, 403),
      json({ error: "other", limit: "attachments" }, 403),
      json({ next: 0 }, 500),
      json({ next: -1 }),
      json({ next: 0.5 }),
      () => new Response("<html>"),
    ]) {
      const { connection, asked } = answering(answer);
      await expect(uploadAttachment(connection, place, file)).rejects.toThrow("announce");
      expect(asked).toHaveLength(1);
    }
    const { connection, asked } = answering(
      json({ next: 0 }, 201),
      json({ error: "not-found" }, 404),
    );
    await expect(uploadAttachment(connection, place, file)).rejects.toThrow("upload");
    expect(asked).toHaveLength(2);
  });
});

describe("cancelling (P-29)", () => {
  it("deletes the upload, and is done when the server has it no more", async () => {
    const { asked, connection } = answering(
      json({ cancelled: true }),
      json({ error: "not-found" }, 404),
    );
    expect(await cancelAttachment(connection, place, file.id)).toBe(true);
    expect(await cancelAttachment(connection, place, file.id)).toBe(true);
    const init = { method: "DELETE", headers: { authorization: "Bearer t" } };
    const url = `${files}/${encodeBytes(file.id)}`;
    expect(asked).toEqual([
      { url, init },
      { url, init },
    ]);
  });

  it("says when a version names the file, and throws at any other refusal", async () => {
    const claimed = answering(json({ error: "claimed" }, 409));
    expect(await cancelAttachment(claimed.connection, place, file.id)).toBe(false);
    const broken = answering(json({}, 500));
    await expect(cancelAttachment(broken.connection, place, file.id)).rejects.toThrow("cancel");
  });
});

describe("downloading (P-29)", () => {
  const secret = { id: file.id, size: 1024 * 1024 + 1 };
  const bytes = (index: number) => () =>
    new Response(file.chunks[index] as Uint8Array<ArrayBuffer>);
  const init = { headers: { authorization: "Bearer t" } };

  it("asks for as many chunks as the size in the entry has, one after the other", async () => {
    const { asked, connection } = answering(bytes(0), bytes(1));
    expect(await downloadAttachment(connection, place, secret)).toEqual(file.chunks);
    expect(asked).toEqual([
      { url: chunk(0), init },
      { url: chunk(1), init },
    ]);
  });

  it("reads through a share at the address for shared entries", async () => {
    const { asked, connection } = answering(bytes(1));
    const small = { id: file.id, size: 1 };
    expect(await downloadAttachment(connection, place, small, true)).toEqual([file.chunks[1]]);
    expect(urls(asked)).toEqual([
      `${base}/api/shared/${encodeBytes(vaultId)}/${encodeBytes(place.entryId)}/attachments/${encodeBytes(file.id)}/chunks/0`,
    ]);
  });

  it("says how far it is, and hands every request the way to stop it", async () => {
    const steps: [number, number][] = [];
    const { signal } = new AbortController();
    const { asked, connection } = answering(bytes(0), bytes(1));
    const onProgress = (done: number, total: number) => steps.push([done, total]);
    await downloadAttachment(connection, place, secret, false, { signal, onProgress });
    expect(steps).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(asked.map(({ init }) => init.signal)).toEqual([signal, signal]);
  });

  it("gives nothing when the server has the file no more, and throws at any other refusal", async () => {
    const gone = answering(bytes(0), json({ error: "not-found" }, 404));
    expect(await downloadAttachment(gone.connection, place, secret)).toBeUndefined();
    const broken = answering(json({}, 500));
    await expect(downloadAttachment(broken.connection, place, secret)).rejects.toThrow("download");
  });
});
