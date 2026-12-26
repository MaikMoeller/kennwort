import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { pairingLink } from "../pairing/link.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";

// P-04: the app reads the code off the new device itself, also one with no web address
const read = vi.hoisted(() => ({ text: "" }));
vi.mock("../qr/qr-source.ts", () => ({
  hasCamera: () => false,
  openCamera: vi.fn(),
  pixelsOfVideo: vi.fn(),
  pixelsOfImage: async () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
}));
vi.mock("../qr/qr.ts", () => ({ readQr: async () => read.text }));
const { AddDevicePage } = await import("./add-device-page.tsx");

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

it("takes the link of the new device from a scanned code, and no other code", async () => {
  setLocale("de", { reload: false });
  const session = createSession({ api: fakeApi(), storage: memory(), derive });
  if (!(await session.setUp("richtiger-code", PASSPHRASE)).ok) throw new Error("setup");
  flush();
  const api = {
    server: "https://kennwort.example",
    company: async () => undefined,
    members: async () => undefined,
  } as unknown as Parameters<typeof AddDevicePage>[0]["api"];
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: vi.fn() } as unknown as Navigation;
  dispose = render(
    () => <AddDevicePage nav={nav} session={session} api={api} link={undefined} derive={derive} />,
    root,
  );
  flush();
  [...root.querySelectorAll("button")].find((b) => b.textContent?.includes("QR-Code"))?.click();
  flush();
  const file = document.querySelector<HTMLInputElement>("input[type=file]");
  if (!file) throw new Error("no way to give an image");
  Object.defineProperty(file, "files", { value: [new File(["x"], "code.png")] });
  const give = () => file.dispatchEvent(new Event("change", { bubbles: true }));

  read.text = "otpauth://totp/DATEV:jonas?secret=JBSWY3DPEHPK3PXP";
  give();
  await vi.waitFor(() => {
    flush();
    expect(document.body.textContent).toContain("kein Link");
  });
  expect(root.querySelector("input")?.value).toBe("");

  const secret = new Uint8Array(32).fill(1);
  const server = "https://kennwort.example";
  read.text = pairingLink({ id: "p1", fingerprint: secret, secret, server });
  expect(read.text).toMatch(/^kennwort:/);
  give();
  await vi.waitFor(() => {
    flush();
    expect(root.querySelector("input")?.value).toBe(read.text);
  });
  expect(document.querySelector("input[type=file]")).toBeNull();
});
