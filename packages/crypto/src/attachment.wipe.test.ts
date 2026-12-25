import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ATTACHMENT_CHUNK_LENGTH,
  attachmentLength,
  openAttachment,
  sealAttachment,
} from "./attachment.ts";
import { seal } from "./box.ts";
import { digest } from "./digest.ts";
import { encode } from "./encoding.ts";

// The copies of a file made while it is sealed or opened are overwritten (AGENTS.md "Nie", #195):
// only what the caller gave or gets stays, for the caller to overwrite
const seen = vi.hoisted(() => ({ sealed: [] as Uint8Array[], opened: [] as Uint8Array[] }));
vi.mock("./box.ts", async (original) => {
  const real = await original<typeof import("./box.ts")>();
  return {
    ...real,
    sealWithNonce: (...args: Parameters<typeof real.sealWithNonce>) => {
      seen.sealed.push(args[2]);
      return real.sealWithNonce(...args);
    },
    open: (...args: Parameters<typeof real.open>) => {
      const opened = real.open(...args);
      if (opened.ok) seen.opened.push(opened.value);
      return opened;
    },
  };
});
afterEach(() => {
  seen.sealed.length = 0;
  seen.opened.length = 0;
});

const place = { vaultId: new Uint8Array(16).fill(1), entryId: new Uint8Array(16).fill(2) };
const file = new Uint8Array(ATTACHMENT_CHUNK_LENGTH + 10).fill(7);
const zeroed = (bytes: Uint8Array) => bytes.every((byte) => byte === 0);
/** Every array something was copied into while `run` ran */
const targetsOf = (run: () => unknown) => {
  const targets: Uint8Array[] = [];
  // Inherited by Uint8Array from TypedArray, so taken away again it is as before
  const { set } = Uint8Array.prototype;
  const watched = function (this: Uint8Array, ...args: Parameters<typeof set>) {
    targets.push(this);
    return set.apply(this, args);
  };
  Object.defineProperty(Uint8Array.prototype, "set", { value: watched, configurable: true });
  try {
    run();
  } finally {
    Reflect.deleteProperty(Uint8Array.prototype, "set");
  }
  return targets.filter((one) => one.length === attachmentLength(file.length));
};

describe("the copies of an attached file", () => {
  it("are overwritten after sealing, the given file is not", () => {
    sealAttachment(file, place);
    expect(seen.sealed).toHaveLength(2);
    expect(seen.sealed.every(zeroed)).toBe(true);
    expect(file.every((byte) => byte === 7)).toBe(true);
  });

  it("are overwritten after opening, the file handed out is not", () => {
    const { secret, chunks } = sealAttachment(file, place);
    const opened = openAttachment(secret, place, chunks);
    expect(opened).toEqual({ ok: true, value: file });
    expect(seen.opened).toHaveLength(2);
    expect(seen.opened.every(zeroed)).toBe(true);
  });

  it("are overwritten when a later chunk or the padding is wrong", () => {
    const { secret, chunks } = sealAttachment(file, place);
    const named = (list: Uint8Array[]) => ({
      ...secret,
      digest: digest(encode("kennwort/attachment/v1", ...list.map(digest))),
    });
    const [first = new Uint8Array(), last = new Uint8Array()] = chunks;
    const broken = [first, last.with(-1, (last.at(-1) ?? 0) ^ 1)];
    const targets = targetsOf(() =>
      expect(openAttachment(named(broken), place, broken)).toEqual({
        ok: false,
        error: "not-authentic",
      }),
    );
    // What follows the file is not zero: an author's client that lies
    const lastPlain = new Uint8Array(last.length - 41).fill(7);
    const context = [1, place.vaultId, place.entryId, secret.id, 1, 1];
    const lying = [first, seal(secret.key, lastPlain, { purpose: "attachment", context })];
    targets.push(
      ...targetsOf(() =>
        expect(openAttachment(named(lying), place, lying)).toEqual({
          ok: false,
          error: "wrong-padding",
        }),
      ),
    );
    expect(targets.length).toBeGreaterThanOrEqual(2);
    expect(targets.every(zeroed)).toBe(true);
  });
});
