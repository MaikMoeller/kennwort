import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseEnvFile, readEnvFile } from "./env-file.ts";

const pairs = (text: string) => {
  const parsed = parseEnvFile(text);
  return parsed.ok ? parsed.value : `line ${parsed.line}`;
};

describe("the format of an env file", () => {
  it("is NAME=value per line; empty lines and lines starting with # count for nothing", () => {
    expect(pairs("# DATEV\n\nA=1\n  # indented\nB_2=zwei drei\r\n")).toEqual([
      ["A", "1"],
      ["B_2", "zwei drei"],
    ]);
  });

  it("drops spaces around the value and one pair of quotes, and interprets nothing inside", () => {
    expect(pairs(`A= x \nB=" x "\nC='it"s'\nD="a\\nb"\nE=\nF=""`)).toEqual([
      ["A", "x"],
      ["B", " x "],
      ["C", 'it"s'],
      ["D", "a\\nb"],
      ["E", ""],
      ["F", ""],
    ]);
  });

  it("replaces no variables, runs no commands and knows no comment after a value", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell's variable, not a template
    const literal = "$HOME ${HOME} $(id) `id` # rest";
    expect(pairs(`A=${literal}\nB=a=b`)).toEqual([
      ["A", literal],
      ["B", "a=b"],
    ]);
  });

  it.each([
    ["A=1\nno equals sign", 2],
    ["export A=1", 1],
    ["1A=1", 1],
    ["A =1", 1],
    ["=1", 1],
    ['A="open', 1],
    ["A='", 1],
    ["A=1\n\nB=x\0y", 3],
  ])("refuses %j and names the line", (text, line) => {
    expect(parseEnvFile(text)).toEqual({ ok: false, line });
  });
});

describe("reading an env file", () => {
  const folder = mkdtempSync(join(tmpdir(), "kennwort-env-"));
  const uid = process.getuid?.() ?? 0;
  const file = (name: string, content: string | Uint8Array, mode = 0o644) => {
    const path = join(folder, name);
    writeFileSync(path, content);
    chmodSync(path, mode);
    return path;
  };

  it("takes one's own file, also through a link", () => {
    const path = file("own", "A=1");
    symlinkSync(path, join(folder, "link"));
    for (const each of [path, join(folder, "link")])
      expect(readEnvFile(each, uid)).toEqual({ ok: true, value: [["A", "1"]] });
  });

  it.each([0o664, 0o646])("refuses one that others may write (%o)", (mode) => {
    const path = file(`writable-${mode}`, "LD_PRELOAD=/tmp/evil.so", mode);
    expect(readEnvFile(path, uid)).toEqual({ ok: false, problem: "writable" });
  });

  // Root's files count as one's own (as in ssh), so this needs a file of a third user
  it.runIf(uid === 0)("refuses one that belongs to someone else", () => {
    const path = file("foreign", "LD_PRELOAD=/tmp/evil.so");
    expect(spawnSync("chown", ["65534", path]).status).toBe(0);
    expect(readEnvFile(path, 0)).toEqual({ ok: false, problem: "foreign" });
    expect(readEnvFile(path, 65534).ok).toBe(true);
  });

  it("refuses a folder, a pipe without waiting on it, and what is not there", () => {
    const pipe = join(folder, "pipe");
    expect(spawnSync("mkfifo", ["-m", "600", pipe]).status).toBe(0);
    expect(readEnvFile(folder, uid)).toEqual({ ok: false, problem: "not-a-file" });
    expect(readEnvFile(pipe, uid)).toEqual({ ok: false, problem: "not-a-file" });
    expect(readEnvFile(join(folder, "none"), uid)).toEqual({ ok: false, problem: "unreadable" });
  });

  it("names the line of a mistake, and refuses text that is not UTF-8", () => {
    expect(readEnvFile(file("bad", "A=1\ngeheim"), uid)).toEqual({
      ok: false,
      problem: "format",
      line: 2,
    });
    expect(readEnvFile(file("latin1", new Uint8Array([65, 61, 0xfc])), uid)).toEqual({
      ok: false,
      problem: "not-utf8",
    });
  });
});
