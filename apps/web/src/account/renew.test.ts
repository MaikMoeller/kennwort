import { type Certificate, encodeBytes, isCertified } from "@kennwort/core";
import {
  bundleFingerprint,
  comparisonCode,
  keyBlockFingerprint,
  overwritten,
} from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { annaRow, type Row } from "../members/members.test-kit.ts";
import { derive, PASSPHRASE } from "../session/session.test-kit.ts";
import { renewalServer } from "./renew.test-kit.ts";
import { confirmRenewed, renewAccount, renewedCode } from "./renew.ts";

// K-307 part e (P-12): renewing the account's keys in the web app, against a server in memory
describe("renewAccount", () => {
  it("renews every key, opens the account under them and, holding the root key, certifies them", async () => {
    const { c, s, api, uploads } = await renewalServer();
    const before = c.session.device()?.secretKey;
    const renewed = await renewAccount(api, c.session, undefined, PASSPHRASE, derive);
    if (!renewed.ok) throw new Error(renewed.error);
    const opened = c.session.opened();
    expect(uploads).toHaveLength(1);
    expect(opened?.accountKey).not.toEqual(c.upload.keyBlock);
    expect(opened?.keyBlock.ed.publicKey).toEqual(uploads[0]?.edPublicKey);
    expect(c.session.device()?.secretKey).toEqual(renewed.value.keys.secretKey);
    expect(renewed.value.keys.secretKey).not.toEqual(before);
    expect(renewed.value.code).toBe(comparisonCode(keyBlockFingerprint(opened?.keyBlock as never)));
    // Jonas owns the company and holds the root key: he confirms his new bundle himself
    expect(renewed.value.certified).toBe(true);
    const [certificate] = s.certified;
    expect(certificate && isCertified(c.rootPublicKey, certificate)).toBe(true);
    expect(certificate?.edPublicKey).toEqual(uploads[0]?.edPublicKey);
    expect(certificate?.issuedAt).toBeGreaterThan(c.certificate.issuedAt);
    expect(c.session.opened()?.state.certificates[encodeBytes(c.opened.accountId)]).toBe(
      certificate?.issuedAt,
    );
  });

  it("sends nothing for a passphrase that does not open the account", async () => {
    const { c, api, uploads } = await renewalServer();
    expect(await renewAccount(api, c.session, undefined, "Vertippt", derive)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(uploads).toEqual([]);
  });

  it("sends nothing when the device cannot keep the new Secret Key", async () => {
    const { c, api, uploads } = await renewalServer();
    const before = c.session.opened()?.accountKey;
    const renewal: typeof c.session.renewal = (...a) => ({
      ...c.session.renewal(...a),
      keep: () => false,
    });
    const full = { ...c.session, renewal };
    expect(await renewAccount(api, full, undefined, PASSPHRASE, derive)).toEqual({
      ok: false,
      error: "not-kept",
    });
    expect(uploads).toEqual([]);
    expect(before).toBeDefined();
    expect(c.session.opened()?.accountKey).toBe(before);
  });

  it("shows the new kit when only the answer was lost and the server says what it holds", async () => {
    const { c, api } = await renewalServer();
    const rekey: typeof api.rekey = async (token, upload) => {
      await api.rekey(token, upload);
      return "unreachable" as never;
    };
    const renewed = await renewAccount({ ...api, rekey }, c.session, undefined, PASSPHRASE, derive);
    expect(renewed.ok && renewed.value.keys.secretKey).toEqual(c.session.device()?.secretKey);
  });

  it("does nothing while the account is locked", async () => {
    const { c, api } = await renewalServer();
    c.session.lock();
    flush();
    expect(await renewAccount(api, c.session, undefined, PASSPHRASE, derive)).toEqual({
      ok: false,
      error: "locked",
    });
  });
});

describe("renewAccount and the lock (P-03)", () => {
  it("opens and certifies nothing when locked before the server's answer", async () => {
    const { c, s, api } = await renewalServer();
    const rekey: typeof api.rekey = async (token, upload) => {
      const answer = await api.rekey(token, upload);
      c.session.lock();
      flush();
      return answer;
    };
    const locked = { ok: false, error: "locked" };
    expect(await renewAccount({ ...api, rekey }, c.session, undefined, PASSPHRASE, derive)).toEqual(
      locked,
    );
    flush();
    expect(c.session.opened()).toBeUndefined();
    expect(s.certified).toEqual([]);
  });

  it("gives no kit out when locked while the new keys are certified", async () => {
    const { c, api } = await renewalServer();
    const held: Uint8Array[] = [];
    const certify: typeof api.certify = async (token, certificate) => {
      const done = await api.certify(token, certificate);
      held.push(c.session.opened()?.accountKey as Uint8Array);
      c.session.lock();
      flush();
      return done;
    };
    expect(
      await renewAccount({ ...api, certify }, c.session, undefined, PASSPHRASE, derive),
    ).toEqual({ ok: false, error: "locked" });
    expect(held.map(overwritten)).toEqual([true]);
  });
});

describe("confirming a member's renewed keys", () => {
  const renewedAnna = async () => {
    const r = await renewalServer();
    const { row, account } = annaRow(r.c);
    const old = { ...row, invitation: null, certificate: null };
    const anna = annaRow(r.c).account;
    const renewedRow: Row = {
      ...old,
      xwingPublicKey: anna.upload.xwingPublicKey,
      edPublicKey: anna.upload.edPublicKey,
      previous: [
        { ...r.c.certificate, accountId: account.accountId, role: "member" } as Certificate,
      ],
    };
    return { ...r, renewedRow, anna };
  };

  it("shows the code of the renewed bundle, none for a member who did not renew", async () => {
    const { renewedRow, anna } = await renewedAnna();
    const renewed = {
      accountId: renewedRow.id,
      xwingPublicKey: anna.upload.xwingPublicKey,
      edPublicKey: anna.upload.edPublicKey,
    };
    const view = { accountId: renewedRow.id, name: "Anna", role: "member" as const, previous: [] };
    expect(renewedCode({ ...view, status: "renewed", renewed })).toBe(
      comparisonCode(bundleFingerprint(renewed.xwingPublicKey, renewed.edPublicKey)),
    );
    expect(renewedCode({ ...view, status: "waiting" })).toBeUndefined();
  });

  it("remembers the new certificate and bundle once the server took the certificate", async () => {
    const { c, s, api, renewedRow, anna } = await renewedAnna();
    const view = {
      accountId: renewedRow.id,
      name: "Anna",
      role: "member" as const,
      status: "renewed" as const,
      renewed: {
        accountId: renewedRow.id,
        xwingPublicKey: anna.upload.xwingPublicKey,
        edPublicKey: anna.upload.edPublicKey,
      },
      previous: [],
    };
    expect(await confirmRenewed(api, c.session, view, c.certificate.companyId)).toBe(true);
    const [certificate] = s.certified;
    expect(certificate && isCertified(c.rootPublicKey, certificate)).toBe(true);
    const id = encodeBytes(renewedRow.id);
    const state = c.session.opened()?.state;
    expect(state?.certificates[id]).toBe(certificate?.issuedAt);
    expect(state?.bundles[id]).toEqual(
      bundleFingerprint(anna.upload.xwingPublicKey, anna.upload.edPublicKey),
    );
    expect(s.calls).toEqual(["certify", "state"]);
  });

  it("certifies nothing without the company, the root key or a renewed bundle", async () => {
    const { c, api, renewedRow, s } = await renewedAnna();
    const view = {
      accountId: renewedRow.id,
      name: "Anna",
      role: "member" as const,
      status: "waiting" as const,
      previous: [],
    };
    expect(await confirmRenewed(api, c.session, view, c.certificate.companyId)).toBe(false);
    expect(await confirmRenewed(api, c.session, { ...view, status: "renewed" }, undefined)).toBe(
      false,
    );
    expect(s.certified).toEqual([]);
  });
});
