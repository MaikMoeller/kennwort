import { encodeBytes, type Policy, signPolicy, standardPolicy } from "@kennwort/core";
import { ed25519KeyPair, rootFingerprint } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { InvitePage } from "./invite-page.tsx";

// #178: the kit of someone invited names the company only once its policy checked out under the
// root of the link; until then, and when that fails, it claims no name at all
let dispose = () => {};
afterEach(() => {
  dispose();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const root = ed25519KeyPair(new Uint8Array(32).fill(5));
const companyId = new Uint8Array(16).fill(6);
const answer = (name?: string) => ({
  id: encodeBytes(companyId),
  rootPublicKey: root.publicKey as Uint8Array,
  policy: signPolicy(root.secretKey, {
    ...standardPolicy(companyId),
    version: 1,
    ...(name === undefined ? {} : { name }),
  }) as Policy | null,
  recoveryPublicKey: null,
});
type Company = ReturnType<typeof answer> | undefined;

const kitCompany = (page: ParentNode) =>
  page.querySelector("[data-testid=kit-company]")?.textContent;

/** Saves the kit as the person does and returns the file's text */
const savedPdf = async (page: ParentNode) => {
  const saved: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    saved.push(file as Blob);
    return "blob:kit";
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  [...page.querySelectorAll("button")]
    .find((button) => button.textContent?.includes("Als PDF speichern"))
    ?.click();
  flush();
  return (await saved[0]?.text()) ?? "";
};

const accepted = async () => {
  setLocale("de", { reload: false });
  const held = Promise.withResolvers<Company>();
  const session = createSession({ api: fakeApi(), storage: memory(), derive });
  const api = {
    company: () => held.promise,
    savePolicy: async () => false,
    keys: async () => undefined,
    writeState: async () => ({ ok: true }),
  } as never;
  const hash = `#${new URLSearchParams({
    token: "einladung",
    s: encodeBytes(new Uint8Array(32).fill(8)),
    root: encodeBytes(rootFingerprint(root.publicKey)),
  })}`;
  const element = document.createElement("div");
  document.body.append(element);
  dispose = render(
    () => (
      <InvitePage
        nav={{ go: vi.fn() } as unknown as Navigation}
        session={session}
        api={api}
        id={encodeBytes(new Uint8Array(16).fill(9))}
        hash={hash}
      />
    ),
    element,
  );
  flush();
  for (const field of element.querySelectorAll<HTMLInputElement>("input[type=password]")) {
    field.value = PASSPHRASE;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  flush();
  element.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => {
    flush();
    expect(element.querySelector("[data-testid=secret-key]")).not.toBeNull();
  });
  const reply = async (company: Company) => {
    held.resolve(company);
    for (let i = 0; i < 20; i++) await new Promise((done) => setTimeout(done, 0));
    flush();
  };
  return { element, reply };
};

describe("the kit after an invitation", () => {
  it("shows the keys at once without a company, also in the PDF, while the policy loads", async () => {
    const { element } = await accepted();
    expect(kitCompany(element)).toBeUndefined();
    const pdf = await savedPdf(element);
    expect(pdf).toContain("(Ger\\344teschl\\374ssel \\(Secret Key\\))");
    expect(pdf).not.toContain("(Firma)");
    expect(pdf).not.toContain("Eigene Firma");
  });

  it("claims no name when the policy cannot be loaded or does not check out", async () => {
    const other = { ...answer("Fremd"), rootPublicKey: ed25519KeyPair().publicKey };
    for (const company of [undefined, other]) {
      const { element, reply } = await accepted();
      await reply(company);
      expect(kitCompany(element)).toBeUndefined();
      dispose();
    }
  });

  it("says „Eigene Firma“ once it is certain that nobody signed a name", async () => {
    const { element, reply } = await accepted();
    await reply(answer());
    expect(kitCompany(element)).toBe("Eigene Firma");
  });
});
