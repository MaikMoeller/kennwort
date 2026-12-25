import { type Certificate, emptyState, encodeBytes, isCertified, openState } from "@kennwort/core";
import { ed25519KeyPair, rootFingerprint } from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { readInvitation } from "../account/invite-page.tsx";
import { annaRow, jonasCompany, ownerRow, server } from "./members.test-kit.ts";
import {
  confirm,
  invitationLink,
  invite,
  loadMembers,
  mayConfirm,
  mayInvite,
  mayRemove,
} from "./members.ts";

// K-304 part 2: Jonas sets up Weber Haustechnik, invites Anna and confirms her
describe("loadMembers", () => {
  it("checks the list under the pinned root and finds this account in it", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const loaded = await loadMembers(
      server(c, [ownerRow(c), row]).api,
      c.opened,
      c.session.updateState,
    );
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.views.map((v) => v.status)).toEqual(["certified", "pending"]);
    expect(loaded.value.me?.role).toBe("owner");
    expect(mayInvite(loaded.value.me)).toBe(true);
    expect(mayConfirm(c.opened, loaded.value.me)).toBe(true);
  });

  it("shows nothing under a root key that is not the pinned one", async () => {
    const c = await jonasCompany();
    const { api } = server(c, [ownerRow(c)]);
    const lying = {
      ...api,
      company: async () => ({
        id: encodeBytes(c.certificate.companyId),
        rootPublicKey: ed25519KeyPair().publicKey,
        policy: null,
        recoveryPublicKey: null,
      }),
    };
    expect(await loadMembers(lying, c.opened, c.session.updateState)).toEqual({
      ok: false,
      error: "root-mismatch",
    });
  });

  it("says when the server does not answer", async () => {
    const c = await jonasCompany();
    const { api } = server(c, []);
    expect(
      await loadMembers(
        { ...api, members: async () => undefined },
        c.opened,
        c.session.updateState,
      ),
    ).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(
      await loadMembers(
        { ...api, company: async () => undefined },
        c.opened,
        c.session.updateState,
      ),
    ).toEqual({
      ok: false,
      error: "unreachable",
    });
  });
});

describe("who may invite and confirm", () => {
  it("lets certified owners and admins invite, and holders of the root key confirm", async () => {
    const c = await jonasCompany();
    const view = { accountId: c.opened.accountId, name: null, status: "certified" as const };
    expect(mayInvite({ ...view, role: "owner" })).toBe(true);
    expect(mayInvite({ ...view, role: "admin" })).toBe(true);
    expect(mayInvite({ ...view, role: "member" })).toBe(false);
    expect(mayInvite({ ...view, role: "owner", status: "waiting" })).toBe(false);
    expect(mayInvite(undefined)).toBe(false);
    expect(mayConfirm(c.opened, { ...view, role: "owner" })).toBe(true);
    expect(mayConfirm(c.opened, { ...view, role: "owner", status: "invalid" })).toBe(false);
    expect(mayConfirm(c.opened, undefined)).toBe(false);
    const noRoot = { ...c.opened, state: emptyState(c.opened.state.rootFingerprint) };
    expect(mayConfirm(noRoot, { ...view, role: "admin" })).toBe(false);
  });
});

describe("who may remove whom from the company (K-307)", () => {
  it("lets owners remove anyone else, admins only members, nobody themselves or twice", () => {
    const id = (byte: number) => new Uint8Array(16).fill(byte);
    const view = (
      byte: number,
      role: "owner" | "admin" | "member",
      leftAt: number | null = null,
    ) => ({ accountId: id(byte), name: null, status: "certified" as const, role, leftAt });
    const owner = view(1, "owner");
    const admin = view(2, "admin");
    expect(mayRemove(owner, view(3, "owner"))).toBe(true);
    expect(mayRemove(owner, admin)).toBe(true);
    expect(mayRemove(owner, view(3, "member"))).toBe(true);
    expect(mayRemove(owner, owner)).toBe(false);
    expect(mayRemove(owner, view(3, "member", 1))).toBe(false);
    expect(mayRemove(admin, view(3, "member"))).toBe(true);
    expect(mayRemove(admin, view(3, "admin"))).toBe(false);
    expect(mayRemove(admin, owner)).toBe(false);
    expect(mayRemove(view(4, "member"), view(3, "member"))).toBe(false);
    expect(mayRemove({ ...owner, status: "waiting" }, view(3, "member"))).toBe(false);
    expect(mayRemove(undefined, view(3, "member"))).toBe(false);
  });
});

describe("invite", () => {
  it("makes a link whose fragment carries token, secret and the pinned root", async () => {
    const c = await jonasCompany();
    const sent: { label: string; id: Uint8Array }[] = [];
    const { api } = server(c, []);
    const invited = await invite(
      {
        ...api,
        invite: async (_t, invitation, label) => {
          sent.push({ label, id: invitation.id });
          return { token: "ein mal", expiresAt: 1 };
        },
      },
      c.session,
      "Anna",
      "https://kennwort.weber-haustechnik.test",
    );
    expect(sent.map((s) => s.label)).toEqual(["Anna"]);
    // The ID comes with the link, for the open invitation it belongs to
    expect(invited?.id).toEqual(sent[0]?.id);
    const url = new URL(invited?.link ?? "");
    expect(url.origin).toBe("https://kennwort.weber-haustechnik.test");
    expect(url.pathname).toBe(`/invite/${encodeBytes(sent[0]?.id ?? new Uint8Array())}`);
    const read = readInvitation(url.hash);
    expect(read?.token).toBe("ein mal");
    expect(read?.secret).toHaveLength(32);
    expect(read?.rootFingerprint).toEqual(rootFingerprint(c.rootPublicKey));
    expect(
      await invite({ ...api, invite: async () => undefined }, c.session, "Anna", "x"),
    ).toBeUndefined();
  });

  // #326: the names stand behind the # only; the server gets what it got before
  it("names who invites and the company in the link's fragment, never to the server", async () => {
    const c = await jonasCompany();
    const named = await c.session.updateState(server(c, []).api, (state) => ({
      ...state,
      companyName: "Weber & Söhne",
    }));
    expect(named.ok).toBe(true);
    const told: unknown[] = [];
    const api = {
      ...server(c, [ownerRow(c)]).api,
      invite: async (...args: unknown[]) => {
        told.push(args);
        return { token: "einmal", expiresAt: 1 };
      },
    };
    const invited = await invite(api, c.session, "Anna", "https://k.test", "Jonas Weber");
    const url = new URL(invited?.link ?? "");
    expect(readInvitation(url.hash)).toMatchObject({ by: "Jonas Weber", company: "Weber & Söhne" });
    expect(decodeURIComponent(url.pathname + url.search)).not.toMatch(/Jonas|Weber/);
    expect(told).toHaveLength(1);
    expect(JSON.stringify(told)).not.toMatch(/Jonas|Weber/);
  });

  it("writes the link in the documented form", () => {
    expect(
      invitationLink(
        "https://k.test",
        new Uint8Array(16).fill(1),
        "t&k",
        new Uint8Array(32).fill(2),
        new Uint8Array(32).fill(3),
      ),
    ).toBe(
      "https://k.test/invite/AQEBAQEBAQEBAQEBAQEBAQ#token=t%26k&s=AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI&root=AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM",
    );
    expect(
      invitationLink(
        "https://k.test",
        new Uint8Array(16).fill(1),
        "t",
        new Uint8Array(32).fill(2),
        new Uint8Array(32).fill(3),
        { by: "Jonas Weber", company: "Weber & Söhne" },
      ),
    ).toMatch(
      /#token=t&by=Jonas%20Weber&company=Weber%20%26%20S%C3%B6hne&s=[\w-]{43}&root=[\w-]{43}$/,
    );
  });

  // Mail and chat programs leave punctuation at the end out of a link: it belongs to the sentence
  it("ends with letters and digits, also for a company with a dot at the end", () => {
    const fingerprint = new Uint8Array(32).fill(255);
    const company = "Sanitär Weber e. K.";
    const id = new Uint8Array(16);
    const secret = new Uint8Array(32);
    expect(invitationLink("https://k.test", id, "t", secret, fingerprint, { company })).toMatch(
      /[A-Za-z0-9]$/,
    );
  });
});

describe("confirm", () => {
  it("remembers the invitation in the account state first, then uploads the certificate", async () => {
    const c = await jonasCompany();
    const { row, invitation } = annaRow(c);
    const s = server(c, [ownerRow(c), row]);
    const loaded = await loadMembers(s.api, c.opened, c.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const anna = loaded.value.views[1];
    if (!anna) throw new Error("no anna");
    s.calls.length = 0; // the load before remembered the certificates (#247)
    expect(await confirm(s.api, c.session, anna, loaded.value.me)).toEqual({ ok: true });
    expect(s.calls).toEqual(["state", "certify"]);
    expect(isCertified(c.rootPublicKey, s.certified[0] as Certificate)).toBe(true);
    expect(s.certified[0]?.role).toBe("member");
    const stored = s.state.current();
    const state = openState(
      c.opened.accountKey,
      c.opened.accountId,
      stored.stateCounter,
      stored.state,
    );
    expect(state.ok && state.value.invitations).toEqual({
      [encodeBytes(invitation.id)]: encodeBytes(row.id),
    });
    // Jonas's own came with the load before (#247)
    expect(state.ok && Object.keys(state.value.bundles).sort()).toEqual(
      [encodeBytes(row.id), encodeBytes(c.opened.accountId)].sort(),
    );
    expect(c.session.opened()?.state.invitations).toEqual({
      [encodeBytes(invitation.id)]: encodeBytes(row.id),
    });
  });

  it("confirms nothing for an account whose keys the merged state knows otherwise", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const s = server(c, [ownerRow(c), row]);
    s.state.otherDeviceWrites(c.opened.accountKey, {
      ...c.opened.state,
      bundles: { [encodeBytes(row.id)]: new Uint8Array(32).fill(9) },
    });
    const loaded = await loadMembers(s.api, c.opened, c.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const anna = loaded.value.views[1];
    if (!anna) throw new Error("no anna");
    s.calls.length = 0; // the load before remembered the certificates (#247)
    expect(await confirm(s.api, c.session, anna, loaded.value.me)).toEqual({
      ok: false,
      error: "other-keys",
    });
    expect(s.calls).toEqual([]);
  });

  it("confirms nothing for keys without the right MAC, and writes nothing", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c, new Uint8Array(32));
    const s = server(c, [ownerRow(c), row]);
    const loaded = await loadMembers(s.api, c.opened, c.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const anna = loaded.value.views[1];
    if (!anna) throw new Error("no anna");
    s.calls.length = 0; // the load before remembered the certificates (#247)
    expect(await confirm(s.api, c.session, anna, loaded.value.me)).toEqual({
      ok: false,
      error: "mac-mismatch",
    });
    expect(s.calls).toEqual([]);
  });

  it("does not upload when the state could not be written, and says when the upload fails", async () => {
    const c = await jonasCompany();
    const { row } = annaRow(c);
    const s = server(c, [ownerRow(c), row]);
    const loaded = await loadMembers(s.api, c.opened, c.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const anna = loaded.value.views[1];
    if (!anna) throw new Error("no anna");
    const noState = { ...s.api, writeState: async () => ({ ok: false as const, stale: false }) };
    expect(await confirm(noState, c.session, anna, loaded.value.me)).toEqual({
      ok: false,
      error: "failed",
    });
    expect(s.certified).toEqual([]);
    const noUpload = { ...s.api, certify: async () => false };
    expect(await confirm(noUpload, c.session, anna, loaded.value.me)).toEqual({
      ok: false,
      error: "failed",
    });
  });

  it("needs a pending member and a certificate of one's own", async () => {
    const c = await jonasCompany();
    const s = server(c, [ownerRow(c)]);
    const loaded = await loadMembers(s.api, c.opened, c.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const me = loaded.value.me;
    if (!me) throw new Error("no me");
    expect(await confirm(s.api, c.session, me, me)).toEqual({ ok: false, error: "failed" });
    const other = await loadMembers(
      server(c, [ownerRow(c), annaRow(c).row]).api,
      c.opened,
      c.session.updateState,
    );
    const pending = other.ok ? other.value.views[1] : undefined;
    if (!pending) throw new Error("no pending member");
    expect(await confirm(s.api, c.session, pending, undefined)).toEqual({
      ok: false,
      error: "failed",
    });
    c.session.lock();
    flush();
    expect(await confirm(s.api, c.session, pending, me)).toEqual({ ok: false, error: "failed" });
  });
});
