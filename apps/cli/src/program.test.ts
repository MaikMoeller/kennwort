import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findProgram } from "./program.ts";

const root = mkdtempSync(join(tmpdir(), "kennwort-program-"));
const place = (folder: string, name: string, mode: number) => {
  const path = join(root, folder, name);
  mkdirSync(join(root, folder), { recursive: true });
  writeFileSync(path, "#!/bin/sh\n");
  chmodSync(path, mode);
  return path;
};
const first = place("a", "psql", 0o755);
const second = place("b", "psql", 0o755);
const plainFile = place("a", "notes", 0o644);
const later = place("b", "notes", 0o755);
mkdirSync(join(root, "a", "folder"));
const path = `${join(root, "a")}:${join(root, "b")}`;

describe("finding the program", () => {
  it("takes the first one in PATH that can be run", () => {
    expect(findProgram("psql", path, root)).toEqual({ ok: true, value: first });
    expect(findProgram("psql", join(root, "b"), root)).toEqual({ ok: true, value: second });
    expect(findProgram("notes", path, root)).toEqual({ ok: true, value: later });
  });

  it("takes a name with a slash as a path from the current folder, never from PATH", () => {
    expect(findProgram("./a/psql", "", root)).toEqual({ ok: true, value: first });
    expect(findProgram(second, "", root)).toEqual({ ok: true, value: second });
    expect(findProgram("a/none", path, root)).toEqual({ ok: false, error: "program-not-found" });
  });

  it("leaves .. to the system, which goes up from where a link leads", () => {
    const tool = place("real", "tool", 0o755);
    place("here", "tool", 0o755);
    mkdirSync(join(root, "real", "sub"));
    symlinkSync(join(root, "real", "sub"), join(root, "here", "link"));
    const here = join(root, "here");
    for (const found of [
      findProgram("link/../tool", "", here),
      findProgram("tool", "link/..", here),
    ]) {
      expect(found).toEqual({ ok: true, value: `${here}/link/../tool` });
      expect(found.ok && realpathSync.native(found.value)).toBe(tool);
    }
  });

  it("tells what is missing from what cannot be run", () => {
    for (const name of ["none", "folder", ""])
      expect(findProgram(name, path, root)).toEqual({ ok: false, error: "program-not-found" });
    expect(findProgram("psql", undefined, root)).toEqual({
      ok: false,
      error: "program-not-found",
    });
    for (const [name, search] of [
      ["notes", join(root, "a")],
      [plainFile, undefined],
    ] as const)
      expect(findProgram(name, search, root)).toEqual({
        ok: false,
        error: "program-not-executable",
      });
  });
});
