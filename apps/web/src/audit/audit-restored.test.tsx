// #184, P-20: after a restore one acceptance ends the alarm, and an alarm writes the account once
import { saveState } from "@kennwort/client/session/state-sync.ts";
import { expect, it } from "vitest";
import { depsOf, headAt, serverOf } from "./audit.test-kit.ts";
import { alertText, button, click, many, show, status } from "./audit-page.test-kit.tsx";
import { account, type Device, settle, stateWith, wired } from "./audit-state.test-kit.ts";

const otherChange = async (d: Device) => {
  const saved = await saveState(d.api as never, d.h, (s) => ({ ...s }));
  if (saved.ok) d.h.state = saved.value;
};
const acceptOnce = async (root: ParentNode) => {
  await click(root, "Neuen Stand annehmen");
  button(root.querySelector("dialog") as ParentNode, "Neuen Stand annehmen").click();
  await settle(200);
};

it("honest: after a restore one acceptance is enough where opening merged another device's head", async () => {
  const { events } = serverOf(many(22)).state;
  const shared = account(1, stateWith({ ...headAt(events), accepted: 0 }));
  const b = shared.device(stateWith({ ...headAt(events, 20), accepted: 0 }));
  const { deps } = depsOf(serverOf(many(10)), { ...wired({ now: b }), open: () => otherChange(b) });
  const root = await show(deps);
  await settle();
  expect(alertText(root)).toContain("fehlt das Ende");
  await acceptOnce(root);
  expect(alertText(root)).toBe("");
});

it("honest: restored while the page loads anew, accepted: the alarm ends", async () => {
  const { events } = serverOf(many(21)).state;
  const shared = account(1, stateWith({ ...headAt(events, 10), accepted: 0 }));
  const a = shared.device(stateWith());
  const box = { server: serverOf(many(21)) };
  const w = wired({ now: a });
  const n = { first: true };
  const { deps } = depsOf(box.server, {
    ...w,
    page: (place) => box.server.page(place),
    remember: async (s, seen) => {
      if (!n.first) return w.remember(s, seen);
      n.first = false;
      box.server = serverOf(many(15));
      return { ...headAt(events, 10), accepted: 0 };
    },
  });
  // The device knows an accepted count of 0 already, so the head just checked counts beside it
  a.h.state = stateWith({ ...headAt(events, 5), accepted: 0 });
  const root = await show(deps);
  await settle();
  expect(alertText(root)).toContain("fehlt das Ende");
  await acceptOnce(root);
  expect(a.h.state.auditSeen?.accepted).toBe(1);
  expect(alertText(root)).toBe("");
});

it("an alarm writes the account once per visit, not again and again", async () => {
  const { events } = serverOf(many(20)).state;
  for (const n of [10, 30]) {
    const a = account(1, stateWith({ ...headAt(events), accepted: 0 })).device();
    const box = { writes: 0 };
    const write = a.api.writeState;
    a.api.writeState = async (...args) => {
      box.writes += 1;
      return write(...args);
    };
    const server = serverOf([{ subject: "x" }, ...many(n - 1)]);
    const root = await show(depsOf(server, wired({ now: a })).deps);
    await settle(300);
    expect(alertText(root)).toContain("stimmt nicht");
    expect(status(root)).toContain("hängen lückenlos");
    expect(box.writes).toBe(1);
  }
});
