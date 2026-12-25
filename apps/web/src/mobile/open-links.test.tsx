import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { Field } from "../frame/secret-field.tsx";
import type { Invoke } from "./native-send.ts";
import { startInApp } from "./start.tsx";

const SITE = "https://shop.example/login";
const invoke = vi.fn(async (command: string) =>
  command === "server_get" ? "https://kennwort.weber-haustechnik.test" : undefined,
);
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  invoke.mockClear();
});

/** Whether the webview itself would follow the link */
const click = (link: Element | null) =>
  link?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const started = () => startInApp(document.createElement("div"), vi.fn(), invoke as Invoke);

it("the website of an entry opens in the phone's browser, not in the app", async () => {
  await started();
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => <Field label="Website" value={SITE} href={SITE} toasts={createToasts()} />,
    root,
  );
  flush();
  expect(click(root.querySelector("a"))).toBe(false);
  expect(invoke).toHaveBeenCalledWith("open_link", { url: SITE });
});

it.each(["/entries", "mailto:a@shop.example"])("leaves %s alone", async (href) => {
  await started();
  document.body.innerHTML = `<a href="${href}"></a>`;
  // jsdom and the page do nothing with it; what counts is that the browser is not asked
  expect(click(document.querySelector("a"))).toBe(true);
  expect(invoke).not.toHaveBeenCalledWith("open_link", expect.anything());
});
