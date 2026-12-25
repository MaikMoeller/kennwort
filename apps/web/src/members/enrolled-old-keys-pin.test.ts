// #247, P-07, P-12, P-25: Max came through the identity provider, and Jonas confirmed his keys after
// comparing the code. Max's recovery kit got into Sandra's hands, so he renewed his keys and Jonas
// certified the new ones. Then Sandra left with a copy of the root, and Petra replaced it. While the
// server still hides that from Jonas, it lists Max with a certificate Sandra dates later, for the OLD
// keys. Once Jonas has confirmed the new root, the server lists Max as just enrolled, with the old
// keys: his app knows that they were replaced and must refuse them, as it does for an invitation.
import { confirmRootChange } from "@kennwort/client/root/root-change.ts";
import { certify, createAccount, emptyState, encodeBytes, rotateRoot } from "@kennwort/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { confirmRenewed } from "../account/renew.ts";
import { derive } from "../session/session.test-kit.ts";
import type { Opened } from "../session/session.ts";
import { confirmEnrolled } from "./enrolled.ts";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { adoptRoot, loadMembers, type MembersDeps } from "./members.ts";

const START = Date.UTC(2026, 11, 25, 9);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: START }));
afterEach(() => void vi.useRealTimers());

const at = (minutes: number) => {
  const ms = START + minutes * 60_000;
  vi.setSystemTime(ms);
  return ms / 1000;
};

it("certifies no replaced keys of an enrolled account the replaced root signed once more", async () => {
  const jonas = await jonasCompany();
  const oldRoot = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const row: Row = { ...annaRow(jonas).row, name: "Max", invitation: null, oidc: true };
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const grants = new Map<string, Uint8Array>();
  const api: MembersDeps = {
    ...s.api,
    rootGrant: async () => grants.get(encodeBytes(jonas.opened.accountId)),
  };
  const members = () => loadListed(api, jonas, row);

  // Jonas compares Max's code, confirms him and sees his certificate
  const first = await members();
  expect(first.listed.status).toBe("enrolled");
  expect(await confirmEnrolled(api, jonas.session, first.listed, companyId, "Max Weber")).toBe(
    true,
  );
  const firstCertificate = s.certified[0];
  if (!firstCertificate) throw new Error("no certificate");
  rows[1] = { ...row, certificate: firstCertificate };
  expect((await members()).listed.status).toBe("certified");

  // Max renews his keys; Jonas compares the code and certifies the new ones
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

  // Sandra signs Max's old keys once more, later than every certificate Jonas has seen
  const { signature: _, ...unsigned } = firstCertificate;
  rows[1] = { ...row, certificate: certify(oldRoot, { ...unsigned, issuedAt: at(70) }) };
  await members();

  // Now the server shows the change; Jonas compares the root's code with Petra and takes it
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
  expect(last.listed.status).toBe("enrolled");
  expect(await confirmEnrolled(api, jonas.session, last.listed, companyId, "Max Weber")).toBe(
    false,
  );
  expect(s.certified).toHaveLength(before);
});
