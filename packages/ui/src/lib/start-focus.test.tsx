import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { createStartFocus } from "./start-focus.ts";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const Screen = (props: { server: string }) => (
  <form ref={createStartFocus()}>
    <input name="server" value={props.server} />
    <input name="key" />
  </form>
);
const focused = (server: string, mouse: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: mouse && query === "(hover: hover)",
  }));
  const root = document.body.appendChild(document.createElement("div"));
  mounted.dispose = render(() => <Screen server={server} />, root);
  flush();
  return document.activeElement?.getAttribute("name") ?? undefined;
};

it("starts in the first field that is still empty", () => {
  expect(focused("", true)).toBe("server");
  mounted.dispose();
  expect(focused("https://kennwort.test", true)).toBe("key");
});

it("leaves the focus alone on a touch screen, where it would open the keyboard (#164)", () => {
  expect(focused("", false)).toBeUndefined();
});
