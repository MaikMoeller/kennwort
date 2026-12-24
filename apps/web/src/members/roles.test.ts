import {
  type Certificate,
  certify,
  encodeBytes,
  grantRoot,
  isCertified,
  type MemberView,
  openRootGrant,
} from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { stateServer } from "../session/state-server.test-kit.ts";
import { invitedDevice, jonasCompany, server } from "./members.test-kit.ts";
import {
  adoptRoot,
  mayChangeRoles,
  mayConfirm,
  needsRoot,
  rememberCertificates,
  setRole,
} from "./members.ts";

// K-304 part 3: Jonas makes Anna an admin; Anna's client takes the root key
const company = new Uint8Array(16).fill(0xc0);

/** Anna on the device she accepted Jonas's invitation on, with her certificate */
const annaDevice = async (
  jonas: Awaited<ReturnType<typeof jonasCompany>>,
  role: Certificate["role"],
) => {
  const { session, opened, upload, bundle } = await invitedDevice(jonas);
  const root = jonas.opened.state.rootSecretKey;
  if (!root) throw new Error("root");
  const certificate = certify(root, { ...bundle, companyId: company, role, issuedAt: 1 });
  const me: MemberView = {
    accountId: opened.accountId,
    name: "Anna",
    role,
    status: "certified",
    certificate,
  };
  return { session, opened, upload, certificate, me, root };
};

describe("who may change roles and needs the root key", () => {
  it("lets certified owners with the root key change roles; admins without it need it", async () => {
    const jonas = await jonasCompany();
    const view = { accountId: jonas.opened.accountId, name: null, status: "certified" as const };
    expect(mayChangeRoles(jonas.opened, { ...view, role: "owner" })).toBe(true);
    expect(mayChangeRoles(jonas.opened, { ...view, role: "admin" })).toBe(false);
    expect(mayChangeRoles(jonas.opened, { ...view, role: "owner", status: "waiting" })).toBe(false);
    expect(mayConfirm(jonas.opened, { ...view, role: "member" })).toBe(false);
    const anna = await annaDevice(jonas, "admin");
    expect(needsRoot(anna.opened, anna.me)).toBe(true);
    expect(needsRoot(anna.opened, { ...anna.me, role: "member" })).toBe(false);
    expect(needsRoot(jonas.opened, { ...view, role: "owner" })).toBe(false);
    expect(mayChangeRoles(anna.opened, { ...anna.me, role: "owner" })).toBe(false);
  });
});

describe("setRole", () => {
  it("sends a new certificate by the root, with the root key for an admin and without for a member", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "member");
    const s = server(jonas, []);
    const view = { ...anna.me };
    expect(await setRole(s.api, jonas.session, view, "admin")).toBe(true);
    expect(await setRole(s.api, jonas.session, view, "member")).toBe(true);
    const [admin, member] = s.roles;
    expect(admin?.certificate.role).toBe("admin");
    expect(isCertified(jonas.rootPublicKey, admin?.certificate as Certificate)).toBe(true);
    expect(
      openRootGrant(
        anna.opened.keyBlock,
        anna.opened.accountId,
        company,
        admin?.rootGrant ?? new Uint8Array(),
      ),
    ).toEqual({
      ok: true,
      value: anna.root,
    });
    expect(member?.certificate.role).toBe("member");
    expect(member?.rootGrant).toBeUndefined();
  });

  it("remembers the new certificate before the upload, and uploads nothing if that fails", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "member");
    const s = server(jonas, []);
    expect(await setRole(s.api, jonas.session, anna.me, "admin")).toBe(true);
    const id = encodeBytes(anna.opened.accountId);
    expect(jonas.session.opened()?.state.certificates[id]).toBe(s.roles[0]?.certificate.issuedAt);
    expect(s.calls).toEqual(["state", "role"]);
    const broken = { ...s.api, writeState: async () => ({ ok: false as const, stale: false }) };
    expect(await setRole(broken, jonas.session, anna.me, "member")).toBe(false);
    expect(s.roles).toHaveLength(1);
  });

  it("does nothing without the root key or a certificate", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "member");
    const s = server(jonas, []);
    const { certificate: _, ...uncertified } = anna.me;
    expect(await setRole(s.api, jonas.session, uncertified, "admin")).toBe(false);
    expect(await setRole(s.api, anna.session, anna.me, "admin")).toBe(false);
    expect(s.roles).toEqual([]);
  });
});

describe("adoptRoot", () => {
  it("keeps the root key an owner wrapped to Anna in her account state", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "admin");
    const state = stateServer(anna.upload);
    const grant = grantRoot(anna.root, anna.certificate);
    const api = { ...server(jonas, []).api, ...state.deps, rootGrant: async () => grant };
    expect(await adoptRoot(api, anna.session, anna.me)).toEqual({ ok: true });
    expect(anna.session.opened()?.state.rootSecretKey).toEqual(anna.root);
    expect(state.current().stateCounter).toBe(1);
  });

  it("refuses a root key that is not the pinned one, and says when there is none", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "admin");
    const state = stateServer(anna.upload);
    const base = { ...server(jonas, []).api, ...state.deps };
    const forged = grantRoot(ed25519KeyPair().secretKey, anna.certificate);
    expect(
      await adoptRoot({ ...base, rootGrant: async () => forged }, anna.session, anna.me),
    ).toEqual({
      ok: false,
      error: "other-root",
    });
    expect(await adoptRoot(base, anna.session, anna.me)).toEqual({ ok: false, error: "none" });
    const { certificate: _, ...uncertified } = anna.me;
    expect(await adoptRoot(base, anna.session, uncertified)).toEqual({
      ok: false,
      error: "failed",
    });
    const noState = {
      ...base,
      rootGrant: async () => grantRoot(anna.root, anna.certificate),
      keys: async () => undefined,
    };
    expect(await adoptRoot(noState, anna.session, anna.me)).toEqual({ ok: false, error: "failed" });
    expect(state.current().stateCounter).toBe(0);
    expect(encodeBytes(anna.opened.accountId)).toHaveLength(22);
  });
});

describe("rememberCertificates", () => {
  it("keeps the newest certificate per account and writes nothing when none is newer", async () => {
    const jonas = await jonasCompany();
    const anna = await annaDevice(jonas, "member");
    const s = server(jonas, []);
    const id = encodeBytes(anna.opened.accountId);
    expect((await rememberCertificates(s.api, jonas.session, [anna.me])).ok).toBe(true);
    expect(jonas.session.opened()?.state.certificates[id]).toBe(1);
    expect(await rememberCertificates(s.api, jonas.session, [anna.me])).toEqual({
      ok: false,
      error: "refused",
    });
    expect(s.calls).toEqual(["state"]);
  });
});
