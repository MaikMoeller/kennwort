import { setLocale } from "@kennwort/ui";
import { type JSX, render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecoverPage } from "./account/recover-page.tsx";
import { SetupPage } from "./account/setup-page.tsx";
import { UnlockPage } from "./account/unlock-page.tsx";
import { LinkForm } from "./companies/companies-page.tsx";
import { MadeLinkView } from "./links/link-form.tsx";
import { InviteForm } from "./members/invite-form.tsx";
import type { Navigation } from "./navigation.ts";
import { derive, fakeApi, memory } from "./session/session.test-kit.ts";
import { createSession } from "./session/session.ts";

// A key, a code or a link in a text field is no word: the browser must not check its spelling (some
// do it with a service on the net), capitalize it or correct it. Solid 2 leaves an attribute out for
// `false`, so only the rendered element shows whether the field says so
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const mount = (view: () => JSX.Element) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(view, root);
  flush();
  return root;
};

const field = (root: ParentNode, label: string) => {
  const found = [...root.querySelectorAll("label")].find((l) => l.textContent === label);
  const input = found && root.querySelector(`#${CSS.escape(found.htmlFor)}`);
  if (!input) throw new Error(`no field ${label}`);
  return input;
};

const typing = (input: Element) => ({
  spellcheck: input.getAttribute("spellcheck"),
  autocapitalize: input.getAttribute("autocapitalize"),
  autocorrect: input.getAttribute("autocorrect"),
});
const verbatim = { spellcheck: "false", autocapitalize: "off", autocorrect: "off" };

const nav = { go: vi.fn() } as unknown as Navigation;
const session = () => createSession({ api: fakeApi(), storage: memory(), derive });

describe("fields that hold a key, a code or a link", () => {
  it("unlock: account ID and Secret Key", () => {
    const root = mount(() => <UnlockPage nav={nav} session={session()} />);
    expect(typing(field(root, "Konto-ID"))).toEqual(verbatim);
    expect(typing(field(root, "Geräteschlüssel (Secret Key)"))).toEqual(verbatim);
  });

  it("recover: account ID and recovery key", () => {
    const root = mount(() => <RecoverPage nav={nav} session={session()} />);
    expect(typing(field(root, "Konto-ID"))).toEqual(verbatim);
    expect(typing(field(root, "Wiederherstellungsschlüssel (Recovery Key)"))).toEqual(verbatim);
  });

  it("setup: the setup code", () => {
    const root = mount(() => <SetupPage nav={nav} session={session()} />);
    expect(typing(field(root, "Einrichtungs-Code"))).toEqual(verbatim);
  });

  it("companies: the join link or setup code", () => {
    const root = mount(() => (
      <LinkForm
        title="Betrieb beitreten"
        field="Einladungslink"
        hint=""
        submit="Beitreten"
        onLink={async () => ({ ok: true, value: "a" })}
        onLinked={() => {}}
      />
    ));
    expect(typing(field(root, "Einladungslink"))).toEqual(verbatim);
  });

  it("members: the invitation link made", async () => {
    const root = mount(() => <InviteForm onInvite={async () => "https://kennwort.test/#join=x"} />);
    const name = root.querySelector("input") as HTMLInputElement;
    name.value = "Lea";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    flush();
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    for (let i = 0; i < 10; i++) await Promise.resolve();
    flush();
    expect(typing(root.querySelector("[data-testid=invitation-link]") as Element)).toEqual(
      verbatim,
    );
  });

  it("one-time links: the address made", () => {
    const made = { address: "https://kennwort.test/s#k=abc", expiresAt: 0 };
    const root = mount(() => <MadeLinkView made={made} onDone={() => {}} />);
    expect(typing(root.querySelector("input") as Element)).toEqual(verbatim);
  });
});
