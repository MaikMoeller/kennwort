/**
 * Long work in portions (#293, docs/sicherheitsdesign.md, P-09): checking the signatures of a large
 * vault takes seconds, on the thread that also draws the page. After every portion the page gets a
 * turn to react to a key press and to draw. Work that fits into one portion never waits, so little
 * work is as fast as before.
 */

/** So long a portion takes at most, apart from its last item: far below the 100 ms that feel stuck */
export const PORTION_MS = 20;

/**
 * Resolves in a task of its own, so what waits comes first. By a message and not a timer: browsers
 * hold timers back, by up to a second each while the page is in the background
 */
const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      // An open port would keep a command-line program running
      port1.close();
      resolve();
    };
    port2.postMessage(undefined);
  });

/**
 * Runs `each` for every item, one after the other and in their order. After more than one portion
 * the end waits for a turn too, so what the caller does next does not add to the last portion. What
 * `each` throws ends it.
 */
export const inTurns = async <T>(items: Iterable<T>, each: (item: T) => void): Promise<void> => {
  const portion = { until: performance.now() + PORTION_MS, waited: false };
  const turn = async () => {
    await nextTask();
    portion.until = performance.now() + PORTION_MS;
    portion.waited = true;
  };
  for (const item of items) {
    if (performance.now() >= portion.until) await turn();
    each(item);
  }
  if (portion.waited) await turn();
};
