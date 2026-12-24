import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import data from "./demo.json";

// #178: no name of the demo may show outside it. The real app starts at main.tsx; nothing it
// imports, however far down, may be the demo's data or code, or name its company
const SRC = import.meta.dirname;
const CLIENT = resolve(SRC, "../../../packages/client/src");

const importsOf = (file: string) =>
  [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)].map(
    (found) => found[1] ?? "",
  );
const fileOf = (from: string, name: string) =>
  name.startsWith(".")
    ? resolve(dirname(from), name)
    : name.startsWith("@kennwort/client/")
      ? resolve(CLIENT, name.slice("@kennwort/client/".length))
      : undefined;

const reached = (start: string): Set<string> => {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    for (const name of importsOf(file)) {
      const next = fileOf(file, name);
      if (next) visit(next);
    }
  };
  visit(start);
  return seen;
};
const isDemo = (file: string) => /\/demo(\/|[-.])/.test(file.slice(SRC.length));

describe("demo data", () => {
  it("is out of reach of the real app", () => {
    const files = reached(resolve(SRC, "main.tsx"));
    // The walk works: it reaches the settings and the client's policy
    expect(files).toContain(resolve(SRC, "frame/settings-page.tsx"));
    expect(files).toContain(resolve(CLIENT, "policy/policy.ts"));
    expect([...files].filter(isDemo)).toEqual([]);
  });

  it("is found by the same walk from the demo's own page", () => {
    expect([...reached(resolve(SRC, "demo/main.tsx"))].filter(isDemo)).toContain(
      resolve(SRC, "demo.json"),
    );
  });

  it("is not typed into the real app's code either", () => {
    const names = [data.company.name, data.company.user];
    const naming = [...reached(resolve(SRC, "main.tsx"))].filter((file) => {
      const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      return names.some((name) => code.includes(name));
    });
    expect(naming).toEqual([]);
  });
});
