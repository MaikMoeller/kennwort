// @vitest-environment node
/**
 * Review of K-401: the popup bundled @kennwort/ui's Paraglide runtime, which reads and writes
 * localStorage, and the guard over src/ could not see it. The extension now builds with its own
 * runtime (build/paraglide.ts), and every build checks its output (build/check-bundle.ts).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { filesIn, forbiddenInBuild, forbiddenInBundle, usesIn } from "./storage-rules.ts";

const extension = join(import.meta.dirname, "..");
const root = join(extension, "..", "..");

describe("the bundle check", () => {
  it.each([
    'localStorage.getItem("PARAGLIDE_LOCALE")',
    "try{e=window.sessionStorage}catch{}",
    'indexedDB.open("k")',
    "e.storage.local.set({k})",
    "chrome?.storage?.sync.get()",
  ])("catches %s", (code) => {
    expect(forbiddenInBundle(code)).not.toEqual([]);
  });

  it.each(["chrome.storage.session.set({k})", "const localized = 1", "e.syncing"])(
    "lets %s pass",
    (code) => {
      expect(forbiddenInBundle(code)).toEqual([]);
    },
  );

  // #189: the built disk-state.ts is the one place that names the local area, next to its item
  describe("the exception for the kept account state", () => {
    const DISK = 'const n="kennwort-state",r=()=>t(globalThis.chrome?.storage?.local);';

    it("lets the one use pass, in the chunk that names the item", () => {
      expect(forbiddenInBundle(DISK)).toEqual([]);
    });

    it.each([
      ["a second use in the same chunk", `${DISK}chrome?.storage?.local.set({k})`],
      ["a use under another spelling next to it", `${DISK}e.storage.local.set({k})`],
      ["the sync area next to it", `${DISK}chrome?.storage?.sync.get()`],
      ["the use without the item's name", "r=()=>t(globalThis.chrome?.storage?.local)"],
      ["the use with another item", 'n="kennwort-keys",r=()=>t(chrome?.storage?.local)'],
    ])("catches %s", (_name, code) => {
      expect(forbiddenInBundle(code)).not.toEqual([]);
    });

    it("catches a build with the use in two of its files", () => {
      const out = mkdtempSync(join(tmpdir(), "kennwort-bundle-"));
      try {
        writeFileSync(join(out, "a.js"), DISK);
        expect(forbiddenInBuild([join(out, "a.js")], out)).toEqual([]);
        writeFileSync(join(out, "b.js"), DISK);
        expect(forbiddenInBuild([join(out, "a.js"), join(out, "b.js")], out)).not.toEqual([]);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    });
  });

  // #269: the built device-disk.ts is the one place that names the extension's database
  describe("the exception for the remembered account", () => {
    const DEVICE = 'const n="kennwort-remembered",r=()=>globalThis.indexedDB;';
    const DISK = 'const s="kennwort-state",a=()=>t(globalThis.chrome?.storage?.local);';

    it("lets the one use pass, also in one chunk with the kept account state", () => {
      expect(forbiddenInBundle(DEVICE)).toEqual([]);
      expect(forbiddenInBundle(`${DISK}${DEVICE}`)).toEqual([]);
      expect(forbiddenInBundle(`${DEVICE}${DISK}`)).toEqual([]);
    });

    it.each([
      ["a second use in the same chunk", `${DEVICE}globalThis.indexedDB.open("k")`],
      ["a use under another spelling next to it", `${DEVICE}self.indexedDB.open("k")`],
      ["the use without the database's name", "r=()=>globalThis.indexedDB"],
      ["the local area next to it", `${DEVICE}chrome?.storage?.local.set({k})`],
    ])("catches %s", (_name, code) => {
      expect(forbiddenInBundle(code)).not.toEqual([]);
    });

    // A content script with the module in it would write the Secret Key into the page's database
    it("catches a build with the use in two of its files", () => {
      const out = mkdtempSync(join(tmpdir(), "kennwort-bundle-"));
      try {
        writeFileSync(join(out, "popup.js"), DEVICE);
        writeFileSync(join(out, "content.js"), DEVICE);
        const both = [join(out, "popup.js"), join(out, "content.js")];
        expect(forbiddenInBuild(both.slice(0, 1), out)).toEqual([]);
        expect(forbiddenInBuild(both, out)).not.toEqual([]);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    });
  });

  it("catches the localStorage code of the web app's Paraglide runtime", () => {
    const runtime = readFileSync(join(root, "packages/ui/src/paraglide/runtime.js"), "utf8");
    expect(forbiddenInBundle(runtime)).not.toEqual([]);
  });

  it("runs after every build script, for each browser it builds", () => {
    const { scripts } = JSON.parse(readFileSync(join(extension, "package.json"), "utf8"));
    expect(scripts.build).toMatch(/&& bun build\/check-bundle\.ts chrome firefox safari$/);
    expect(scripts["build:chrome"]).toMatch(/&& bun build\/check-bundle\.ts chrome$/);
    expect(scripts["build:firefox"]).toMatch(/&& bun build\/check-bundle\.ts firefox$/);
    expect(scripts["build:safari"]).toMatch(/&& bun build\/check-bundle\.ts safari$/);
  });

  // K-407: Mozilla's linter (what `web-ext lint` runs) checks the Firefox build like
  // addons.mozilla.org does; errors fail the build
  it("lints the Firefox build with addons-linter", () => {
    const { scripts } = JSON.parse(readFileSync(join(extension, "package.json"), "utf8"));
    expect(scripts["lint:firefox"]).toBe("addons-linter --self-hosted dist/firefox");
    expect(scripts.build).toContain("vite build --mode safari && bun run lint:firefox");
    expect(scripts["build:firefox"]).toContain("&& bun run lint:firefox &&");
  });
});

describe("the built extension", () => {
  it("gets its texts from a Paraglide runtime compiled without localStorage", () => {
    const runtime = readFileSync(join(extension, "paraglide/runtime.js"), "utf8");
    expect(runtime).toContain("const TREE_SHAKE_LOCAL_STORAGE_STRATEGY_USED = false;");
  });

  it("ships no store besides chrome.storage.session and the two disk modules, bundled packages included", () => {
    const out = mkdtempSync(join(tmpdir(), "kennwort-extension-build-"));
    try {
      execFileSync("bunx", ["vite", "build", "--outDir", out, "--emptyOutDir"], {
        cwd: extension,
        stdio: "pipe",
      });
      const scripts = filesIn(out, (name) => /\.(js|html)$/.test(name));
      expect(scripts.some((file) => file.includes("popup"))).toBe(true);
      expect(forbiddenInBuild(scripts, out)).toEqual([]);
      // The exceptions are in use: the sealed state and the device's account are kept on the disk
      expect(
        usesIn(scripts, (code) => code.match(/\bstorage\?\.local\b/g) ?? [], out),
      ).toHaveLength(1);
      expect(usesIn(scripts, (code) => code.match(/\bindexedDB\b/g) ?? [], out)).toHaveLength(1);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);
});
