import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// The rules themselves are tested in src-tauri/src/links.rs and OwnPageTest.kt. They only count once
// the app uses them, and once the Kotlin class carries the names Rust calls
const shell = join(import.meta.dirname, "../src-tauri");
const read = (path: string) => readFileSync(join(shell, path), "utf8");
const kotlin = (name: string) => read(`gen/android/app/src/main/java/app/kennwort/${name}.kt`);

it("the app keeps its webview on its own page", () => {
  expect(read("src/lib.rs")).toContain(".plugin(links::shell::init())");
  expect(kotlin("MainActivity")).toContain(
    "webView.webViewClient = OwnPageClient(webView.webViewClient)",
  );
});

it("Rust and Kotlin agree on the names of the plugin that opens links", () => {
  const rust = read("src/links.rs");
  const plugin = kotlin("LinksPlugin");
  expect(read("src/lib.rs")).toContain("links::shell::open_link");
  expect(rust).toContain('register_android_plugin("app.kennwort", "LinksPlugin")');
  expect(rust).toContain('run_mobile_plugin::<serde_json::Value>("open"');
  expect(plugin).toMatch(/^package app\.kennwort$/m);
  expect(plugin).toMatch(/@TauriPlugin\s+class LinksPlugin\(/);
  expect(plugin).toMatch(/@Command\s+fun open\(invoke: Invoke\)/);
});
