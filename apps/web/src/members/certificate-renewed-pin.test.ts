// #247, P-07, P-08, P-12: Anna's recovery kit got into the wrong hands, so
// she renewed her keys, and Jonas compared the new code with her and certified them. Petra had
// replaced the company root shortly before; his app learned of it only afterwards. Once he confirms
// the new root, his account must still know that Anna's old keys are replaced: a server that plays
// back his own earlier account state and lists Anna as not confirmed yet, with her old keys and her
// old invitation, must not get the old keys certified under the new root.
import { confirmRootChange } from "@kennwort/client/root/root-change.ts";
import { createAccount, emptyState, rotateRoot, type Stored } from "@kennwort/core";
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

const at = (hour: number, minute: number) => Date.UTC(2026, 11, 25, hour, minute);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: at(9, 0) }));
afterEach(() => void vi.useRealTimers());

const seconds = () => Math.floor(Date.now() / 1000);

/** Weber Haustechnik up to the moment Jonas's app has taken the new root */
const afterNewRoot = async () => {
  const jonas = await jonasCompany();
  const oldRoot = jonas.opened.state.rootSecretKey as Uint8Array;
  const { companyId } = jonas.certificate;
  const { row } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  let playedBack: Stored | undefined;
  let grant: Uint8Array | undefined;
  const api: MembersDeps = {
    ...s.api,
    keys: async (token) => playedBack ?? s.api.keys(token),
    writeState: async (...args) => (playedBack ? { ok: true } : s.api.writeState(...args)),
    rootGrant: async () => grant,
  };
  const load = () => loadListed(api, jonas, row);

  // 09:00 Jonas confirms Anna by her invitation, and his account remembers her certificate
  const first = await load();
  expect(await confirm(api, jonas.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });
  const firstCertificate = s.certified[0] ?? null;
  rows[1] = { ...row, certificate: firstCertificate, invitation: null };
  expect((await load()).listed.status).toBe("certified");
  const earlierState = s.state.current();

  // 09:30 Anna renews her keys (P-12)
  vi.setSystemTime(at(9, 30));
  const { upload } = createAccount(
    "Neue Schlüssel Nach Verlust",
    emptyState(jonas.opened.state.rootFingerprint),
    { derive },
  );
  rows[1] = {
    ...row,
    xwingPublicKey: upload.xwingPublicKey,
    edPublicKey: upload.edPublicKey,
    certificate: null,
    invitation: null,
    previous: firstCertificate ? [firstCertificate] : [],
  };
  const waiting = await load();
  expect(waiting.listed.status).toBe("renewed");

  // 10:00 Petra, the other owner, replaces the root
  vi.setSystemTime(at(10, 0));
  const rotation = rotateRoot({
    rootSecretKey: oldRoot,
    companyId,
    views: waiting.views,
    policy: { companyId, version: 0, lockAfterMinutes: 10, companyRecovery: { enabled: false } },
    now: seconds(),
    seen: {},
  });

  // 10:05 Jonas's page is still the one from before: he compares Anna's code and certifies
  vi.setSystemTime(at(10, 5));
  expect(await confirmRenewed(api, jonas.session, waiting.listed, companyId)).toBe(true);

  // 10:10 His app sees the new root, he compares its code with Petra and takes it
  vi.setSystemTime(at(10, 10));
  await s.api.replaceRoot("t", rotation);
  grant = rotation.grants[0]?.grant;
  const opened = jonas.session.opened() as Opened;
  const change = await loadMembers(api, opened, jonas.session.updateState);
  if (change.ok || change.error !== "root-change") throw new Error("no change");
  expect(await confirmRootChange(api, jonas.session, change.pending.changes)).toBe(true);
  return {
    jonas,
    api,
    rows,
    row,
    load,
    certified: s.certified,
    firstCertificate,
    playBack: () => {
      playedBack = earlierState;
    },
  };
};

it("certifies no replaced keys again once the new root is confirmed", async () => {
  const w = await afterNewRoot();
  // The attack: the server alone, for whoever has Anna's old recovery kit
  w.playBack();
  w.rows[1] = w.row;
  const { listed, me, views } = await w.load();
  expect(await adoptRoot(w.api, w.jonas.session, me)).toEqual({ ok: true });
  const before = w.certified.length;
  expect(await confirm(w.api, w.jonas.session, listed, me, views)).toEqual({
    ok: false,
    error: "other-keys",
  });
  expect(w.certified).toHaveLength(before);
});

it("does not take the certificate of replaced keys for one that still counted at the change", async () => {
  const w = await afterNewRoot();
  // The server hides that the keys were renewed: it lists the certificate from before
  w.rows[1] = { ...w.row, invitation: null, certificate: w.firstCertificate };
  expect((await w.load()).listed.status).toBe("invalid");
});
