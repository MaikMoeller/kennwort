// #275: everything loaded apart from the start file is fetched once the app is idle
import { expect, it } from "vitest";
import * as parts from "./parts.ts";

it("preloads every page that has a file of its own", async () => {
  const { preloadParts, preloadWhenIdle: _, ...pages } = parts;
  expect(Object.keys(pages).length).toBeGreaterThan(0);
  const loaded = await preloadParts();
  expect(loaded.every((one) => one.status === "fulfilled")).toBe(true);
  // The pages, the generator's word list and the QR reader
  expect(loaded).toHaveLength(Object.keys(pages).length + 2);
}, 30_000);
