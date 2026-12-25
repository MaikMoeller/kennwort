// #275: a page loaded apart from the start file: at once when it is there, a word while it is not,
// a message instead of an empty page when it cannot be loaded, and nothing after the lock
import { setLocale } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { type Component, createSignal, Errored, flush, Show } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { lazyPart } from "./lazy-part.tsx";

const box: { dispose: () => void } = { dispose: () => {} };
afterEach(() => {
  box.dispose();
  document.body.innerHTML = "";
});

const show = (ui: () => JSX.Element) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  box.dispose = render(ui, root);
  flush();
  return root;
};

/** Past the promises of a load, then whatever Solid has to show */
const settled = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  flush();
};

type Props = { name: string };
const Page: Component<Props> = (props) => <h1>{props.name}</h1>;

/** A load the test ends when it wants to */
const pendingLoad = () => {
  const { promise, resolve, reject } = Promise.withResolvers<Component<Props>>();
  return { load: () => promise, resolve, reject };
};

describe("lazyPart", () => {
  it("says that it loads, then shows the page, whose props stay live", async () => {
    const { load, resolve } = pendingLoad();
    const Part = lazyPart(load);
    const [name, setName] = createSignal("Protokoll");
    const root = show(() => <Part name={name()} />);
    expect(root.querySelector('[role="status"]')?.textContent).toBe("Wird geladen …");
    resolve(Page);
    await settled();
    expect(root.innerHTML).toBe("<h1>Protokoll</h1>");
    setName("Import");
    flush();
    expect(root.querySelector("h1")?.textContent).toBe("Import");
  });

  it("shows a preloaded page at once, without the word in between", async () => {
    const Part = lazyPart(async () => Page);
    await Part.preload();
    expect(show(() => <Part name="Export" />).innerHTML).toBe("<h1>Export</h1>");
  });

  it("says when the page cannot be loaded, offers to reload and leaves the rest alone", async () => {
    const Part = lazyPart<Props>(() => Promise.reject(new TypeError("Failed to fetch")));
    const root = show(() => (
      <>
        <nav>Kennwort</nav>
        <Part name="Import" />
      </>
    ));
    await settled();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("konnte nicht geladen");
    expect(root.querySelector("button")?.textContent).toBe("Neu laden");
    expect(root.querySelector("nav")?.textContent).toBe("Kennwort");
  });

  it("tries again the next time the page is opened, also after a failed preload", async () => {
    const answers: (() => Promise<Component<Props>>)[] = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => Page,
    ];
    const Part = lazyPart<Props>(() => (answers.shift() ?? (async () => Page))());
    await expect(Part.preload()).rejects.toThrow();
    const root = show(() => <Part name="Import" />);
    await settled();
    expect(root.innerHTML).toBe("<h1>Import</h1>");
  });

  it("hands an error of the page itself on, instead of blaming the connection", async () => {
    const Broken: Component<Props> = () => {
      throw new Error("a bug in the page");
    };
    const Part = lazyPart<Props>(async () => Broken);
    await Part.preload();
    const root = show(() => (
      <Errored fallback={(error) => <p>{String(error())}</p>}>
        <Part name="Import" />
      </Errored>
    ));
    expect(root.textContent).toBe("Error: a bug in the page");
  });

  it("locks at once while a page loads, and shows nothing of it when it arrives (P-03)", async () => {
    const { load, resolve } = pendingLoad();
    const ran: string[] = [];
    const Part = lazyPart(load);
    const [opened, setOpened] = createSignal(false);
    const root = show(() => (
      <Show when={opened()} fallback={<p>Gesperrt</p>}>
        <Part name="Geheim" />
      </Show>
    ));
    setOpened(true);
    flush();
    expect(root.querySelector('[role="status"]')).not.toBeNull();
    setOpened(false);
    flush();
    expect(root.innerHTML).toBe("<p>Gesperrt</p>");
    resolve((props) => {
      ran.push(props.name);
      return <h1>{props.name}</h1>;
    });
    await settled();
    expect(root.innerHTML).toBe("<p>Gesperrt</p>");
    expect(ran).toEqual([]);
  });
});
