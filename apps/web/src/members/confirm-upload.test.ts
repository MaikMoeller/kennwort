import { type Certificate, certify, encodeBytes } from "@kennwort/core";
import { expect, it } from "vitest";
import { confirmRenewed } from "../account/renew.ts";
import { confirmEnrolled } from "./enrolled.ts";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import type { MembersDeps } from "./members.ts";

// #353: what Jonas's device remembers when the upload of a confirmation goes wrong
const waitingAnna = async (kind: "renewed" | "enrolled") => {
  const jonas = await jonasCompany();
  const root = jonas.opened.state.rootSecretKey;
  if (!root) throw new Error("root");
  const { row } = annaRow(jonas);
  const old = annaRow(jonas).account.upload;
  const sign = (keys: Pick<Row, "xwingPublicKey" | "edPublicKey">, issuedAt: number) =>
    certify(root, {
      accountId: row.id,
      xwingPublicKey: keys.xwingPublicKey as Uint8Array,
      edPublicKey: keys.edPublicKey as Uint8Array,
      companyId: jonas.certificate.companyId,
      role: "member",
      issuedAt,
    });
  const origin = kind === "renewed" ? { previous: [sign(old, 5)] } : { oidc: true };
  const waiting: Row = { ...row, invitation: null, ...origin };
  const rows: Row[] = [ownerRow(jonas), waiting];
  const s = server(jonas, rows);
  // As the real server: the certificate is listed from now on
  const serve = (certificate: Certificate) => {
    rows[1] = { ...waiting, certificate };
  };
  const api: MembersDeps = {
    ...s.api,
    certify: async (token, certificate) => {
      serve(certificate);
      return s.api.certify(token, certificate);
    },
  };
  const load = async () => (await loadListed(api, jonas, row)).listed;
  const confirmWith = async (deps: MembersDeps) => {
    const act = kind === "renewed" ? confirmRenewed : confirmEnrolled;
    return act(deps, jonas.session, await load(), jonas.certificate.companyId);
  };
  const seen = () => jonas.session.opened()?.state.certificates[encodeBytes(row.id)];
  return { api, s, rows, waiting, row, sign, serve, load, confirmWith, seen };
};

it.each(["renewed", "enrolled"] as const)(
  "%s: a failed upload changes nothing, and the second attempt confirms Anna",
  async (kind) => {
    const { api, load, confirmWith } = await waitingAnna(kind);
    expect(await confirmWith({ ...api, certify: async () => false })).toBe(false);
    expect((await load()).status).toBe(kind);
    expect(await confirmWith(api)).toBe(true);
    expect((await load()).status).toBe("certified");
  },
);

it.each(["renewed", "enrolled"] as const)(
  "%s: Anna stays trusted when another owner, whose clock is behind, confirmed her first",
  async (kind) => {
    const { api, row, sign, serve, load, confirmWith } = await waitingAnna(kind);
    const first: MembersDeps = {
      ...api,
      certify: async () => {
        serve(sign(row, Math.floor(Date.now() / 1000) - 60));
        return false;
      },
    };
    expect(await confirmWith(first)).toBe(false);
    expect((await load()).status).toBe("certified");
  },
);

it("ATTACK: a server that took the certificate and still serves the earlier ones is found out", async () => {
  const { api, rows, waiting, load, confirmWith } = await waitingAnna("renewed");
  expect(await confirmWith(api)).toBe(true);
  rows[1] = waiting;
  expect((await load()).status).toBe("invalid");
});

it.each(["renewed", "enrolled"] as const)(
  "ATTACK: %s: it also refuses the account state; this device knows the certificate, Jonas is told",
  async (kind) => {
    const { api, s, sign, serve, row, load, confirmWith, seen } = await waitingAnna(kind);
    let taken = false;
    const refusing: MembersDeps = {
      ...api,
      certify: async (...args) => {
        taken = await api.certify(...args);
        return taken;
      },
      writeState: async (...args) =>
        taken ? { ok: false as const, stale: false } : api.writeState(...args),
    };
    expect(await confirmWith(refusing)).toBe(false);
    expect(seen()).toBe(s.certified[0]?.issuedAt);
    serve(sign(row, 6));
    expect((await load()).status).toBe("invalid");
  },
);
