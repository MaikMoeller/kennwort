// #184: the log against what this account saw before: a restored server, an attack, and the
// person who decides which of the two it was
import { type AuditEvent, type AuditSeen, acceptAuditHead } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { depsOf, headAt, ids, serverOf } from "./audit.test-kit.ts";
import {
  alertText,
  button,
  click,
  many,
  rowText,
  show,
  status,
  until,
} from "./audit-page.test-kit.tsx";

const ACCEPT = "Neuen Stand annehmen";
const SIGNED_IN = {
  actor: ids.jonas,
  action: "signed-in",
  subject: "session",
  signature: new Uint8Array(),
} as const;
const dialog = (root: ParentNode) => root.querySelector("dialog");
const isOpen = (root: ParentNode) => dialog(root)?.open === true;
const offers = (root: ParentNode) =>
  [...root.querySelectorAll("button")].some(
    (b) => b.textContent?.includes(ACCEPT) && !b.closest("dialog"),
  );
const inDialog = (root: ParentNode, text: string) => button(dialog(root) as ParentNode, text);

/** A server restored from a backup of 700 events; this account had seen 1 200 */
const restored = (lie?: (page: AuditEvent[]) => AuditEvent[]) => {
  const server = serverOf(many(1200), lie ? { lie } : {});
  const seen: AuditSeen = { ...headAt(server.state.events), accepted: 0 };
  server.state.events = server.state.events.slice(0, 700);
  return { server, seen };
};
const withAccept = (server: ReturnType<typeof serverOf>, seen: AuditSeen) => {
  const state = { seen, accepted: 0 };
  const made = depsOf(server, {
    seen: () => state.seen,
    accept: async (_, head) => {
      state.accepted += 1;
      state.seen = acceptAuditHead(state.seen, head);
      return { state: "accepted", seen: state.seen };
    },
  });
  return { ...made, state };
};

describe("a log that does not continue the one seen", () => {
  it("is checked down to the first event all the same, without a click", async () => {
    const { server, seen } = restored();
    const root = await show(depsOf(server, { seen: () => seen }).deps);
    expect(alertText(root)).toContain("ab Nr. 700 fehlt das Ende");
    expect(alertText(root)).toContain("aus einem Backup wiederhergestellt");
    expect(status(root)).toContain("Die 700 Ereignisse, die der Server zeigt, hängen lückenlos");
    // Neither green nor "none changed": nobody can tell
    expect(status(root)).not.toContain("geprüft");
    expect(root.querySelector("[data-chain] .text-success")).toBeNull();
  });

  it("attack: hides no changed line, and the backup excuses none", async () => {
    const { server, seen } = restored((page) =>
      page.map((e) => (e.seq === 4 ? { ...e, actor: ids.anna } : e)),
    );
    const { deps, saved } = depsOf(server, { seen: () => seen });
    const root = await show(deps);
    expect(alertText(root)).toContain("Nr. 4 wurde nachträglich geändert");
    expect(alertText(root)).toContain("ab Nr. 700 fehlt das Ende");
    expect(alertText(root)).not.toContain("Backup");
    expect(offers(root)).toBe(false);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    expect(JSON.parse(new TextDecoder().decode(saved[0]?.bytes)).chain).toMatchObject({
      whole: false,
      problem: { problem: "changed", seq: 4 },
      seenBefore: { problem: "truncated", seq: 700 },
    });
  });

  it("says nothing of a backup when only the chain is broken", async () => {
    const server = serverOf(many(20), { lie: (page) => page.filter((e) => e.seq !== 7) });
    const root = await show(depsOf(server).deps);
    expect(alertText(root)).toContain("Nr. 7 fehlt");
    expect(alertText(root)).not.toContain("Backup");
    expect(offers(root)).toBe(false);
  });

  it("stands in the JSON beside a chain that holds", async () => {
    const { server, seen } = restored();
    const { deps, saved } = depsOf(server, { seen: () => seen });
    const root = await show(deps);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    const { chain } = JSON.parse(new TextDecoder().decode(saved[0]?.bytes));
    expect(chain).toEqual({
      whole: false,
      checked: { from: 0, to: 699 },
      unchecked: [],
      seenBefore: { problem: "truncated", seq: 700 },
    });
  });
});

describe("accepting the new state", () => {
  it("is not offered while the log joins what was seen", async () => {
    const root = await show(depsOf(serverOf(many(20))).deps);
    expect(offers(root)).toBe(false);
  });

  it("asks first, says what is lost, and changes nothing when cancelled", async () => {
    const { server, seen } = restored();
    const { deps, state } = withAccept(server, seen);
    const root = await show(deps);
    await click(root, ACCEPT);
    expect(isOpen(root)).toBe(true);
    const text = dialog(root)?.textContent ?? "";
    expect(text).toContain("Dein Konto hat 1.200 Ereignisse gesehen, der Server zeigt noch 700");
    expect(text).toContain("Frag vorher, wer ihn betreibt");
    expect(text).toContain("Dann brich ab");
    inDialog(root, "Abbrechen").click();
    await until(() => !isOpen(root));
    expect(state.accepted).toBe(0);
    expect(alertText(root)).toContain("fehlt das Ende");
  });

  it("ends the report, and the next cut is reported anew", async () => {
    const { server, seen } = restored();
    const { deps, state } = withAccept(server, seen);
    const root = await show(deps);
    await click(root, ACCEPT);
    inDialog(root, ACCEPT).click();
    await until(() => !isOpen(root));
    expect(state.seen).toEqual({ ...headAt(server.state.events), accepted: 1 });
    expect(alertText(root)).toBe("");
    expect(status(root)).toContain("Alle 700 Ereignisse geprüft");
    expect(document.activeElement?.textContent).toBe("Prüfung");
    server.state.events = server.state.events.slice(0, 650);
    const again = await show(deps);
    expect(alertText(again)).toContain("ab Nr. 650 fehlt das Ende");
  });

  it("names the event that was replaced in a log written anew", async () => {
    const seen = { ...headAt(serverOf(many(20)).state.events, 15), accepted: 2 };
    const server = serverOf([{ actor: ids.anna }, ...many(19)]);
    const { deps } = withAccept(server, seen);
    const root = await show(deps);
    expect(rowText(root, 14)).toContain("Hier stimmt das Protokoll nicht");
    await click(root, ACCEPT);
    expect(dialog(root)?.textContent).toContain("Nr. 14 ist ein anderes Ereignis");
  });

  it("stays open and says so when it could not be saved", async () => {
    const { server, seen } = restored();
    const root = await show(depsOf(server, { seen: () => seen }).deps);
    await click(root, ACCEPT);
    inDialog(root, ACCEPT).click();
    await until(() => alertText(root).includes("nicht speichern"));
    expect(isOpen(root)).toBe(true);
    expect(alertText(root)).toContain("fehlt das Ende");
  });
});

describe("accepting while another device of the account does the same", () => {
  it("shows another device's state first instead of overwriting it unseen", async () => {
    const { server, seen } = restored();
    const other: AuditSeen = { length: 900, hash: new Uint8Array(32).fill(3), accepted: 1 };
    const asked: (AuditSeen | undefined)[] = [];
    const { deps } = depsOf(server, {
      seen: () => seen,
      accept: async (expected) => {
        asked.push(expected);
        return { state: "changed", seen: other };
      },
    });
    const root = await show(deps);
    await click(root, ACCEPT);
    inDialog(root, ACCEPT).click();
    await until(() => alertText(root).includes("anderes Gerät"));
    expect(dialog(root)?.textContent).toContain("Dein Konto hat 900 Ereignisse gesehen");
    inDialog(root, ACCEPT).click();
    await until(() => asked.length === 2);
    expect(asked).toEqual([seen, other]);
  });

  it("compares another device's state with the log as it is now, not as it was loaded", async () => {
    const server = serverOf(many(20));
    const seen: AuditSeen = { ...headAt(server.state.events), accepted: 0 };
    server.state.events = server.state.events.slice(0, 10);
    const { deps } = depsOf(server, {
      seen: () => seen,
      accept: async () => ({
        state: "changed",
        seen: { ...headAt(server.state.events), accepted: 1 },
      }),
    });
    const root = await show(deps);
    // The other device signs in, which adds a line, and accepts the log of 11 events
    server.append(SIGNED_IN);
    await click(root, ACCEPT);
    inDialog(root, ACCEPT).click();
    await until(() => !isOpen(root));
    expect(alertText(root)).toBe("");
    expect(status(root)).toContain("Alle 11 Ereignisse geprüft");
    expect(offers(root)).toBe(false);
    expect(document.activeElement?.textContent).toBe("Prüfung");
  });

  it("offers to try again when the log cannot be loaded anew", async () => {
    const { server, seen } = restored();
    const net = { down: false };
    const { deps } = depsOf(server, {
      seen: () => seen,
      page: async (place) => (net.down ? undefined : server.page(place)),
      accept: async () => {
        net.down = true;
        return { state: "changed", seen: { ...headAt(server.state.events), accepted: 1 } };
      },
    });
    const root = await show(deps);
    await click(root, ACCEPT);
    inDialog(root, ACCEPT).click();
    await until(() => alertText(root).includes("nicht laden"));
    expect(isOpen(root)).toBe(false);
    net.down = false;
    await click(root, "Noch einmal versuchen");
    expect(alertText(root)).toBe("");
    expect(status(root)).toContain("schließt an den Stand an");
  });
});

it("another device remembers a newer line while the page loads: nothing is missing", async () => {
  const server = serverOf(many(20));
  const box = { seen: { ...headAt(server.state.events), accepted: 0 } as AuditSeen };
  const { deps } = depsOf(server, {
    seen: () => box.seen,
    open: async () => {
      // Loading the people anew may merge the state another device wrote
      server.append(SIGNED_IN);
      box.seen = { ...headAt(server.state.events), accepted: 0 };
    },
  });
  const root = await show(deps);
  expect(alertText(root)).toBe("");
  expect(status(root)).toContain("schließt an den Stand an");
});

it("attack: a cut log stands out by the head another device saw, merged while the page loads", async () => {
  const server = serverOf(many(100));
  const box = { seen: { ...headAt(server.state.events, 10), accepted: 0 } as AuditSeen };
  const other: AuditSeen = { ...headAt(server.state.events), accepted: 0 };
  server.state.events = server.state.events.slice(0, 50);
  const { deps } = depsOf(server, {
    seen: () => box.seen,
    open: async () => {
      box.seen = other;
    },
  });
  const root = await show(deps);
  expect(alertText(root)).toContain("ab Nr. 50 fehlt das Ende");
});

it("loads the newest page a second time at most, however often another device writes", async () => {
  const server = serverOf(many(20));
  const box = { seen: { ...headAt(server.state.events), accepted: 0 } as AuditSeen };
  const { deps } = depsOf(server, {
    seen: () => box.seen,
    open: async () => {
      server.append(SIGNED_IN);
      box.seen = { ...headAt(server.state.events), accepted: 0 };
    },
  });
  const root = await show(deps);
  expect(server.state.requests).toBe(2);
  expect(alertText(root)).toBe("");
});
