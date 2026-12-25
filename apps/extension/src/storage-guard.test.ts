/**
 * Unlocked keys live only in chrome.storage.session (session-keys.ts). The extension writes to no
 * area that reaches the disk, with two exceptions: the account state sealed under AK, a ciphertext,
 * through the one module that names the area (disk-state.ts, #189), and the device's account through
 * the one module that names the database (device-disk.ts, #269). Any other store would end up
 * holding a key sooner or later (AGENTS.md, "Nie"; docs/sicherheitsdesign.md, Key hierarchy).
 * The rules are in build/storage-rules.ts; build/check-bundle.ts applies them to the built code.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEVICE_DISK,
  DISK_STATE,
  filesIn,
  forbiddenInDiskModule,
  forbiddenInSource,
  sourceUsesIn,
  usesIn,
} from "../build/storage-rules.ts";

const isSource = (name: string) =>
  /\.(ts|tsx|js|jsx|html)$/.test(name) && !/\.test\.tsx?$/.test(name);

/** What the guard reports for a folder of sources */
const guard = (dir: string) => sourceUsesIn(filesIn(dir, isSource), `${dir}/`);

/** What the guard reports for one planted source file, in a folder that is gone afterwards */
const planted = (name: string, source: string) => {
  const dir = mkdtempSync(join(tmpdir(), "kennwort-guard-"));
  try {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), source);
    return guard(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const DISK_STATE_MODULE = DISK_STATE.file;
const forbiddenInDiskStateModule = (source: string) => forbiddenInDiskModule(DISK_STATE, source);
const diskStateSource = readFileSync(join(import.meta.dirname, DISK_STATE_MODULE), "utf8");
const deviceDiskSource = readFileSync(join(import.meta.dirname, DEVICE_DISK.file), "utf8");

describe("storage guard", () => {
  it("finds no store but chrome.storage.session and the two disk modules in the extension's sources", () => {
    const root = join(import.meta.dirname, "..");
    expect(filesIn(import.meta.dirname, isSource).length).toBeGreaterThan(3);
    expect(guard(import.meta.dirname)).toEqual([]);
    expect(usesIn([join(root, "popup.html")], forbiddenInSource)).toEqual([]);
  });

  // Review of K-401: chrome.storage held in a variable slipped past. Planted in a folder of its
  // own, not in src/, so a failing run leaves nothing behind for the other tests to trip over.
  it("fails on a source that reaches local storage through an alias of chrome.storage", () => {
    const dir = mkdtempSync(join(tmpdir(), "kennwort-guard-"));
    try {
      writeFileSync(
        join(dir, "planted.ts"),
        "const areas = chrome.storage;\nexport const keep = (key: number[]) => areas.local.set({ key });\n",
      );
      expect(guard(dir)).not.toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // #189: one module may name the local area, once, for the sealed account state
  describe("the exception for the kept account state", () => {
    const ACCESS = "chrome?.storage?.local";

    it("is one module that names the local area exactly once", () => {
      expect(DISK_STATE_MODULE).toBe("disk-state.ts");
      expect(diskStateSource.split(ACCESS)).toHaveLength(2);
      expect(forbiddenInDiskStateModule(diskStateSource)).toEqual([]);
      expect(forbiddenInSource(diskStateSource)).not.toEqual([]);
    });

    it("holds for that file only: the same source under another name or folder fails", () => {
      expect(planted(DISK_STATE_MODULE, diskStateSource)).toEqual([]);
      expect(planted("disk-keys.ts", diskStateSource)).not.toEqual([]);
      expect(planted(`account/${DISK_STATE_MODULE}`, diskStateSource)).not.toEqual([]);
    });

    it.each([
      ["a second use of the local area", `${ACCESS};\nexport const again = () => ${ACCESS};`],
      ["the area under another spelling", "chrome.storage.local.set({ key })"],
      ["the sync area", `${ACCESS};\nchrome?.storage?.sync;`],
      ["the namespace held in a variable", `${ACCESS};\nconst areas = chrome.storage;`],
      ["an alias of the area's name", `${ACCESS};\nareas.local.set({ key });`],
      ["localStorage", `${ACCESS};\nlocalStorage.setItem("k", key);`],
      ["indexedDB", `${ACCESS};\nindexedDB.open("kennwort");`],
      ["no use at all", "export const nothing = 1;"],
    ])("fails on %s in that module", (_name, source) => {
      expect(forbiddenInDiskStateModule(source)).not.toEqual([]);
      expect(planted(DISK_STATE_MODULE, source)).not.toEqual([]);
    });

    // Review of #189: the sources above lack the item's name too and fail for that alone. Here the
    // module is as it is, so only the rule in question can catch what is added to it
    it.each([
      ["a second use of the local area", `export const again = () => globalThis.${ACCESS};`],
      ["the area under another spelling", "chrome.storage.local.set({ key });"],
      ["the area by its name in brackets", "chrome['storage']['local'].set({ key });"],
      ["the area of the browser namespace", "browser.storage.local.set({ key });"],
      ["the sync area", "chrome?.storage?.sync;"],
      ["the managed area", "chrome.storage.managed.get();"],
      ["the namespace held in a variable", "const areas = chrome.storage;"],
      ["an alias of the area's name", "areas.local.set({ key });"],
      ["an area taken out of the namespace", "const { sync } = areas;"],
      ["localStorage", 'localStorage.setItem("k", key);'],
      ["sessionStorage", 'sessionStorage.setItem("k", key);'],
      ["indexedDB", 'indexedDB.open("kennwort");'],
    ])("fails on %s added to the module as it is", (_name, added) => {
      const source = `${diskStateSource}\n${added}\n`;
      expect(forbiddenInDiskStateModule(source)).not.toEqual([]);
      expect(planted(DISK_STATE_MODULE, source)).not.toEqual([]);
    });

    it("fails once the module no longer names the one item it may keep", () => {
      const renamed = diskStateSource.replaceAll('"kennwort-state"', '"kennwort-keys"');
      expect(renamed).not.toBe(diskStateSource);
      expect(forbiddenInDiskStateModule(renamed)).not.toEqual([]);
    });
  });

  // #269: one module may name the extension's database, once, for the device's account
  describe("the exception for the remembered account", () => {
    it("is one module that names the database exactly once", () => {
      expect(DEVICE_DISK.file).toBe("device-disk.ts");
      expect(deviceDiskSource.split("globalThis.indexedDB")).toHaveLength(2);
      expect(planted("device-disk.ts", deviceDiskSource)).toEqual([]);
      expect(forbiddenInSource(deviceDiskSource)).not.toEqual([]);
    });

    it("holds for that file only, and neither disk module may use the other's store", () => {
      expect(planted("device-copy.ts", deviceDiskSource)).not.toEqual([]);
      expect(planted("account/device-disk.ts", deviceDiskSource)).not.toEqual([]);
      expect(planted("device-disk.ts", diskStateSource)).not.toEqual([]);
      expect(planted(DISK_STATE_MODULE, deviceDiskSource)).not.toEqual([]);
    });

    it.each([
      ["a second use of the database", "export const again = () => globalThis.indexedDB;"],
      ["the database under another spelling", 'indexedDB.open("kennwort");'],
      ["the database of the window", 'window.indexedDB.open("kennwort");'],
      ["the local area", "chrome?.storage?.local.set({ key });"],
      ["the area of the browser namespace", "browser.storage.local.set({ key });"],
      ["the sync area", "chrome.storage.sync.set({ key });"],
      ["the namespace held in a variable", "const areas = chrome.storage;"],
      ["localStorage", 'localStorage.setItem("k", key);'],
      ["sessionStorage", 'sessionStorage.setItem("k", key);'],
    ])("fails on %s added to the module as it is", (_name, added) => {
      expect(planted("device-disk.ts", `${deviceDiskSource}\n${added}\n`)).not.toEqual([]);
    });

    it("fails once the module no longer names its database", () => {
      const renamed = deviceDiskSource.replaceAll('"kennwort-remembered"', '"kennwort-keys"');
      expect(renamed).not.toBe(deviceDiskSource);
      expect(planted("device-disk.ts", renamed)).not.toEqual([]);
    });
  });

  it.each([
    "await chrome.storage.local.set({ key })",
    "chrome.storage.sync.get('x')",
    "browser.storage.local.get()",
    "chrome?.storage?.local?.set({})",
    "const local = (globalThis as { chrome?: Chrome }).chrome?.storage?.local;",
    "chrome.storage['local'].set({})",
    "const areas = chrome.storage;",
    "areas.local.set({ key })",
    "const s = browser?.storage",
    "use(chrome.storage)",
    "const { local } = chrome.storage;",
    "const { session } = chrome.storage;",
    "const { session, sync: s } = areas;",
    "chrome['storage'].session",
    "x.managed.get()",
    "window.localStorage.setItem('k', v)",
    "globalThis.sessionStorage",
    "indexedDB.open('kennwort')",
    "self.indexeddb",
  ])("catches %s", (source) => {
    expect(forbiddenInSource(source)).not.toEqual([]);
  });

  it.each([
    "chrome.storage.session.set({ key })",
    "const area = chrome?.storage?.session;",
    "(globalThis as { chrome?: { storage?: { session?: SessionArea } } }).chrome?.storage?.session",
    "const localName = 'x';",
    "const synced = true;",
  ])("lets %s pass", (source) => {
    expect(forbiddenInSource(source)).toEqual([]);
  });
});
