// #184, P-20: a log accepted on one device, seen by another one open since before, and heads that
// must survive a failed page and a log cut while it loads anew
import { saveState } from "@kennwort/client/session/state-sync.ts";
import { expect, it } from "vitest";
import { depsOf, headAt, ids, serverOf } from "./audit.test-kit.ts";
import { alertText, button, click, leave, many, show } from "./audit-page.test-kit.tsx";
import { account, type Device, settle, stateWith, wired } from "./audit-state.test-kit.ts";

const lieOf = (n: number) =>
  serverOf([...many(15), ...Array.from({ length: n - 15 }, () => ({ actor: ids.anna }))]);
const otherChange = async (d: Device) => {
  const saved = await saveState(d.api as never, d.h, (s) => ({ ...s }));
  if (saved.ok) d.h.state = saved.value;
};
/** Seen 20; restored from a backup of 15, then grown to `n` */
const restored = (n: number) => {
  const old = { ...headAt(serverOf(many(20)).state.events), accepted: 0 };
  const now = lieOf(n);
  const shared = account(1, stateWith(old));
  return { old, now, a: shared.device(), b: shared.device() };
};

for (const [n, what] of [
  [30, "longer"],
  [17, "shorter"],
] as const)
  it(`honest: accepted on A, B (open since before) shows no alarm; log now ${what}`, async () => {
    const { old, now, a, b } = restored(n);
    expect((await wired({ now: a }).accept(old, headAt(now.state.events))).state).toBe("accepted");
    const root = await show(depsOf(now, wired({ now: b })).deps);
    await settle();
    expect(b.h.state.auditSeen?.accepted).toBe(1);
    expect(alertText(root)).toBe("");
  });

it("attack: a page that fails once does not drop the head held before the merge", async () => {
  const honest = serverOf(many(20));
  const lie = lieOf(30);
  const shared = account(1, stateWith({ ...headAt(lie.state.events), accepted: 0 }));
  const a = shared.device(stateWith({ ...headAt(honest.state.events), accepted: 0 }));
  const net = { fail: true };
  const { deps } = depsOf(lie, {
    ...wired({ now: a }),
    open: () => otherChange(a),
    page: async (place) => {
      if (!net.fail) return lie.page(place);
      net.fail = false;
      return undefined;
    },
  });
  const root = await show(deps);
  await click(root, "Noch einmal versuchen");
  await settle();
  expect(alertText(root)).toContain("stimmt nicht");
});

it("attack: a log cut below the one just checked, while it loads anew", async () => {
  const lie = lieOf(20);
  const common = { ...headAt(lie.state.events, 10), accepted: 0 };
  const shared = account(1, stateWith({ ...headAt(lie.state.events), accepted: 0 }));
  const a = shared.device(stateWith(common));
  const box = { server: serverOf(many(21)) };
  const w = wired({ now: a });
  const { deps } = depsOf(box.server, {
    ...w,
    page: (place) => box.server.page(place),
    remember: async (s, seen) => {
      box.server = lie;
      return w.remember(s, seen);
    },
  });
  const root = await show(deps);
  await settle();
  expect(alertText(root)).toContain("stimmt nicht");
});

it("honest: B reported the fork, then A accepted: B shows no alarm any more", async () => {
  const { now, a, b } = restored(30);
  const db = depsOf(now, wired({ now: b })).deps;
  await show(db);
  await settle();
  leave();
  const root = await show(depsOf(now, wired({ now: a })).deps);
  await settle();
  const accept = () =>
    button(root.querySelector("dialog") as ParentNode, "Neuen Stand annehmen").click();
  await click(root, "Neuen Stand annehmen");
  accept();
  await settle(200);
  expect(alertText(root)).toBe("");
  expect(a.h.state.auditSeen?.accepted).toBe(1);
  leave();
  const onB = await show(db);
  await settle();
  expect(alertText(onB)).toBe("");
});
