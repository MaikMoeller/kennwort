// #247, P-07, P-08, P-12: Anna's recovery kit got into Sandra's hands, so Anna
// renewed her keys and Jonas certified the new ones after comparing the code. Then Sandra left with a
// copy of the root, and Petra replaced it. While the server still hides that from Jonas, it lists
// Anna with a certificate Sandra dates later, for Anna's OLD keys, which Sandra holds. They are the
// ones Jonas once confirmed for the invitation, so his client takes them for the known ones again.
// Once he has confirmed the new root, he must not certify the replaced keys again.
import { confirmRootChange } from "@kennwort/client/root/root-change.ts";
import { certify, createAccount, emptyState, encodeBytes, rotateRoot } from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { confirmRenewed } from "../account/renew.ts";
import { derive } from "../session/session.test-kit.ts";
import type { Opened } from "../session/session.ts";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { adoptRoot, confirm, loadMembers, type MembersDeps } from "./members.ts";

const START = Date.UTC(2026, 11, 25, 9);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: START }));
afterEach(() => void vi.useRealTimers());

const at = (minutes: number) => {
  const ms = START + minutes * 60_000;
  vi.setSystemTime(ms);
  return ms / 1000;
};

it("certifies no replaced keys the replaced root signed once more", async () => {
  const jonas = await jonasCompany();
  const oldRoot = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const { row } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const grants = new Map<string, Uint8Array>();
  const api: MembersDeps = {
    ...s.api,
    rootGrant: async () => grants.get(encodeBytes(jonas.opened.accountId)),
  };
  const members = () => loadListed(api, jonas, row);

  // Jonas confirms Anna by her invitation and sees her certificate
  const first = await members();
  expect(await confirm(api, jonas.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });
  const firstCertificate = s.certified[0];
  if (!firstCertificate) throw new Error("no certificate");
  rows[1] = { ...row, certificate: firstCertificate, invitation: null };
  expect((await members()).listed.status).toBe("certified");

  // Anna renews her keys; Jonas compares the code and certifies the new ones
  at(30);
  const { upload } = createAccount(
    "Neue Schlüssel Nach Verlust",
    emptyState(jonas.opened.state.rootFingerprint),
    { derive },
  );
  const renewed: Row = {
    ...row,
    xwingPublicKey: upload.xwingPublicKey,
    edPublicKey: upload.edPublicKey,
    certificate: null,
    invitation: null,
    previous: [firstCertificate],
  };
  rows[1] = renewed;
  expect(await confirmRenewed(api, jonas.session, (await members()).listed, companyId)).toBe(true);
  rows[1] = { ...renewed, certificate: s.certified[1] ?? null };
  const now = await members();
  expect(now.listed.status).toBe("certified");

  // Petra replaces the root after Sandra left; the server does not show it to Jonas yet
  const rotation = rotateRoot({
    rootSecretKey: oldRoot,
    companyId,
    views: now.views,
    policy: { companyId, version: 0, lockAfterMinutes: 10, companyRecovery: { enabled: false } },
    now: at(60),
    seen: {},
  });
  for (const { accountId, grant } of rotation.grants) grants.set(encodeBytes(accountId), grant);

  // Sandra signs Anna's old keys once more, later than every certificate Jonas has seen
  const { signature: _, ...unsigned } = firstCertificate;
  rows[1] = {
    ...row,
    invitation: null,
    certificate: certify(oldRoot, { ...unsigned, issuedAt: at(70) }),
  };
  await members();

  // Now the server shows the change; Jonas compares the code with Petra and takes the new root
  at(80);
  await s.api.replaceRoot("t", rotation);
  rows[1] = row;
  const opened = jonas.session.opened() as Opened;
  const changed = await loadMembers(api, opened, jonas.session.updateState);
  if (changed.ok || changed.error !== "root-change") throw new Error("no change to confirm");
  expect(await confirmRootChange(api, jonas.session, changed.pending.changes)).toBe(true);
  expect(await adoptRoot(api, jonas.session, (await members()).me)).toEqual({ ok: true });

  const before = s.certified.length;
  const last = await members();
  expect(await confirm(api, jonas.session, last.listed, last.me, last.views)).toEqual({
    ok: false,
    error: "other-keys",
  });
  expect(s.certified).toHaveLength(before);
});
