/** Web Locks as a browser has them for one origin, for tests: one holder of a name at a time */
export const withWebLocks = async (run: () => Promise<void>) => {
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    request: (name: string, task: () => Promise<unknown>) => {
      const result = (tails.get(name) ?? Promise.resolve()).then(task);
      tails.set(
        name,
        result.catch(() => undefined),
      );
      return result;
    },
  };
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
  try {
    await run();
  } finally {
    Reflect.deleteProperty(navigator, "locks");
  }
};
