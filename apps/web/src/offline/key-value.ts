/**
 * Where the offline copy lives (K-308 part b): text under a key. The web app keeps it in IndexedDB
 * (idb.ts), the tests in memory. Only ciphertext and what the server holds anyway goes in
 * (local-copy.ts); a store that fails keeps nothing, and the app then simply needs the server.
 */
export type KeyValue = {
  get: (key: string) => Promise<string | undefined>;
  /**
   * Writes the value only while each key in `held` still has the value given there, checked in the
   * same step: another tab writes to the same store. False when nothing was written.
   */
  set: (key: string, value: string, held?: Held) => Promise<boolean>;
  /** Everything gone, as at logout; `left` is there instead, in the same step */
  clear: (left?: Record<string, string>) => Promise<void>;
};
export type Held = Record<string, string | undefined>;

/** For tests: the same in a Map, which a test can read to see what was kept */
export const memoryKeyValue = () => {
  const data = new Map<string, string>();
  const store: KeyValue = {
    get: async (key) => data.get(key),
    set: async (key, value, held = {}) => {
      if (Object.entries(held).some(([other, has]) => data.get(other) !== has)) return false;
      data.set(key, value);
      return true;
    },
    clear: async (left = {}) => {
      data.clear();
      for (const [key, value] of Object.entries(left)) data.set(key, value);
    },
  };
  return { ...store, data };
};
