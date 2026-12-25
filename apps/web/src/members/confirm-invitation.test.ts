// #247, P-08: what an account remembers of an invitation it confirmed and of the certificates it saw
// must neither give a wrong reason nor keep an invited person out
import { certify, createAccount, emptyState, invitationMac } from "@kennwort/core";
import { expect, it } from "vitest";
import { derive } from "../session/session.test-kit.ts";
import {
  annaRow,
  jonasCompany,
  loadListed,
  ownerRow,
  type Row,
  server,
} from "./members.test-kit.ts";
import { confirm } from "./members.ts";

it("says that the invitation was confirmed for another account, not that this one has other keys", async () => {
  // Anna accepts once more after the server was restored from a backup made before she did: the
  // account is new to Jonas's device, so the reason must be the invitation
  const jonas = await jonasCompany();
  const { row, invitation } = annaRow(jonas);
  const rows: Row[] = [ownerRow(jonas), row];
  const s = server(jonas, rows);
  const first = await loadListed(s.api, jonas, row);
  expect(await confirm(s.api, jonas.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });

  const { accountId, upload } = createAccount(
    "Anna Zweiter Anlauf Bad",
    emptyState(jonas.opened.state.rootFingerprint),
    { derive },
  );
  const bundle = {
    accountId,
    xwingPublicKey: upload.xwingPublicKey,
    edPublicKey: upload.edPublicKey,
  };
  const { id, sealedSecret, secret } = invitation;
  const again: Row = {
    ...row,
    ...bundle,
    id: accountId,
    invitation: { id, sealedSecret, mac: invitationMac(secret, id, bundle) },
  };
  rows[1] = again;
  const second = await loadListed(s.api, jonas, again);
  expect(await confirm(s.api, jonas.session, second.listed, second.me, second.views)).toEqual({
    ok: false,
    error: "used",
  });
});

it("still confirms an invited person after a colleague took the invitation's ID for an account", async () => {
  // The device picks its account ID. Eve has seen Anna's link, which names the invitation, and took
  // that ID for her own account; Petra confirmed Eve, and Jonas's app remembers her certificate
  const jonas = await jonasCompany();
  const { row, invitation } = annaRow(jonas);
  const eve = createAccount(
    "Eves Eigene Passphrase",
    emptyState(jonas.opened.state.rootFingerprint),
    {
      derive,
    },
  );
  const keys = { xwingPublicKey: eve.upload.xwingPublicKey, edPublicKey: eve.upload.edPublicKey };
  const certificate = certify(jonas.opened.state.rootSecretKey as Uint8Array, {
    ...keys,
    accountId: invitation.id,
    companyId: jonas.certificate.companyId,
    role: "member",
    issuedAt: 1_700_000_000,
  });
  const eveRow: Row = {
    ...row,
    ...keys,
    id: invitation.id,
    name: "Eve",
    invitation: null,
    certificate,
  };
  const s = server(jonas, [ownerRow(jonas), row, eveRow]);
  await loadListed(s.api, jonas, row);

  const { listed, me, views } = await loadListed(s.api, jonas, row);
  expect(await confirm(s.api, jonas.session, listed, me, views)).toEqual({ ok: true });
});
