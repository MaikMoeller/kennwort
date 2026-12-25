// #247, P-07, P-08: Sandra left as an owner and kept a copy of the company root, so Petra replaced
// it. While the server, in league with Sandra, still hides the change from Jonas, it lists Anna with
// a later certificate Sandra made with that old root for keys of her own. Once Jonas has confirmed
// the new root, nothing Sandra signed may count: with Anna's old invitation link and the same keys
// the server must not get a certificate from him under the new root. He confirmed Anna's own keys.
import { confirmRootChange } from "@kennwort/client/root/root-change.ts";
import {
  certify,
  checkMembers,
  checkPolicy,
  createAccount,
  emptyState,
  encodeBytes,
  invitationMac,
  rotateRoot,
} from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { derive } from "../session/session.test-kit.ts";
import type { Opened } from "../session/session.ts";
import { annaRow, jonasCompany, loadListed, ownerRow, server } from "./members.test-kit.ts";
import { adoptRoot, confirm, loadMembers, type MembersDeps } from "./members.ts";

const START = Date.UTC(2026, 11, 24, 9);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: START }));
afterEach(() => void vi.useRealTimers());

/** Minutes since the start, as the clock and as Unix seconds */
const at = (minutes: number) => {
  const ms = START + minutes * 60_000;
  vi.setSystemTime(ms);
  return ms / 1000;
};

it("certifies no keys the replaced root signed for a member whose own keys it confirmed", async () => {
  const jonas = await jonasCompany();
  const oldRoot = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const { row, invitation } = annaRow(jonas);
  const rows = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const grants = new Map<string, Uint8Array>();
  const api: MembersDeps = {
    ...s.api,
    rootGrant: async () => grants.get(encodeBytes(jonas.opened.accountId)),
  };
  const members = () => loadListed(api, jonas, row);
  const confirmAnna = async () => {
    const { listed, me, views } = await members();
    return confirm(api, jonas.session, listed, me, views);
  };

  // Jonas confirms Anna's own keys and sees her certificate
  expect(await confirmAnna()).toEqual({ ok: true });
  const certificate = s.certified[0];
  if (!certificate) throw new Error("no certificate");
  rows[1] = { ...row, certificate, invitation: null };
  expect((await members()).listed.status).toBe("certified");

  // Petra, the other owner, replaces the root after Sandra left; the server does not show it yet
  const now = at(10);
  const policy = checkPolicy(jonas.rootPublicKey, companyId, 0, null);
  if (!policy.ok) throw new Error(policy.error);
  const rotation = rotateRoot({
    rootSecretKey: oldRoot,
    companyId,
    views: checkMembers(jonas.rootPublicKey, rows),
    policy: policy.value,
    now,
    seen: {},
  });
  for (const { accountId, grant } of rotation.grants) grants.set(encodeBytes(accountId), grant);

  // Sandra signs keys of her own for Anna with the root she kept, and the server lists them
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
  const forged = certify(oldRoot, { ...bundle, companyId, role: "member", issuedAt: at(20) });
  rows[1] = { ...row, ...bundle, certificate: forged, invitation: null };
  await members();

  // Now it shows the change; Jonas compares the code with Petra, confirms and takes the new root
  at(30);
  await s.api.replaceRoot("t", rotation);
  const mac = invitationMac(invitation.secret, invitation.id, bundle);
  const { id, sealedSecret } = invitation;
  rows[1] = { ...row, ...bundle, invitation: { id, sealedSecret, mac } };
  const opened = jonas.session.opened() as Opened;
  const changed = await loadMembers(api, opened, jonas.session.updateState);
  if (changed.ok || changed.error !== "root-change") throw new Error("no change to confirm");
  expect(await confirmRootChange(api, jonas.session, changed.pending.changes)).toBe(true);
  expect(await adoptRoot(api, jonas.session, (await members()).me)).toEqual({ ok: true });

  const before = s.certified.length;
  expect(await confirmAnna()).toEqual({ ok: false, error: "other-keys" });
  expect(s.certified).toHaveLength(before);
});
