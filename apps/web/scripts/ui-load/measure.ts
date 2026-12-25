/**
 * What the interface's load test does in Chromium (docs/lasttest.md): one device that knows the
 * account, once with the CPU slowed down like an inexpensive phone's and once as it is. The first
 * unlock fills the offline copy and is no measurement; every run then loads the page anew, unlocks,
 * searches, scrolls, opens entries, and starts once more without a network.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContextOptions,
  type CDPSession,
  devices,
  type Page,
} from "@playwright/test";
import type { VaultPlan } from "./entries.ts";
import {
  copyWritten,
  installClock,
  keyTimes,
  listTimes,
  scrollList,
  shownSinceStart,
  titleShown,
  watchList,
} from "./page-clock.ts";
import type { MeasurementId, ProfileId, Samples } from "./report.ts";
import { DEVICE_KEY, PASSPHRASE } from "./seed.ts";

export type Profile = { id: ProfileId; slowdown: number; context: BrowserContextOptions };

export const PROFILES: Profile[] = [
  // Four times slower than this machine is Lighthouse's stand-in for a mid-range phone
  { id: "phone", slowdown: 4, context: devices["Pixel 7"] ?? {} },
  { id: "computer", slowdown: 1, context: devices["Desktop Chrome"] ?? {} },
];

const SEARCH = "kundenportal";
const SCROLL = { frames: 240, step: 200 };
const OPENED_PER_RUN = 5;
/** An entry of the list; the choice of a vault has options too */
const ROW = '[role="listbox"] [role="option"]';
const PASSPHRASE_FIELD = "input[type=password]";

export type Subject = {
  url: string;
  device: string;
  plans: VaultPlan[];
  runs: number;
  /** Where a CPU profile of every step goes; recording one slows the step down */
  profiles?: string | undefined;
};
type Add = (id: MeasurementId, ...values: number[]) => void;
/** Runs one step, with a CPU profile of it when the caller wants them */
type Step = <T>(name: string, run: () => Promise<T>) => Promise<T>;

const unlock = async (page: Page, count: number) => {
  await watchList(page, count);
  await page.locator(PASSPHRASE_FIELD).fill(PASSPHRASE);
  await page.locator(PASSPHRASE_FIELD).press("Enter");
  return listTimes(page);
};

/** Types the search key by key, each once the last one is painted, then empties it */
const search = async (page: Page, plans: VaultPlan[], add: Add) => {
  const field = page.locator("main input").first();
  await field.focus();
  await page.evaluate(() =>
    (window as unknown as { loadTest: { keys: number[] } }).loadTest.keys.splice(0),
  );
  for (const key of SEARCH) {
    await field.press(key);
    add("search", ...(await keyTimes(page, 1)));
  }
  const hits = plans
    .flatMap((plan) => plan.entries)
    .filter((entry) => JSON.stringify(entry).toLowerCase().includes(SEARCH)).length;
  const shown = await page.locator(ROW).count();
  if (shown !== hits) throw new Error(`the search shows ${shown} entries instead of ${hits}`);
  await field.press("ControlOrMeta+a");
  await field.press("Delete");
  add("search-cleared", ...(await keyTimes(page, 1)));
};

const openEntries = async (page: Page, add: Add) => {
  for (const index of Array.from({ length: OPENED_PER_RUN }, (_, i) => i)) {
    const row = page.locator(ROW).nth(index);
    const title = (await row.locator("span.font-medium").textContent()) ?? "";
    await row.click();
    add("open", await titleShown(page, title));
    // The phone shows the entry instead of the list
    await page.goBack();
    await row.waitFor();
  }
};

const run = async (page: Page, plans: VaultPlan[], count: number, add: Add, step: Step) => {
  await page.reload();
  const online = await step("unlock", () => unlock(page, count));
  add("unlock", online.first);
  add("unlock-all", online.all);
  add("unlock-argon", online.argon);
  add("unlock-blocked", online.blocked);
  await step("search", () => search(page, plans, add));
  const frames = await step("scroll", () => scrollList(page, SCROLL.frames, SCROLL.step));
  add("scroll", Math.max(...frames));
  await step("open", () => openEntries(page, add));
  await page.context().setOffline(true);
  await page.reload();
  add("offline-start", await shownSinceStart(page, PASSPHRASE_FIELD));
  const offline = await step("offline", () => unlock(page, count));
  add("offline-unlock", offline.first);
  add("offline-unlock-all", offline.all);
  add("offline-argon", offline.argon);
  add("offline-blocked", offline.blocked);
  await page.context().setOffline(false);
};

const stepsOf = async (cdp: CDPSession, prefix: string, dir: string | undefined): Promise<Step> => {
  if (!dir) return (_, run) => run();
  await cdp.send("Profiler.enable");
  return async (name, run) => {
    await cdp.send("Profiler.start");
    const result = await run();
    const { profile } = await cdp.send("Profiler.stop");
    writeFileSync(join(dir, `${prefix}-${name}.cpuprofile`), JSON.stringify(profile));
    return result;
  };
};

/** Every run on one device that knows the account, with what each run measured */
export const measure = async (browser: Browser, subject: Subject, profile: Profile) => {
  const samples: Samples = {};
  const add: Add = (id, ...values) => {
    samples[id] = [...(samples[id] ?? []), ...values];
  };
  const context = await browser.newContext({ ...profile.context, locale: "de-DE" });
  await context.addInitScript(([key, device]) => localStorage.setItem(key, device), [
    DEVICE_KEY,
    subject.device,
  ] as const);
  const page = await context.newPage();
  await installClock(page);
  const count = subject.plans.reduce((sum, plan) => sum + plan.entries.length, 0);
  await page.goto(subject.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await unlock(page, count);
  await copyWritten(page, count);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.slowdown });
  const step = await stepsOf(cdp, profile.id, subject.profiles);
  for (const _ of Array.from({ length: subject.runs }))
    await run(page, subject.plans, count, add, step);
  await context.close();
  return samples;
};
