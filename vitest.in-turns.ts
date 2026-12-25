/**
 * A clock that runs a second with every look at it: whatever works in turns (packages/core,
 * sync/turns.ts) then takes a turn before every single item, as a large vault does on a slow phone
 */
import { beforeEach, vi } from "vitest";

beforeEach(() => {
  const at = { ms: 0 };
  vi.spyOn(performance, "now").mockImplementation(() => {
    at.ms += 1000;
    return at.ms;
  });
});
