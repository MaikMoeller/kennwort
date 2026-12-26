import {
  type AccountUpload,
  type Certificate,
  certify,
  createAccount,
  depositFor,
  emptyState,
  encodeBytes,
  grantRecoveryKey,
  type MemberView,
  newCompanyRecoveryKey,
  openDevicePackage,
  recoveryPolicy,
  standardPolicy,
} from "@kennwort/core";
import { deviceEntryCode, deviceFingerprint, randomBytes, xwingKeyPair } from "@kennwort/crypto";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { pairingLink } from "../pairing/link.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { type AddDeviceDeps, AddDevicePage } from "./add-device-page.tsx";

// K-605 (P-27) with issue 175: Jonas owns Müller Elektro from a further account of his home
// account. That account's passphrase is one the device made up and never shows; the passphrase the
// dialog asks him for is the one he knows, the home's. The member list is the stand-in here; the
// consent, the recovery key and the package are the real ones.
const members = vi.hoisted(() => ({ loaded: undefined as unknown }));
vi.mock("../members/members.ts", async (actual) => ({
  ...(await actual<typeof import("../members/members.ts")>()),
  loadMembers: async () => members.loaded,
}));

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

/** Jonas unlocked at home, then owner of a further company, which is on screen */
const jonasOwnsMueller = async () => {
  const uploads: AccountUpload[] = [];
  const companies: { id: Uint8Array; rootPublicKey: Uint8Array }[] = [];
  const certificates: Certificate[] = [];
  const base = fakeApi();
  const account = {
    ...fakeApi({
      setup: async (code, companyId, upload, rootPublicKey) => {
        uploads.push(upload);
        companies.push({ id: companyId, rootPublicKey });
        return base.setup(code, companyId, upload, rootPublicKey);
      },
      uploadKeys: async (_token, _upload, certificate) => {
        if (certificate) certificates.push(certificate);
        return true;
      },
    }),
    signIn: base.signIn,
    keys: base.keys,
  };
  const session = createSession({ api: account, storage: memory(), derive });
  if (!(await session.setUp("richtiger-code", PASSPHRASE)).ok) throw new Error("setup");
  flush();
  const home = session.opened();
  const linked = await session.companies.setUp(
    stateServer(uploads[0] as AccountUpload).deps,
    "Müller Elektro",
    "richtiger-code",
    "Mia Müller",
  );
  if (!home || !linked.ok) throw new Error("further company");
  flush();
  if (!(await session.companies.switchTo(linked.value)).ok) throw new Error("switch");
  flush();
  const owner = session.opened();
  const company = companies[1];
  const ownerCert = certificates[1];
  const rootSecretKey = owner?.state.rootSecretKey;
  if (!owner || !company || !ownerCert || !rootSecretKey) throw new Error("owner");
  // The server keeps the two accounts apart: each session reads its own account's keys
  const keys = (token: string) => base.keys(token === home.token ? "signed-in-0" : "signed-in-1");
  return { session, home, owner, company, ownerCert, rootSecretKey, keys };
};

/** The company with Anna, a member with a deposit, and Bernd; the device that asks for recovery */
const jonasAtMueller = async () => {
  const { session, home, owner, company, ownerCert, rootSecretKey, keys } =
    await jonasOwnsMueller();
  const member = (passphrase: string) =>
    createAccount(passphrase, emptyState(owner.state.rootFingerprint), { derive });
  const anna = member("Anna Heizung Bad");
  const bernd = member("Bernd Kabel Dose");
  const annaCert = certify(rootSecretKey, {
    accountId: anna.accountId,
    xwingPublicKey: anna.keyBlock.xwing.publicKey,
    edPublicKey: anna.keyBlock.ed.publicKey,
    companyId: company.id,
    role: "member",
    issuedAt: 1,
  });
  const key = newCompanyRecoveryKey();
  const policy = recoveryPolicy(rootSecretKey, standardPolicy(company.id), key.fingerprint);
  const deposited = depositFor(policy, key.publicKey, undefined, anna);
  if (deposited.kind !== "deposit") throw new Error("deposit");
  const certified = { status: "certified" as const };
  const me: MemberView = {
    ...certified,
    accountId: owner.accountId,
    name: "Jonas",
    role: "owner",
    certificate: ownerCert,
  };
  const annaView: MemberView = {
    ...certified,
    accountId: anna.accountId,
    name: "Anna",
    role: "member",
    certificate: annaCert,
  };
  // Shown and offered like Anna; nobody recovers him here
  const berndView: MemberView = { ...annaView, accountId: bernd.accountId, name: "Bernd" };
  members.loaded = { ok: true, value: { views: [me, annaView, berndView], me } };

  const device = xwingKeyPair();
  const answered: Uint8Array[] = [];
  // The own new device (P-04): who answered with which package, and who confirmed
  const paired: { token: string; pkg: Uint8Array }[] = [];
  const confirmedBy: string[] = [];
  const api = {
    server: "https://kennwort.example",
    keys,
    pairingKey: async () => device.publicKey,
    company: async () => ({
      id: encodeBytes(company.id),
      rootPublicKey: company.rootPublicKey,
      policy,
      recoveryPublicKey: key.publicKey,
    }),
    recoveryGrant: async () => grantRecoveryKey(key.secretKey, ownerCert),
    memberRecovery: async () => ({
      deposit: deposited.deposit,
      keyBlock: anna.upload.keyBlock,
      state: anna.upload.state,
      stateCounter: 0,
    }),
    answerRecovery: async (_token: string, _id: string, pkg: Uint8Array) => {
      answered.push(pkg);
      return true;
    },
    answerPairing: async (token: string, _id: string, pkg: Uint8Array) => {
      paired.push({ token, pkg });
      return true;
    },
    auditAction: async () => true,
    confirmPairing: async (token: string) => {
      confirmedBy.push(token);
      return true;
    },
  } as unknown as AddDeviceDeps;
  return { session, api, answered, paired, confirmedBy, keys: device, anna, bernd, home, owner };
};

const field = (root: ParentNode, label: string) => {
  const found = [...root.querySelectorAll("label")].find((l) => l.textContent === label);
  return found
    ? (root.querySelector(`#${CSS.escape(found.htmlFor)}`) as HTMLInputElement | HTMLSelectElement)
    : null;
};
const set = (
  control: HTMLInputElement | HTMLSelectElement | null,
  value: string,
  event: string,
) => {
  if (!control) throw new Error("no field");
  control.value = value;
  control.dispatchEvent(new Event(event, { bubbles: true }));
  flush();
};
const until = async (settled: () => boolean) => {
  for (let i = 0; i < 200 && !settled(); i++) {
    await new Promise((r) => setTimeout(r, 5));
    flush();
  }
};
const submit = async (root: ParentNode, settled: () => boolean) => {
  root
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await until(settled);
};
const alert = (root: ParentNode) => root.querySelector("[role=alert]")?.textContent;
const code = (root: ParentNode) => root.querySelector("[data-testid=pairing-code]");

const mount = async (made: Awaited<ReturnType<typeof jonasAtMueller>>) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: vi.fn() } as unknown as Navigation;
  dispose = render(
    () => <AddDevicePage nav={nav} session={made.session} api={made.api} derive={derive} />,
    root,
  );
  flush();
  await until(() => !!field(root, "Gerät für"));
  return root;
};
/** What the new device shows: its link, pasted here, and its entry code, typed here */
const enterLink = (root: ParentNode, publicKey: Uint8Array) => {
  const link = {
    id: "p1",
    fingerprint: deviceFingerprint(publicKey),
    secret: randomBytes(32),
    server: "https://kennwort.example",
  };
  set(field(root, "Link vom neuen Gerät"), pairingLink(link), "input");
  return link;
};
const enterCode = (root: ParentNode, publicKey: Uint8Array, secret: Uint8Array) =>
  set(
    field(root, "Gerätecode vom neuen Gerät"),
    deviceEntryCode(publicKey, secret, "https://kennwort.example", "p1"),
    "input",
  );
const clickConfirm = (root: ParentNode) =>
  [...root.querySelectorAll("button")]
    .find((button) => button.textContent?.startsWith("Code stimmt"))
    ?.click();
const stakes = (name: string) =>
  `Das andere Gerät bekommt damit das ganze Konto von ${name} und muss jetzt bei ${name} liegen; hat dir jemand anderes den Link oder den Code geschickt, brich ab.`;

describe("the add-device page with a further company on screen", () => {
  // The sentence is the owner's last check of whose account goes out: it follows the choice
  it("names the member chosen, also after the choice changed", async () => {
    const made = await jonasAtMueller();
    const root = await mount(made);
    const note = () => root.querySelector("[role=note]")?.textContent;
    expect(note()).toContain("dein ganzes Konto");
    set(field(root, "Gerät für"), encodeBytes(made.anna.accountId), "change");
    expect(note()).toBe(stakes("Anna"));
    set(field(root, "Gerät für"), encodeBytes(made.bernd.accountId), "change");
    expect(note()).toBe(stakes("Bernd"));
    set(field(root, "Gerät für"), "", "change");
    expect(note()).toContain("dein ganzes Konto");
  });

  // #190: who gets the account is named as the company signed it; the server's word alone is marked
  it("marks a name only the server gives, in the choice and in the sentence", async () => {
    const made = await jonasAtMueller();
    const loaded = members.loaded as { value: { views: MemberView[] } };
    loaded.value.views = loaded.value.views.map((view) =>
      encodeBytes(view.accountId) === encodeBytes(made.bernd.accountId)
        ? { ...view, name: null, unconfirmedName: "Bernd" }
        : view,
    );
    const root = await mount(made);
    const options = [...root.querySelectorAll("option")].map((o) => o.textContent);
    expect(options).toContain("Bernd (Name unbestätigt) wiederherstellen");
    set(field(root, "Gerät für"), encodeBytes(made.bernd.accountId), "change");
    expect(root.querySelector("[role=note]")?.textContent).toBe(stakes("Bernd (Name unbestätigt)"));
  });

  it("recovers a member with the passphrase of the home account", async () => {
    const made = await jonasAtMueller();
    // What is on screen is the further company's account, not the one Jonas unlocks
    expect(encodeBytes(made.owner.accountId)).not.toBe(encodeBytes(made.home.accountId));
    const root = await mount(made);

    const link = enterLink(root, made.keys.publicKey);
    set(field(root, "Gerät für"), encodeBytes(made.anna.accountId), "change");
    enterCode(root, made.keys.publicKey, link.secret);
    // A passphrase that is not his: nothing is opened, nothing sent
    set(field(root, "Deine Passphrase"), "Falsche Worte hier drin", "input");
    await submit(root, () => !!alert(root));
    expect(alert(root)).toBe("Die Passphrase stimmt nicht. Es wurde nichts gesendet.");
    expect(made.answered).toEqual([]);

    set(field(root, "Deine Passphrase"), PASSPHRASE, "input");
    await submit(root, () => !!code(root));
    expect(alert(root)).toBeUndefined();
    expect(code(root)?.textContent).toMatch(/^\d{3} \d{3}$/);
    expect(made.answered).toHaveLength(1);
    clickConfirm(root);
    await until(() => made.confirmedBy.length > 0);
    expect(made.confirmedBy).toEqual([made.owner.token]);
  });
});

describe("the own new device with a further company on screen", () => {
  // Issue 249: the own new device is answered and confirmed by the home account
  it("adds the own device with the home account while a further company is on screen", async () => {
    const made = await jonasAtMueller();
    const root = await mount(made);
    const link = enterLink(root, made.keys.publicKey);
    enterCode(root, made.keys.publicKey, link.secret);
    set(field(root, "Deine Passphrase"), "Falsche Worte hier drin", "input");
    await submit(root, () => !!alert(root));
    expect(alert(root)).toBe("Die Passphrase stimmt nicht. Es wurde nichts gesendet.");
    expect(made.paired).toEqual([]);

    set(field(root, "Deine Passphrase"), PASSPHRASE, "input");
    await submit(root, () => !!code(root));
    expect(alert(root)).toBeUndefined();
    expect(made.paired).toHaveLength(1);
    const [sent] = made.paired;
    if (!sent) throw new Error("nothing sent");
    expect(sent.token).toBe(made.home.token);
    const { secretKey, publicKey } = made.keys;
    const opened = openDevicePackage(secretKey, publicKey, link.secret, sent.pkg);
    if (!opened.ok) throw new Error("package");
    expect(encodeBytes(opened.value.accountId)).toBe(encodeBytes(made.home.accountId));
    expect(encodeBytes(opened.value.accountKey)).toBe(encodeBytes(made.home.accountKey));

    clickConfirm(root);
    await until(() => made.confirmedBy.length > 0);
    expect(made.confirmedBy).toEqual([made.home.token]);
  });
});
