// #247, P-07, P-08: Jonas confirmed Anna's keys and takes her admin role back, which replaces the
// company root. A lying server, together with someone who saw Anna's old invitation link, then lists
// her as not confirmed yet, with other keys under the same invitation. Jonas's account knows Anna's
// keys: he must not certify the other ones under the new root.
import { createAccount, emptyState, encodeBytes, invitationMac } from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { derive } from "../session/session.test-kit.ts";
import type { Opened } from "../session/session.ts";
import { annaRow, jonasCompany, ownerRow, server } from "./members.test-kit.ts";
import { confirm, loadMembers, type MembersDeps, setRole } from "./members.ts";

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
  const load = async () => {
    const opened = jonas.session.opened() as Opened;
    const loaded = await loadMembers(api, opened, jonas.session.updateState);
    if (!loaded.ok) throw new Error(loaded.error);
    const { views, me } = loaded.value;
    const anna = views.find((v) => encodeBytes(v.accountId) === encodeBytes(row.id));
    if (!anna) throw new Error("Anna is not listed");
    return { views, me, anna };
  };
  const confirmAnna = async () => {
    const { anna, me, views } = await load();
    return confirm(api, jonas.session, anna, me, views);
  };

  expect(await confirmAnna()).toEqual({ ok: true });
  expect(await setRole(api, jonas.session, (await load()).anna, "admin")).toBe(true);
  expect(await setRole(api, jonas.session, (await load()).anna, "member")).toBe(true);
  expect(s.calls).toContain("root");
  expect((await load()).anna.status).toBe("certified");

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
