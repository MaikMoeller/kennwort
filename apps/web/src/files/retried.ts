/** Asks the server again when a request got lost, which is no reason to give up many files (#195) */
const PAUSES = [1000, 3000];
const waiting = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Tries up to three times; `wait` is for tests, which do not wait */
export const retried = async <T>(
  signal: AbortSignal,
  load: () => Promise<T>,
  wait: (ms: number) => Promise<void> = waiting,
  pauses: readonly number[] = PAUSES,
): Promise<T> => {
  try {
    return await load();
  } catch (error) {
    const [pause, ...more] = pauses;
    if (signal.aborted || pause === undefined) throw error;
    await wait(pause);
    signal.throwIfAborted();
    return retried(signal, load, wait, more);
  }
};
