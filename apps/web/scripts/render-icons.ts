/**
 * Renders the PNG icons of the web app manifest and of the extension's from the SVG sources in
 * public/icons, once after the logo changes; the PNGs are committed, so the build needs no browser.
 *
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium bun scripts/render-icons.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const icons = join(import.meta.dirname, "../public/icons");
const extension = join(import.meta.dirname, "../../extension/public/icons");
type Render = { source: string; size: number; out: string; folder?: string; padding?: number };
const renders: Render[] = [
  { source: "icon.svg", size: 192, out: "icon-192.png" },
  { source: "icon.svg", size: 512, out: "icon-512.png" },
  // iOS rounds the corners itself and fills transparent ones black: the full surface fits better
  { source: "icon-maskable.svg", size: 180, out: "apple-touch-icon.png" },
  { source: "icon-maskable.svg", size: 512, out: "icon-maskable-512.png" },
  ...[16, 32, 48].map((size) => ({
    source: "icon.svg",
    size,
    out: `icon-${size}.png`,
    folder: extension,
  })),
  // The Chrome Web Store wants 96 px of logo and 16 px of transparent padding on every side
  // (developer.chrome.com/docs/webstore/images)
  { source: "icon.svg", size: 128, out: "icon-128.png", folder: extension, padding: 16 },
];

const executablePath = process.env.CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
for (const { source, size, out, folder = icons, padding = 0 } of renders) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const svg = readFileSync(join(icons, source), "utf8");
  const drawn = size - 2 * padding;
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;margin:${padding}px;width:${drawn}px;height:${drawn}px}</style>${svg}`,
  );
  await page.screenshot({ path: join(folder, out), omitBackground: true });
  await page.close();
}
await browser.close();
