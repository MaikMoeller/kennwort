// #278: the texts and pictures for the stores stay in step with the manifest and within the stores'
// limits (sources: apps/extension/store/README.md, "Sources")
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ICONS, manifest, WEB_PAGES } from "./manifest.ts";

const app = join(import.meta.dirname, "..");
const read = (...path: string[]) => readFileSync(join(app, ...path), "utf8");
const chrome = manifest("chrome") as unknown as { permissions: string[] };

/** Width and height from a PNG's header (PNG specification, 11.2.2 IHDR) */
const pngSize = (...path: string[]) => {
  const bytes = readFileSync(join(app, ...path));
  expect(bytes.toString("latin1", 1, 4)).toBe("PNG");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

describe.each(["de", "en"])("the store texts (%s)", (language) => {
  const { extension_name, extension_description } = JSON.parse(
    read("public", "_locales", language, "messages.json"),
  ) as Record<string, { message: string }>;

  it("keep to the length Chrome and Firefox allow", () => {
    // Chrome: 75 for the name, 132 for the description in the manifest; Firefox: 250 for the summary
    expect(extension_name?.message.length).toBeLessThanOrEqual(75);
    expect(extension_description?.message.length).toBeLessThanOrEqual(132);
  });

  it("have four screenshots of 1280 × 800", () => {
    const names = readdirSync(join(app, "store", "images")).filter((name) =>
      name.startsWith(`${language}-`),
    );
    expect(names).toHaveLength(4);
    for (const name of names) expect(pngSize("store", "images", name)).toEqual([1280, 800]);
  });
});

it("gives a reason for every permission in the manifest and for no other", () => {
  const text = read("store", "privacy.md");
  const section = text.slice(text.indexOf("## Permissions"), text.indexOf("## Remote code"));
  const reasons = [...section.matchAll(/^### (.+)\n\n(.+)$/gm)].map(([, title]) => title);
  const hosts = `Host access (content scripts on ${WEB_PAGES.map((page) => `\`${page}\``).join(" and ")})`;
  expect(reasons).toEqual([...chrome.permissions.map((name) => `\`${name}\``), hosts]);
});

it("states the data collection the Firefox manifest declares", () => {
  const { gecko } = (
    manifest("firefox") as unknown as {
      browser_specific_settings: {
        gecko: { data_collection_permissions: Record<"required" | "optional", string[]> };
      };
    }
  ).browser_specific_settings;
  for (const kind of ["required", "optional"] as const) {
    const declared = JSON.stringify(gecko.data_collection_permissions[kind]);
    expect(read("store", "privacy.md")).toContain(`\`"${kind}": ${declared}\``);
  }
});

it("has the promo tile and every icon in its size", () => {
  expect(pngSize("store", "images", "promo-440x280.png")).toEqual([440, 280]);
  for (const [size, path] of Object.entries(ICONS))
    expect(pngSize("public", path)).toEqual([Number(size), Number(size)]);
});

// The browser reads icon.svg as XML, where a comment must not contain "--" (XML 1.0, 2.5): then the
// web app's tab shows no icon (found with the promo tile)
it.each(["icon.svg", "icon-maskable.svg"])("draws %s from well-formed XML", (name) => {
  const svg = read("..", "web", "public", "icons", name);
  const comments = [...svg.matchAll(/<!--([\s\S]*?)-->/g)].map(([, text]) => text);
  expect(comments.filter((text) => text?.includes("--"))).toEqual([]);
});
