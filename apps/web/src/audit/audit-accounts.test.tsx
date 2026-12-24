// #184, P-20: an export, a lost connection and a server that replays old account states, while
// other devices write the same account
import { expect, it } from "vitest";
import { depsOf, headAt, ids, serverOf } from "./audit.test-kit.ts";
import { alertText, button, click, leave, many, show, until } from "./audit-page.test-kit.tsx";
import { account, settle, stateWith, wired } from "./audit-state.test-kit.ts";

const SIGNED_IN = {
  actor: ids.jonas,
  action: "signed-in",
  subject: "session",
  signature: new Uint8Array(),
} as const;
const chainIn = (file: { bytes: Uint8Array } | undefined) =>
  JSON.parse(new TextDecoder().decode(file?.bytes)).chain;

it("export while switching to another company does not write this log into that account", async () => {
  const server = serverOf(many(20));
  const [a, b] = [account(1).device(), account(2).device()];
  const box = { now: a };
  const { deps, saved } = depsOf(server, wired(box));
  const root = await show(deps);
  await settle();
  const sign = deps.sign;
  deps.sign = async (subject) => {
    const ok = await sign(subject);
    leave(); // switching builds the frame anew
    box.now = b; // the person switches company while the server answers
    deps.page = async () => []; // b's log is shorter
    return ok;
  };
  button(root, "JSON").click();
  await settle(200);
  expect(b.h.state.auditSeen).toBeUndefined();
  expect(saved.length).toBe(0);
});

it("a broken newest line during the export does not hide that the account saw another log", async () => {
  const honest = serverOf(many(40));
  const lie = serverOf([...many(15), ...Array.from({ length: 15 }, () => ({ actor: ids.anna }))]);
  const a = account(1, stateWith({ ...headAt(honest.state.events, 10), accepted: 0 })).device();
  const { deps, saved } = depsOf(lie, wired({ now: a }));
  const root = await show(deps);
  await settle();
  const sign = deps.sign;
  deps.sign = async (subject) => {
    a.h.state = stateWith({ ...headAt(honest.state.events), accepted: 0 });
    const ok = await sign(subject);
    lie.state.events = lie.state.events.map((e, i) =>
      i === lie.state.events.length - 1 ? { ...e, time: e.time + 1 } : e,
    );
    return ok;
  };
  await click(root, "JSON");
  await until(() => saved.length === 1);
  expect(chainIn(saved[0])).toMatchObject({
    whole: false,
    problem: { problem: "changed", seq: 30 },
    seenBefore: { problem: "truncated", seq: 31 },
  });
});

it("honest: a failed page while another device writes is no missing end", async () => {
  const server = serverOf(many(20));
  const a = account(1, stateWith()).device();
  const w = wired({ now: a });
  const net = { down: false, armed: false };
  const { deps, saved } = depsOf(server, {
    ...w,
    page: async (place) => (net.down ? undefined : server.page(place)),
    remember: async (stretch, seen) => {
      if (net.armed) {
        net.armed = false;
        server.append(SIGNED_IN);
        a.h.state = stateWith({ ...headAt(server.state.events), accepted: 0 });
        net.down = true;
      }
      return w.remember(stretch, seen);
    },
  });
  const root = await show(deps);
  await settle();
  net.armed = true;
  await click(root, "JSON");
  await settle(200);
  expect(alertText(root)).not.toContain("fehlt das Ende");
  expect(alertText(root)).toContain("nicht noch einmal laden");
  expect(saved).toEqual([]);
});

it("an export whose saving throws ends instead of writing forever", async () => {
  const { deps } = depsOf(serverOf(many(5)));
  const root = await show(deps);
  deps.remember = async () => {
    throw new Error("QuotaExceededError");
  };
  await click(root, "JSON");
  await settle(200);
  expect(button(root, "JSON").disabled).toBe(false);
});

it("honest: three devices writing all the time end green", async () => {
  const server = serverOf(many(700));
  const a = account(1, stateWith({ ...headAt(server.state.events, 100), accepted: 0 })).device();
  const w = wired({ now: a });
  const writes = { left: 6 };
  const { deps } = depsOf(server, {
    ...w,
    remember: async (stretch, seen) => {
      if (writes.left-- > 0) {
        server.append(SIGNED_IN);
        a.h.state = stateWith({ ...headAt(server.state.events), accepted: 0 });
      }
      return w.remember(stretch, seen);
    },
  });
  const root = await show(deps);
  await settle(500);
  expect(alertText(root)).toBe("");
  expect(server.state.requests).toBeLessThan(40);
  expect(a.h.state.auditSeen?.length).toBe(server.state.events.length);
});

it("attack: an alarm this device raised is gone when the server then serves the older state", async () => {
  const honest = serverOf(many(20));
  const lie = serverOf([...many(15), ...Array.from({ length: 15 }, () => ({ actor: ids.anna }))]);
  const old = stateWith({ ...headAt(honest.state.events, 10), accepted: 0 });
  const shared = account(1, stateWith({ ...headAt(honest.state.events, 20), accepted: 0 }));
  // Unlocked before the other device saved its head
  const b = shared.device(old);
  const deps = depsOf(lie, wired({ now: b })).deps;
  const first = await show(deps);
  await settle();
  expect(alertText(first)).toContain("stimmt nicht");
  leave();
  shared.replay(old);
  const again = await show(deps);
  await settle();
  expect(alertText(again)).toContain("stimmt nicht");
});

it("limit (P-20): a server that gives no account state at all leaves it green", async () => {
  const honest = serverOf(many(20));
  const lie = serverOf([...many(15), ...Array.from({ length: 15 }, () => ({ actor: ids.anna }))]);
  const b = account(1, stateWith({ ...headAt(honest.state.events, 10), accepted: 0 })).device();
  b.api.keys = async () => undefined;
  const { deps, saved } = depsOf(lie, wired({ now: b }));
  const root = await show(deps);
  await click(root, "JSON");
  await until(() => saved.length === 1);
  await settle();
  expect(alertText(root)).toBe("");
  expect(root.querySelector("[data-chain]")?.textContent).toContain("schließt an den Stand an");
  expect(chainIn(saved[0]).whole).toBe(true);
});
