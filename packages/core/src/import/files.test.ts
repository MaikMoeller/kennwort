import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_SIZE } from "../sync/attachment.ts";
import type { EntryContent, Field } from "../sync/content.ts";
import { imported } from "./entry.ts";
import { ARCHIVE_LIMITS, type FoundFile, fileField, missingFile, withFiles } from "./files.ts";

// #195: which files of a foreign export come along, and which do not
const MIB = 1024 * 1024;
const file = (size: number, more: Partial<FoundFile> = {}): FoundFile => ({
  size,
  read: async () => new Uint8Array(3).fill(7),
  ...more,
});
const entry = (title: string, ...keys: string[]) =>
  imported({
    type: "login",
    title,
    fields: [
      { id: "username", name: "Username", value: "jonas", kind: "text" },
      ...keys.map((key) => fileField(key, `${key}.pdf`)),
    ],
    folders: ["Büro"],
  });
const attached = (content: EntryContent | undefined): Field[] => content?.fields.slice(1) ?? [];
const run = (keys: string[], found: Record<string, FoundFile>) => {
  const result = withFiles([entry("Router", ...keys)], new Map(Object.entries(found)));
  const fields = attached(result.value[0]?.content);
  return { ...result, fields, answers: fields.map((field) => result.files.find(field)) };
};

describe("files of another manager's export", () => {
  it("give the entry a field that opens nothing, each its own across all entries", () => {
    const { value } = withFiles([entry("Router", "a", "a"), entry("WLAN", "a")], new Map());
    expect(value.map(({ content, folders }) => [content.title, folders])).toEqual([
      ["Router", ["Büro"]],
      ["WLAN", ["Büro"]],
    ]);
    expect(value.flatMap(({ content }) => content.fields)).toEqual([
      { id: "username", name: "Username", value: "jonas", kind: "text" },
      { id: "attachment:1", name: "a.pdf", value: "{}", kind: "secret" },
      { id: "attachment:2", name: "a.pdf", value: "{}", kind: "secret" },
      { id: "username", name: "Username", value: "jonas", kind: "text" },
      { id: "attachment:3", name: "a.pdf", value: "{}", kind: "secret" },
    ]);
  });

  it("are found by their key, and read", async () => {
    const { files, fields, answers } = run(["b", "a", "x"], { a: file(1), b: file(2) });
    expect(answers).toEqual([
      { ok: true, value: 2 },
      { ok: true, value: 1 },
      { ok: false, error: "not-in-export" },
    ]);
    expect(await files.read(fields[0] as Field)).toEqual(Uint8Array.of(7, 7, 7));
    expect(await files.read(fields[2] as Field)).toBeUndefined();
    const foreign = missingFile({ id: "attachment:9", name: "x", value: "", kind: "secret" });
    expect(files.find(foreign)).toEqual({ ok: false, error: "not-in-export" });
  });

  it("stay out when larger than the apps attach", () => {
    const { answers } = run(["a", "b"], {
      a: file(MAX_ATTACHMENT_SIZE),
      b: file(MAX_ATTACHMENT_SIZE + 1),
    });
    expect(answers).toEqual([
      { ok: true, value: MAX_ATTACHMENT_SIZE },
      { ok: false, error: "too-large" },
    ]);
  });

  it("count each time an entry names them, up to 1 GiB as padded; a smaller one still fits", () => {
    // 16 MiB is its own padded length: 64 of them are the limit
    const keys = [...Array(63).fill("a"), "b", "a", "c"];
    const small = 4096;
    const { answers } = run(keys, { a: file(16 * MIB), b: file(16 * MIB - small), c: file(small) });
    expect(answers.slice(0, 64).every((one) => one.ok)).toBe(true);
    // Padmé rounds 16 MiB - 4 KiB up to 16 MiB, so nothing is left for c either
    expect(answers.slice(64)).toEqual([
      { ok: false, error: "too-many" },
      { ok: false, error: "too-many" },
    ]);
    const less = run([...Array(63).fill("a"), "a", "c"], { a: file(16 * MIB), c: file(1) });
    expect(less.answers.map((one) => one.ok)).toEqual([...Array(64).fill(true), false]);
    const room = run([...Array(63).fill("a"), "b", "a", "c"], {
      a: file(16 * MIB),
      b: file(8 * MIB),
      c: file(1),
    });
    expect(room.answers.map((one) => one.ok)).toEqual([...Array(64).fill(true), false, true]);
  });

  it("are at most 10,000; those that stay out anyway do not count", () => {
    expect(ARCHIVE_LIMITS.files).toBe(10_000);
    const keys = ["x", ...Array(10_001).fill("a")];
    const { answers } = run(keys, { a: file(0) });
    expect(answers.filter((one) => one.ok)).toHaveLength(10_000);
    expect(answers.at(-1)).toEqual({ ok: false, error: "too-many" });
  });

  it("name what no entry names, where the export gives it a name", () => {
    const { files } = run(["a"], {
      a: file(1, { name: "a.pdf" }),
      b: file(1, { name: "b.pdf", entry: "Bank" }),
      c: file(1, { name: "" }),
      d: file(1),
    });
    expect(files.unplaced).toEqual([
      { name: "b.pdf", entry: "Bank" },
      { name: "", entry: undefined },
    ]);
  });

  it("are overwritten in memory by whoever holds them", () => {
    const held = Uint8Array.of(1, 2);
    withFiles([], new Map(), () => held.fill(0)).files.wipe();
    expect(held).toEqual(new Uint8Array(2));
    expect(withFiles([], new Map()).files.wipe()).toBeUndefined();
  });
});
