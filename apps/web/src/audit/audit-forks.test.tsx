// #184, P-20: what one device knew against a longer fork that another one, given an older account
// state, saved in good faith
import { saveState } from "@kennwort/client/session/state-sync.ts";
import { expect, it } from "vitest";
import { depsOf, headAt, ids, serverOf } from "./audit.test-kit.ts";
import {
  alertText,
  button,
  click,
  leave,
  many,
  show,
  status,
  until,
} from "./audit-page.test-kit.tsx";
import { account, type Device, settle, stateWith, wired } from "./audit-state.test-kit.ts";

/** A saw the true log to 20. The server gave B the older state, so B kept the fork's 30 */
const afterB = async () => {
  const honest = serverOf(many(20));
  const lie = serverOf([...many(15), ...Array.from({ length: 15 }, () => ({ actor: ids.anna }))]);
  const old = stateWith({ ...headAt(honest.state.events, 10), accepted: 0 });
  const shared = account(1, old);
  const [a, b] = [shared.device(), shared.device()];
  await show(depsOf(honest, wired({ now: a })).deps);
  await settle();
  leave();
  expect(a.h.state.auditSeen?.length).toBe(20);
  shared.replay(old);
  await show(depsOf(lie, wired({ now: b })).deps);
  await settle();
  leave();
  expect(b.h.state.auditSeen?.length).toBe(30);
  expect(a.h.state.auditSeen?.length).toBe(20);
  return { lie, a };
};
/** What any other change of the account state does (rememberLogs in store.reload, a policy) */
const otherChange = async (d: Device) => {
  const saved = await saveState(d.api as never, d.h, (s) => ({ ...s }));
  if (saved.ok) d.h.state = saved.value;
};

it("control: the device that still holds the head sees the fork", async () => {
  const { lie, a } = await afterB();
  const root = await show(depsOf(lie, wired({ now: a })).deps);
  await settle();
  expect(alertText(root)).toContain("stimmt nicht");
});

it("attack: the head it held when the page opened still counts when loading merges a longer one", async () => {
  const { lie, a } = await afterB();
  const root = await show(depsOf(lie, { ...wired({ now: a }), open: () => otherChange(a) }).deps);
  await settle();
  expect(alertText(root)).toContain("stimmt nicht");
});

it("attack: a fork once reported stays reported after another change of the account state", async () => {
  const { lie, a } = await afterB();
  const { deps } = depsOf(lie, wired({ now: a }));
  expect(alertText(await show(deps))).toContain("stimmt nicht");
  await settle();
  leave();
  await otherChange(a);
  const again = await show(deps);
  await settle();
  expect(alertText(again)).toContain("stimmt nicht");
});

it("attack: a log exchanged while it loads anew must continue the one just checked", async () => {
  const { lie, a } = await afterB();
  const honest = serverOf(many(21));
  const box = { server: honest };
  const w = wired({ now: a });
  const { deps } = depsOf(honest, {
    ...w,
    page: (place) => box.server.page(place),
    remember: async (stretch, seen) => {
      box.server = lie;
      return w.remember(stretch, seen);
    },
  });
  const root = await show(deps);
  await settle();
  expect(alertText(root)).toContain("stimmt nicht");
});

it("ends once a person accepts the log, at the first try", async () => {
  const { lie, a } = await afterB();
  const root = await show(depsOf(lie, wired({ now: a })).deps);
  await settle();
  await click(root, "Neuen Stand annehmen");
  const dialog = root.querySelector("dialog") as HTMLDialogElement;
  button(dialog, "Neuen Stand annehmen").click();
  await until(() => !dialog.isConnected);
  await settle();
  expect(alertText(root)).toBe("");
  expect(status(root)).toContain("Alle 30 Ereignisse geprüft");
  expect(a.h.state.auditSeen).toEqual({ ...headAt(lie.state.events), accepted: 1 });
});
