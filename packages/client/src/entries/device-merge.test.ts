import type { EntryContent, Known } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { withPulled } from "./device-merge.ts";

// P-11: an entry's epoch never goes back, also where a pull or a sync that started from an older
// device state meets the device as it is now. A load may pull from the device as it stood before a
// rotation wrote the entry anew; a server that kept a member from the rotation answers it with her
// newer version under the old key, which that pull cannot tell from an honest one.

const content = (title: string): EntryContent => ({
  type: "login",
  title,
  fields: [],
  tags: [],
  favorite: false,
  history: [],
});
const entryId = new Uint8Array(16).fill(0xe1);
const known = (version: number, epoch: number, title: string): Known => ({
  entryId,
  version,
  content: content(title),
  key: { entryKey: new Uint8Array(32).fill(epoch + 1), epoch },
});
const device = (k: Known) => ({ known: new Map([["e1", k]]), queue: [] });

describe("merging into the device as it is now", () => {
  const rotated = known(2, 1, "rotated");
  const forked = known(3, 0, "forked");

  it("keeps the version of the later epoch against a pull's newer version of an earlier one", () => {
    expect(withPulled(device(rotated), device(forked)).known.get("e1")).toBe(rotated);
  });

  it("still takes a newer version of the same or a later epoch", () => {
    const later = known(3, 1, "later");
    expect(withPulled(device(rotated), device(later)).known.get("e1")).toBe(later);
    const next = known(4, 2, "next");
    expect(withPulled(device(forked), device(next)).known.get("e1")).toBe(next);
    expect(withPulled(device(later), device(rotated)).known.get("e1")).toBe(later);
  });
});

// P-09: what is gone stays gone, also where a pull or a sync that started before this device held
// the tombstone meets the device as it is now. A server that kept an editor from the tombstone
// holds her later versions; it answers a pull late, after the deletion, and that pull, which
// started from the entry as it was, cannot tell them from an honest change.
describe("merging into a device that holds a tombstone", () => {
  const tombstone: Known = {
    entryId,
    version: 3,
    content: content(""),
    key: { entryKey: new Uint8Array(), epoch: 0 },
    gone: true,
  };
  const playedBack = known(4, 0, "played back");

  it("keeps the entry gone against a pull's newer version that is no tombstone", () => {
    expect(withPulled(device(tombstone), device(playedBack)).known.get("e1")).toBe(tombstone);
  });

  it("still takes a newer tombstone, and a tombstone above an entry", () => {
    const resigned: Known = {
      ...tombstone,
      version: 4,
      key: { entryKey: new Uint8Array(), epoch: 1 },
    };
    expect(withPulled(device(tombstone), device(resigned)).known.get("e1")).toBe(resigned);
    const entry = known(2, 0, "entry");
    expect(withPulled(device(entry), device(tombstone)).known.get("e1")).toBe(tombstone);
  });
});
