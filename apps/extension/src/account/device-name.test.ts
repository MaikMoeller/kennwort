import { afterEach, expect, it, vi } from "vitest";
import { extensionDeviceName } from "./device-name.ts";

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const CHROME = "Mozilla/5.0 (X11; Linux x86_64) Chrome/153.0 Safari/537.36";
const answering = (answer: unknown) => ({ getAll: async () => answer });

afterEach(() => vi.useRealTimers());

// The shape of the answer: Extension Workshop, "Accessing the data collection permissions
// programmatically"
it("names browser and system in Firefox once the person allowed technical data", async () => {
  const allowed = answering({
    origins: [],
    permissions: ["storage"],
    data_collection: ["technicalAndInteraction"],
  });
  expect(await extensionDeviceName(true, FIREFOX, allowed)).toBe("Firefox · Linux · Extension");
});

it.each([
  ["refused", answering({ permissions: [], data_collection: [] })],
  ["only something else is allowed", answering({ data_collection: ["authenticationInfo"] })],
  ["Firefox names no data collection", answering({ permissions: ["storage"], origins: [] })],
  ["the answer has another shape", answering({ data_collection: "technicalAndInteraction" })],
  ["the answer is empty", answering(undefined)],
  ["there is no such API", undefined],
  ["the question fails", { getAll: () => Promise.reject(new Error("no")) }],
  [
    "the question throws",
    {
      getAll: () => {
        throw new Error("no");
      },
    },
  ],
])("stays neutral in Firefox when %s", async (_why, permissions) => {
  expect(await extensionDeviceName(true, FIREFOX, permissions)).toBe("Extension");
});

it("stays neutral in Firefox when no answer comes", async () => {
  vi.useFakeTimers();
  const name = extensionDeviceName(true, FIREFOX, { getAll: () => new Promise(() => {}) });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await name).toBe("Extension");
});

it("asks nothing in Chrome and Safari", async () => {
  const getAll = vi.fn();
  expect(await extensionDeviceName(false, CHROME, { getAll })).toBe("Chrome · Linux · Extension");
  expect(getAll).not.toHaveBeenCalled();
});
