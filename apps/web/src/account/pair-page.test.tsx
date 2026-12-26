import type { PollAnswer } from "@kennwort/client/session/pairing-api.ts";
import { deviceCode, deviceEntryCode } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { answerPairing, type NewDevicePairing } from "../pairing/pairing.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession, type Session } from "../session/session.ts";
import { type PairDeps, PairPage } from "./pair-page.tsx";

// K-303 part 5 (P-04), the new device's page against a scripted server (review of K-303)
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const unlockedOwner = async () => {
  const api = fakeApi();
  const owner = createSession({ api, storage: memory(), derive });
  const made = await owner.setUp("richtiger-code", PASSPHRASE);
  const opened = owner.opened();
  if (!made.ok || !opened) throw new Error("setup");
  return { api, opened, secretKey: made.value.secretKey };
};

type Answer = { pkg: Uint8Array; code: string };

/** A server that answers "waiting" until the owner answered, then follows `script`, then 404 */
const pagedServer = async (
  script: (answer: () => Promise<Answer>) => Promise<(PollAnswer | undefined)[]>,
) => {
  const { api, opened, secretKey } = await unlockedOwner();
  let publicKey: Uint8Array | undefined;
  let made: Uint8Array | undefined;
  let answers: (PollAnswer | undefined)[] | undefined;
  const stand = {
    server: "https://kennwort.example",
    pairingKey: async () => publicKey,
    answerPairing: async (_t: string, _i: string, pkg: Uint8Array) => {
      made = pkg;
      return true;
    },
    keys: () => api.keys("signed-in-0"),
  };
  const server = {
    server: "https://kennwort.example",
    keys: () => api.keys("signed-in-0"),
    announcePairing: async (key: Uint8Array) => {
      publicKey = key;
      return { id: "p1", pollToken: "t1" };
    },
    cancelPairing: async () => true,
    pollPairing: async () => (answers ? answers.shift() : { state: "waiting" }),
    pairingKey: stand.pairingKey,
    answerPairing: stand.answerPairing,
    confirmPairing: async () => true,
  } as unknown as PairDeps;
  return {
    server,
    /** Once the page announced, the owner answers from the link the page shows */
    ready: async (link: NewDevicePairing["link"]) => {
      const answer = async () => {
        if (!publicKey) throw new Error("not announced");
        // The owner typed the entry code the page shows, and the passphrase
        const consent = {
          code: deviceEntryCode(publicKey, link.secret, link.server, link.id),
          passphrase: PASSPHRASE,
        };
        const result = await answerPairing(stand, opened, secretKey, link, consent, derive);
        if (!result.ok || !made) throw new Error("answer");
        return { pkg: made, code: deviceCode(publicKey, made) };
      };
      answers = await script(answer);
    },
  };
};

const linkFrom = (root: ParentNode) => {
  const text = root.querySelector("[data-testid=pairing-link]")?.textContent ?? "";
  const params = new URLSearchParams(text.slice(text.indexOf("#") + 1));
  return params;
};

const mount = (server: PairDeps) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: vi.fn(), replace: vi.fn() } as unknown as Navigation;
  const session = { adopt: vi.fn() } as unknown as Session;
  dispose = render(() => <PairPage nav={nav} session={session} api={server} pollMs={10} />, root);
  return { root, nav, session };
};

const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) {
    await new Promise((r) => setTimeout(r, 5));
    flush();
  }
};
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent === name) as HTMLButtonElement;
const alert = (root: ParentNode) => root.querySelector("[role=alert]")?.textContent;

const shownLink = async (root: ParentNode) => {
  await until(() => linkFrom(root).get("r") !== null);
  const { readPairingLink } = await import("../pairing/link.ts");
  const params = linkFrom(root);
  const link = readPairingLink(`#${params}`);
  if (!link?.server) throw new Error("no link");
  return { ...link, server: link.server };
};

describe("the new device's pairing page", () => {
  it("still joins when the other device confirms before this one agrees", async () => {
    const paged = await pagedServer(async (answer) => {
      const { pkg } = await answer();
      // The confirmation comes before the user here agrees; the server then forgets the pairing
      return [{ state: "confirmed", package: pkg, token: "signed-in-0" }];
    });
    const { root, nav, session } = mount(paged.server);
    const link = await shownLink(root);
    // Beside the QR code: the entry code over this device's key and the link's secret
    expect(root.querySelector("[data-testid=entry-code]")?.textContent).toMatch(
      /^(\w{4} ){2}\w{4}$/,
    );
    // This page is not the server's own (in the mobile app it never is): no address to open
    expect(root.querySelector("[data-testid=pairing-link]")?.textContent).toMatch(
      /^kennwort:link#/,
    );
    await paged.ready(link);
    await until(() => !!root.querySelector("[data-testid=pairing-code]"));
    // A few more polls run out (404) while the user compares the codes
    await new Promise((r) => setTimeout(r, 80));
    flush();
    expect(alert(root)).toBeUndefined();
    button(root, "Code stimmt").click();
    await until(() => (nav.replace as ReturnType<typeof vi.fn>).mock.calls.length > 0);
    expect(session.adopt).toHaveBeenCalled();
    expect(nav.replace).toHaveBeenCalledWith("/entries");
  });

  it("does not join with a package other than the one whose code the user agreed to", async () => {
    const paged = await pagedServer(async (answer) => {
      const first = await answer();
      const second = await answer();
      return [
        ...Array.from({ length: 5 }, () => ({ state: "answered", code: first.code }) as const),
        { state: "confirmed", package: second.pkg, token: "signed-in-0" },
      ];
    });
    const { root, nav, session } = mount(paged.server);
    await paged.ready(await shownLink(root));
    await until(() => !!root.querySelector("[data-testid=pairing-code]"));
    button(root, "Code stimmt").click();
    await until(
      () => !!alert(root) || (nav.replace as ReturnType<typeof vi.fn>).mock.calls.length > 0,
    );
    await new Promise((r) => setTimeout(r, 50));
    flush();
    expect(alert(root)).toBe("Das Verbinden hat nicht geklappt. Starte es neu.");
    expect(session.adopt).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  // Issue 175: before the confirmation the code is only the server's word
  it("does not join when the server named another code than the package gives", async () => {
    const paged = await pagedServer(async (answer) => {
      const { pkg, code } = await answer();
      const lie = code === "000000" ? "000001" : "000000";
      return [
        ...Array.from({ length: 5 }, () => ({ state: "answered", code: lie }) as const),
        { state: "confirmed", package: pkg, token: "signed-in-0" },
      ];
    });
    const { root, nav, session } = mount(paged.server);
    await paged.ready(await shownLink(root));
    await until(() => !!root.querySelector("[data-testid=pairing-code]"));
    button(root, "Code stimmt").click();
    await until(() => !!alert(root));
    await new Promise((r) => setTimeout(r, 50));
    flush();
    expect(alert(root)).toBe("Das Verbinden hat nicht geklappt. Starte es neu.");
    expect(session.adopt).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
