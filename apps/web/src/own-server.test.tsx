import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { setLocale } from "@kennwort/ui";
import { type JSX, render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { KitContent } from "./account/kit.tsx";
import { membersPage } from "./app-pages.tsx";
import { createLabels } from "./labels/label-wiring.tsx";
import { createLinks } from "./links/links-wiring.tsx";
import type { Invoke } from "./mobile/native-send.ts";
import { startInApp } from "./mobile/start.tsx";
import { ownServer, setOwnServer } from "./own-server.ts";
import { LinkStep } from "./pairing/link-step.tsx";

// The mobile app's page comes from https://tauri.localhost. An address that leaves the device must
// name the server instead: nobody else can open the app's own
const SERVER = "https://kennwort.weber-haustechnik.test";

vi.mock("./links/link-dialog.tsx", () => ({
  LinkDialog: (props: { deps: { origin: string } }) => <p>{props.deps.origin}</p>,
}));
vi.mock("./members/members-page.tsx", () => ({
  MembersPage: (props: { origin: string }) => <p>{props.origin}</p>,
}));

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  setOwnServer(location.origin);
});
const mount = (view: () => JSX.Element) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view, root);
  flush();
  return root;
};
const entry = { id: "e".repeat(22), vault: "v".repeat(22), title: "Router" } as ShownEntry;
const keys = {
  accountId: new Uint8Array(16).fill(1),
  secretKey: new Uint8Array(16).fill(2),
  recoveryKey: new Uint8Array(32).fill(3),
};

it("is the page's own origin in the browser", () => {
  expect(ownServer()).toBe(location.origin);
});

it("the app starts with the server stored on the phone", async () => {
  const start = vi.fn();
  await startInApp(document.createElement("div"), start, (async () => SERVER) as Invoke);
  expect(start).toHaveBeenCalledWith(expect.any(Function), SERVER, expect.anything());
});

it("the recovery kit names the server", () => {
  setOwnServer(SERVER);
  mount(() => <KitContent keys={keys} company="Weber" remembered onDone={() => {}} />);
  const sheet = document.querySelector(".kennwort-print")?.textContent;
  expect(sheet).toContain(SERVER);
  expect(sheet).not.toContain(location.origin);
});

it("a label's code leads to the server", async () => {
  setOwnServer(SERVER);
  const labels = createLabels();
  mount(() => labels.dialog());
  labels.start(entry);
  flush();
  await vi.waitFor(() =>
    expect(document.querySelector("[data-link]")?.getAttribute("data-link")).toMatch(
      new RegExp(`^${SERVER}/`),
    ),
  );
});

it("a one-time link leads to the server", () => {
  setOwnServer(SERVER);
  const session = { opened: () => ({ token: "t" }) } as unknown as Parameters<
    typeof createLinks
  >[1];
  const links = createLinks({} as Parameters<typeof createLinks>[0], session);
  const root = mount(() => links.dialog(() => [entry]));
  links.start(entry);
  flush();
  expect(root.textContent).toBe(SERVER);
});

it("an invitation leads to the server", async () => {
  setOwnServer(SERVER);
  type Args = Parameters<typeof membersPage>;
  const page = membersPage({} as Args[0], {} as Args[1], {} as Args[2], {} as Args[3]);
  const root = mount(page);
  await vi.waitFor(() => expect(root.textContent).toBe(SERVER));
});

it("attack: only the pairing code names no address to open, unless the page is the server's own", () => {
  const shown = (server: string) => {
    setOwnServer(server);
    const link = { id: "p1", fingerprint: keys.recoveryKey, secret: keys.recoveryKey, server };
    const pairing = {
      id: "p1",
      pollToken: "t",
      link,
      keys: { publicKey: new Uint8Array(1216), secretKey: new Uint8Array(32) },
    };
    const root = mount(() => <LinkStep text="" pairing={pairing} />);
    const text = root.querySelector("[data-testid=pairing-link]")?.textContent;
    dispose();
    return text;
  };
  // In the app, connected to a server that may be a foreign one
  expect(shown(SERVER)).toMatch(/^kennwort:link#/);
  expect(shown(location.origin)?.startsWith(`${location.origin}/link#`)).toBe(true);
});
