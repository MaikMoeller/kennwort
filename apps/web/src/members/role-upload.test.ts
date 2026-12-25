import { encodeBytes } from "@kennwort/core";
import { expect, it } from "vitest";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { confirm, type MembersDeps, setRole } from "./members.ts";

// #352: what Jonas's device remembers when the upload of a new role goes wrong
const confirmedAnna = async () => {
  const jonas = await jonasCompany();
  const { row } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const first = await loadListed(s.api, jonas, row);
  await confirm(s.api, jonas.session, first.listed, first.me, first.views);
  const asMember: Row = { ...row, certificate: s.certified[0] ?? null, invitation: null };
  rows[1] = asMember;
  const load = async () => (await loadListed(s.api, jonas, row)).listed;
  const change = async (api: MembersDeps) => setRole(api, jonas.session, await load(), "admin");
  const seen = () => jonas.session.opened()?.state.certificates[encodeBytes(row.id)];
  return { s, rows, asMember, load, change, seen };
};

it("keeps Anna trusted when the upload fails, and the second attempt gives her the role", async () => {
  const { s, load, change } = await confirmedAnna();
  expect(await change({ ...s.api, changeRole: async () => "failed" })).toBe("failed");
  expect(await load()).toMatchObject({ status: "certified", role: "member" });
  expect(await change(s.api)).toBe("ok");
  expect(await load()).toMatchObject({ status: "certified", role: "admin" });
});

it("learns the role from the next load when only the answer was lost", async () => {
  const { s, rows, asMember, load, change } = await confirmedAnna();
  const lost: MembersDeps = {
    ...s.api,
    changeRole: async (...args) => {
      await s.api.changeRole(...args);
      return "failed";
    },
  };
  expect(await change(lost)).toBe("failed");
  expect(await load()).toMatchObject({ status: "certified", role: "admin" });
  rows[1] = asMember;
  expect((await load()).status).toBe("invalid");
});

it("ATTACK: a server that took the role and still serves the certificate before is found out", async () => {
  const { s, rows, asMember, load, change } = await confirmedAnna();
  expect(await change(s.api)).toBe("ok");
  rows[1] = asMember;
  expect((await load()).status).toBe("invalid");
});

it("ATTACK: the same, also when it refuses the account state; Jonas is told", async () => {
  const { s, rows, asMember, load, change, seen } = await confirmedAnna();
  const refusing = { ...s.api, writeState: async () => ({ ok: false as const, stale: false }) };
  expect(await change(refusing)).toBe("failed");
  expect(seen()).toBe(s.roles[0]?.certificate.issuedAt);
  rows[1] = asMember;
  expect((await load()).status).toBe("invalid");
});
