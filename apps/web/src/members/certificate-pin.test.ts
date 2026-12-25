// #247, P-07, P-08: Jonas confirmed Anna's keys and takes her admin role back, which replaces the
// company root. A lying server, together with someone who saw Anna's old invitation link, then lists
// her as not confirmed yet, with other keys under the same invitation. Jonas's account knows Anna's
// keys: he must not certify the other ones under the new root.
import { createAccount, emptyState, invitationMac } from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { derive } from "../session/session.test-kit.ts";
import { annaRow, jonasCompany, loadListed, ownerRow, server } from "./members.test-kit.ts";
import { confirm, type MembersDeps, setRole } from "./members.ts";

// The role and the new root go out one right after the other, within the same second
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 24, 9) }));
afterEach(() => void vi.useRealTimers());

it("certifies no other keys for a member it confirmed, after her role and the root changed", async () => {
  const jonas = await jonasCompany();
  const { row, invitation } = annaRow(jonas);
  const rows = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  // As the real server: it lists the certificate it was given last
  const list = (certificate: NonNullable<typeof row.certificate>) => {
    rows[1] = { ...row, role: certificate.role, certificate, invitation: null };
  };
  const api: MembersDeps = {
    ...s.api,
    certify: async (token, certificate) => {
      list(certificate);
      return s.api.certify(token, certificate);
    },
    changeRole: async (token, certificate, grant, recovery) => {
      list(certificate);
      return s.api.changeRole(token, certificate, grant, recovery);
    },
  };
  const load = () => loadListed(api, jonas, row);
  const confirmAnna = async () => {
    const { listed, me, views } = await load();
    return confirm(api, jonas.session, listed, me, views);
  };

  expect(await confirmAnna()).toEqual({ ok: true });
  expect(await setRole(api, jonas.session, (await load()).listed, "admin")).toBe(true);
  expect(await setRole(api, jonas.session, (await load()).listed, "member")).toBe(true);
  expect(s.calls).toContain("root");
  expect((await load()).listed.status).toBe("certified");

  // The attack: Anna's account with the attacker's keys, bound to the secret of her old link
  const { upload } = createAccount(
    "Fremde Schlüssel Im Büro",
    emptyState(jonas.opened.state.rootFingerprint),
    { derive },
  );
  const bundle = {
    accountId: row.id,
    xwingPublicKey: upload.xwingPublicKey,
    edPublicKey: upload.edPublicKey,
  };
  const { id, sealedSecret, secret } = invitation;
  const mac = invitationMac(secret, id, bundle);
  rows[1] = { ...row, ...bundle, invitation: { id, sealedSecret, mac } };
  const before = s.certified.length;
  expect(await confirmAnna()).toEqual({ ok: false, error: "other-keys" });
  expect(s.certified).toHaveLength(before);
});
