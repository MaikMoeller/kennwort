import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import type { Invoke } from "./native-send.ts";
import { startInApp } from "./start.tsx";

const STORED = "https://kennwort.weber-haustechnik.test";

// P-02, P-04: sign-in signatures and pairing links name it; the app's own origin is no server's
it("starts with the address of the stored server, not with the app's own origin", async () => {
  const invoke = (async (command: string) =>
    command === "server_get" ? STORED : null) as unknown as Invoke;
  const servers: string[] = [];
  const root = document.createElement("div");
  await startInApp(root, (_send, server) => void servers.push(server), invoke);
  expect(servers).toEqual([STORED]);
});

it("starts with the address typed at the first start", async () => {
  const invoke = (async (command: string) =>
    command === "server_set" ? STORED : null) as unknown as Invoke;
  const servers: string[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  await startInApp(root, (_send, server) => void servers.push(server), invoke);
  flush();
  const input = root.querySelector("input");
  if (!input) throw new Error("no field");
  input.value = STORED;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
  const submit = new Event("submit", { bubbles: true, cancelable: true });
  root.querySelector("form")?.dispatchEvent(submit);
  await vi.waitFor(() => expect(servers).toEqual([STORED]));
  root.remove();
});
