/**
 * The clock of the interface's load test inside the page: from the browser's own time stamp of the
 * key press or click to the first frame painted with the result, so neither Playwright's way to
 * the browser nor its polling is in a number. Functions here run in the page and use nothing from
 * outside themselves.
 */
import type { Page } from "@playwright/test";

type Clock = {
  /** When the last key press or click happened */
  pressed: number;
  /** The time from each key press to the next painted frame, while a search is typed */
  keys: number[];
  /** Tasks that kept the page from reacting for 50 ms or more */
  long: { start: number; end: number }[];
  /** The next painted frame in which `done` holds */
  when: (done: () => boolean) => Promise<number>;
  waiting?: Promise<Seen>;
};
type Seen = { first: number; all: number };
type Clocked = { loadTest: Clock };

const install = () => {
  const paint = (check: () => boolean) =>
    new Promise<number | undefined>((resolve) =>
      requestAnimationFrame(() => {
        const holds = check();
        // A message posted in a frame arrives after the frame was painted
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => resolve(holds ? performance.now() : undefined);
        port2.postMessage(undefined);
      }),
    );
  const when = async (done: () => boolean): Promise<number> =>
    (await paint(done)) ?? (await when(done));
  const clock: Clock = { pressed: 0, keys: [], long: [], when };
  (window as unknown as Clocked).loadTest = clock;
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries())
      clock.long.push({ start: startTime, end: startTime + duration });
  }).observe({ type: "longtask" });
  const press = (event: Event) => {
    clock.pressed = event.timeStamp;
  };
  addEventListener("keydown", press, true);
  addEventListener("click", press, true);
  addEventListener(
    "input",
    () => {
      const { pressed } = clock;
      void when(() => true).then((at) => clock.keys.push(at - pressed));
    },
    true,
  );
};

export const installClock = (page: Page) => page.addInitScript(install);

/** Starts waiting for the list: its first rows, and all `count` of them */
export const watchList = (page: Page, count: number) =>
  page.evaluate((expected) => {
    const { loadTest } = window as unknown as Clocked;
    const rows = () => document.querySelectorAll('[role="listbox"] [role="option"]').length;
    loadTest.waiting = Promise.all([
      loadTest.when(() => rows() > 0),
      loadTest.when(() => rows() === expected),
    ]).then(([first, all]) => ({ first, all }));
  }, count);

/**
 * How long the list took since the last key press, and how much of it was Argon2id: it runs
 * between an answer that carries the salt (the challenge, the account's keys) and the request that
 * needs the derived key. Offline the challenge fails at once and the derivation follows it.
 * blocked: the longest task while the vaults loaded, from their first request to the last entry; a
 * task that began before counts from that request on. 0 when none took 50 ms.
 */
export const listTimes = (page: Page) =>
  page.evaluate(async () => {
    const { loadTest } = window as unknown as Clocked;
    const seen = await loadTest.waiting;
    if (!seen) throw new Error("watchList first");
    const requests = performance
      .getEntriesByType("resource")
      .filter((r) => r.startTime >= loadTest.pressed && /\/(api|auth)\//.test(r.name))
      .sort((a, b) => a.startTime - b.startTime) as PerformanceResourceTiming[];
    const argon = requests.reduce((sum, request, i) => {
      const next = requests[i + 1];
      return next && /\/(challenge|account\/keys)$/.test(request.name)
        ? sum + next.startTime - request.responseEnd
        : sum;
    }, 0);
    const loading = requests.find((request) => request.name.endsWith("/api/vaults"));
    if (!loading) throw new Error("the vaults were not requested");
    // The observer hears of a task only after it ended
    await new Promise((resolve) => setTimeout(resolve, 100));
    const blocked = Math.max(
      0,
      ...loadTest.long
        .filter(({ start }) => start < seen.all)
        .map(({ start, end }) => end - Math.max(start, loading.startTime)),
    );
    const { first, all } = seen;
    return { first: first - loadTest.pressed, all: all - loadTest.pressed, argon, blocked };
  });

/** Since the page was opened, the first painted frame with an element `selector` */
export const shownSinceStart = (page: Page, selector: string) =>
  page.evaluate(
    (wanted) =>
      (window as unknown as Clocked).loadTest.when(() => document.querySelector(wanted) !== null),
    selector,
  );

/** The times of the keys pressed since the last call; waits until there are `count` */
export const keyTimes = (page: Page, count: number) =>
  page.evaluate(async (expected) => {
    const { loadTest } = window as unknown as Clocked;
    await loadTest.when(() => loadTest.keys.length >= expected);
    return loadTest.keys.splice(0);
  }, count);

/** Since the last click, the first painted frame whose detail shows `title` */
export const titleShown = (page: Page, title: string) =>
  page.evaluate(async (wanted) => {
    const { loadTest } = window as unknown as Clocked;
    const at = await loadTest.when(() =>
      [...document.querySelectorAll("main h1")].some((h1) => h1.textContent === wanted),
    );
    return at - loadTest.pressed;
  }, title);

/** Scrolls the list by `step` pixels a frame and gives the time between the frames */
export const scrollList = (page: Page, frames: number, step: number) =>
  page.evaluate(
    async ([count, pixels]) => {
      const scrolled = (element: Element | null): Element =>
        element && getComputedStyle(element).overflowY !== "auto"
          ? scrolled(element.parentElement)
          : (element ?? document.documentElement);
      const list = scrolled(document.querySelector('[role="listbox"]'));
      const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const times: number[] = [await frame()];
      while (times.length <= count) {
        list.scrollTop += pixels;
        times.push(await frame());
      }
      if (list.scrollTop === 0) throw new Error("the list did not scroll");
      list.scrollTop = 0;
      await frame();
      return times.slice(1).map((at, i) => at - (times[i] ?? at));
    },
    [frames, step] as const,
  );

/** Resolves once the offline copy holds `count` records, the last thing written after an unlock */
export const copyWritten = (page: Page, count: number) =>
  page.waitForFunction(
    (expected) =>
      new Promise<boolean>((resolve) => {
        const request = indexedDB.open("kennwort-offline", 1);
        request.onerror = () => resolve(false);
        request.onsuccess = () => {
          const db = request.result;
          const range = IDBKeyRange.bound("records:", "records;");
          const kept = db.transaction("copy").objectStore("copy").getAll(range);
          kept.onsuccess = () => {
            db.close();
            const records = kept.result.map((text) => JSON.parse(String(text)).length as number);
            resolve(records.reduce((sum, size) => sum + size, 0) === expected);
          };
        };
      }),
    count,
    { polling: 500, timeout: 180_000 },
  );
