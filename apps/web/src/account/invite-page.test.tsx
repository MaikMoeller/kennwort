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

/** The page of an invitation; `names` are what its link says about who invites (#326) */
const opened = (names: Record<string, string> = {}) => {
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
    ...names,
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
  return { element, held };
};

const accepted = async (names: Record<string, string> = {}) => {
  const { element, held } = opened(names);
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

// #326: who invites and to which company stands in the link's fragment, as nobody else could say it
describe("who invites, as the link says", () => {
  const claimed = (page: ParentNode) =>
    page.querySelector("[data-testid=invite-names]")?.textContent ?? undefined;

  it("shows both names and that Kennwort could not check them", () => {
    const { element } = opened({ by: "Jonas Weber", company: "Weber Haustechnik" });
    expect(claimed(element)).toContain("Jonas Weber");
    expect(claimed(element)).toContain("Weber Haustechnik");
    expect(claimed(element)).toContain("geprüft ist es nicht");
  });

  it("asks for the passphrase without names for a link from before", () => {
    const { element } = opened();
    expect(claimed(element)).toBeUndefined();
    expect(element.querySelectorAll("input[type=password]")).toHaveLength(2);
  });

  it("leaves out a name that is too long, hides characters or turns the direction", () => {
    for (const by of ["x".repeat(65), "Jonas\u202eWeber", "Jonas\u0007", "Jonas\u200bWeber", " "]) {
      const { element } = opened({ by, company: "Weber Haustechnik" });
      expect(claimed(element)).toContain("Weber Haustechnik");
      expect(claimed(element)).not.toContain("Eingeladen von");
      expect(element.querySelectorAll("input[type=password]")).toHaveLength(2);
      dispose();
    }
  });

  it("shows a name as text, never as markup", () => {
    const { element } = opened({ by: "<img src=x>" });
    expect(claimed(element)).toContain("<img src=x>");
    expect(element.querySelector("img")).toBeNull();
  });

  it("says so when the company signed another name than the link's", async () => {
    const { element, reply } = await accepted({ company: "Weber Haustechnik" });
    expect(element.querySelector("[role=alert]")).toBeNull();
    await reply(answer("Fremde Firma"));
    const alert = element.querySelector("[role=alert]")?.textContent;
    expect(alert).toContain("„Weber Haustechnik“");
    expect(alert).toContain("„Fremde Firma“");
  });

  it("stays quiet when the names agree or the link names no company", async () => {
    for (const names of [{ company: "weber haustechnik" }, { company: "Weber Haustechnik" }, {}]) {
      const { element, reply } = await accepted(names);
      await reply(answer("Weber Haustechnik"));
      expect(kitCompany(element)).toBe("Weber Haustechnik");
      expect(element.querySelector("[role=alert]")).toBeNull();
      dispose();
    }
  });
});
