import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { afterEach, expect, it, vi } from "vitest";
import { earlierFiles } from "./files-wiring.tsx";

afterEach(() => vi.useRealTimers());

// An entry is worked out once per version (#293), and the app may stay open past the thirty days
it("lets go of a file taken out of the entry once the server deletes it", () => {
  const file = { fieldId: "attachment:a", name: "Alt.txt", removedAt: 0, until: 1000 };
  const entry = { removedFiles: [file] } as unknown as ShownEntry;
  vi.useFakeTimers({ now: 999_000 });
  expect(earlierFiles(entry)).toEqual([file]);
  vi.setSystemTime(1_000_000);
  expect(earlierFiles(entry)).toEqual([]);
});
