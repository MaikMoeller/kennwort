import { render } from "@solidjs/web";
import { createSignal, flush, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { type LockTold, lockTold, watchLock } from "./lock-told.ts";

// Review of #195: the automatic lock ends an export or an import, and the page that comes back says so
const setup = async () => {
  const session = createSession({ api: fakeApi(), storage: memory(), derive });
  await session.setUp("richtiger-code", PASSPHRASE);
  flush();
  const [busy, setBusy] = createSignal<{ finished: number; total: number } | undefined>();
  const [shown, setShown] = createSignal(true);
  const last = {} as { told: LockTold; watch: ReturnType<typeof watchLock> };
  const Page = () => {
    last.told = lockTold(session);
    last.watch = watchLock(() => last.told, "import", busy);
    return <p>{last.told.cut("import")?.finished ?? "–"}</p>;
  };
  const root = document.createElement("div");
  const dispose = render(
    () => (
      <Show when={session.opened() && shown()}>
        <Page />
      </Show>
    ),
    root,
  );
  flush();
  const unlock = async () => {
    expect((await session.unlock(PASSPHRASE)).ok).toBe(true);
    flush();
  };
  return { session, setBusy, setShown, last, root, dispose, unlock };
};

describe("what the automatic lock cut short", () => {
  it("is told after unlocking, corrected once the work has ended, and forgotten when left", async () => {
    const { session, setBusy, setShown, last, root, dispose, unlock } = await setup();
    setBusy({ finished: 3, total: 9 });
    flush();
    const before = last.watch;
    session.lock();
    flush();
    setBusy(undefined);
    await unlock();
    expect(root.textContent).toBe("3");
    before.later(4, 9);
    flush();
    expect(root.textContent).toBe("4");
    expect(last.told.cut("export")).toBeUndefined();
    setShown(false);
    flush();
    setShown(true);
    flush();
    expect(root.textContent).toBe("–");
    before.later(5, 9);
    flush();
    expect(root.textContent).toBe("–");
    dispose();
  });

  it("is nothing for a page left by hand, nor for one that was not at work", async () => {
    const { session, setBusy, setShown, root, dispose, unlock } = await setup();
    session.lock();
    flush();
    await unlock();
    expect(root.textContent).toBe("–");
    setBusy({ finished: 3, total: 9 });
    setShown(false);
    flush();
    setBusy(undefined);
    setShown(true);
    flush();
    expect(root.textContent).toBe("–");
    dispose();
  });

  it("gives the lock time that holds now, and no other account's work", async () => {
    const { session, last, dispose } = await setup();
    session.setLockAfter(3 * 60_000);
    flush();
    expect(last.told.minutes()).toBe(3);
    session.cutShort.keep("someone else", { kind: "import", finished: 1, total: 2 });
    flush();
    expect(last.told.cut("import")).toBeUndefined();
    // Nor does leaving this account's page forget it
    last.told.clear();
    flush();
    expect(session.cutShort.of("someone else", "import")).toMatchObject({ finished: 1 });
    dispose();
  });
});
