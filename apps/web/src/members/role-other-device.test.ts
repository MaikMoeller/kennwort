import { checkPolicy, isCertified } from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { laptopReplacesRoot } from "./laptop.test-kit.ts";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { confirm, type MembersDeps, setRole } from "./members.ts";

// Review of #315: Jonas's laptop replaced the company root, his phone still shows the list from before
const START = Date.UTC(2026, 11, 24, 9);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: START }));
afterEach(() => void vi.useRealTimers());
const at = (m: number) => {
  vi.setSystemTime(START + m * 60_000);
  return (START + m * 60_000) / 1000;
};

const standard = (jonas: Awaited<ReturnType<typeof jonasCompany>>) => {
  const policy = checkPolicy(jonas.rootPublicKey, jonas.certificate.companyId, 0, null);
  if (!policy.ok) throw new Error(policy.error);
  return policy.value;
};

it.each([
  ["without an attempt", false],
  ["after a refused role change", true],
])("Anna stays trusted after Jonas's laptop replaced the root, phone %s", async (_n, tries) => {
  const jonas = await jonasCompany(); // the phone
  const { row } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const api: MembersDeps = {
    ...s.api,
    changeRole: async (t, c, g, r) =>
      isCertified(s.company.rootPublicKey, c) ? s.api.changeRole(t, c, g, r) : "stale",
  };
  const first = await loadListed(api, jonas, row);
  expect(await confirm(api, jonas.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });
  rows[1] = { ...row, certificate: s.certified[0] as never, invitation: null };
  const { listed } = await loadListed(api, jonas, row);
  await laptopReplacesRoot(jonas, s, rows, at(10), standard(jonas));
  at(20);
  if (tries) expect(await setRole(api, jonas.session, listed, "admin")).toBe("stale");
  else await jonas.session.updateState(api, (state) => state);
  expect((await loadListed(api, jonas, row)).listed.status).toBe("certified");
});

// A server that claims to have taken what no honest one takes: Anna would get her role back with
// the next root, and Jonas would be told that it is gone (P-07, #247)
it("does not count a demotion under the replaced root, whatever the server claims", async () => {
  const jonas = await jonasCompany();
  const { row } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const first = await loadListed(s.api, jonas, row);
  expect(await confirm(s.api, jonas.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });
  rows[1] = { ...row, certificate: s.certified[0] as never, invitation: null };
  at(5);
  const member = await loadListed(s.api, jonas, row);
  expect(await setRole(s.api, jonas.session, member.listed, "admin")).toBe("ok");
  const { listed } = await loadListed(s.api, jonas, row);
  expect(listed.role).toBe("admin");
  await laptopReplacesRoot(jonas, s, rows, at(10), standard(jonas));
  const roots = s.calls.filter((call) => call === "root").length;
  at(20);
  const lying: MembersDeps = { ...s.api, changeRole: async () => "ok" };
  expect(await setRole(lying, jonas.session, listed, "member")).toBe("stale");
  expect(s.calls.filter((call) => call === "root")).toHaveLength(roots);
});
