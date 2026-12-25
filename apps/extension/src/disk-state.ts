/**
 * What the extension keeps in the browser's local area, so it is still there after the browser was
 * closed: the account state as this device last saw or wrote it, sealed under AK, and its counter
 * (#189). That is a ciphertext as the server holds one, so no key in plain text: what the account
 * state holds (for an owner the company root's private key, the ways into further companies) is on
 * the disk sealed, opens for nobody without AK, and AK stays in the session area (session-keys.ts).
 * Merged into whatever the server serves at the next unlock (account/unlocked-store.ts), it keeps a
 * server that plays back an older state from throwing the device back (E-07, E-13;
 * docs/sicherheitsdesign.md, P-03, which also says what this cannot do). The account itself lies
 * elsewhere, since content scripts can read this area in some browsers (device-disk.ts). This is the
 * only module that may name the browser's local area, once and for this one item
 * (build/storage-rules.ts); the area it hands out takes that item and nothing else.
 */
import { isByteArray, type SessionArea } from "./session-keys.ts";

/** The kept account state: its counter and the ciphertext, as bytes (account/records.ts) */
export const STATE_ITEM = "kennwort-state";

/** A storage area of the browser, as far as the kept state needs it; tests pass a fake */
export type DiskArea = Pick<SessionArea, "get" | "set" | "remove" | "setAccessLevel">;

/** Exactly the counter and the ciphertext: anything more would be something else on the disk */
const isSealedState = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  Object.keys(value).sort().join() === "counter,sealed" &&
  Object.values(value).every(isByteArray);

const refuse = (): never => {
  throw new Error("only the sealed account state is kept on the disk");
};

/** The area narrowed to the one item: every other read, write or removal throws */
export const onlyStateItem = (area: DiskArea | undefined): DiskArea | undefined => {
  if (!area) return undefined;
  const restrict = area.setAccessLevel?.bind(area);
  return {
    get: async (key) => (key === STATE_ITEM ? area.get(key) : refuse()),
    set: async (items) => {
      const names = Object.keys(items);
      const fits =
        names.length === 1 && names[0] === STATE_ITEM && isSealedState(items[STATE_ITEM]);
      return fits ? area.set(items) : refuse();
    },
    remove: async (key) => (key === STATE_ITEM ? area.remove(key) : refuse()),
    ...(restrict && { setAccessLevel: restrict }),
  };
};

type Browser = { chrome?: { storage?: { local?: DiskArea } } };

/** The browser's disk area for the kept state, or undefined where there is none (a page, a test) */
export const browserDiskState = (): DiskArea | undefined =>
  onlyStateItem((globalThis as Browser).chrome?.storage?.local);
