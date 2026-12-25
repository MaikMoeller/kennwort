// #247, P-08, P-12: Jonas certified the keys Anna renewed after comparing the code with her. From then
// on no invitation confirms anything for her account, whoever has seen the link: with the link's
// secret anyone can make its MAC, also over the keys she has now
import { type Certificate, encodeBytes, invitationMac } from "@kennwort/core";
import { expect, it } from "vitest";
import { annaRow, loadListed, ownerRow, type Row, server } from "../members/members.test-kit.ts";
import { confirm } from "../members/members.ts";
import { renewalServer } from "./renew.test-kit.ts";
import { confirmRenewed } from "./renew.ts";

it("confirms no invitation for an account whose renewed keys it certified", async () => {
  const { c } = await renewalServer();
  const { row, invitation } = annaRow(c);
  const rows: Row[] = [ownerRow(c), row];
  const s = server(c, rows);
  const first = await loadListed(s.api, c, row);
  expect(await confirm(s.api, c.session, first.listed, first.me, first.views)).toEqual({
    ok: true,
  });

  const renewed = annaRow(c).account.upload;
  const keys = { xwingPublicKey: renewed.xwingPublicKey, edPublicKey: renewed.edPublicKey };
  rows[1] = { ...row, ...keys, invitation: null, previous: [s.certified[0] as Certificate] };
  const waiting = await loadListed(s.api, c, row);
  expect(await confirmRenewed(s.api, c.session, waiting.listed, c.certificate.companyId)).toBe(
    true,
  );
  expect(c.session.opened()?.state.rekeyed).toEqual([encodeBytes(row.id)]);

  const { id, sealedSecret, secret } = invitation;
  const mac = invitationMac(secret, id, { accountId: row.id, ...keys });
  rows[1] = { ...row, ...keys, invitation: { id, sealedSecret, mac } };
  const again = await loadListed(s.api, c, row);
  expect(await confirm(s.api, c.session, again.listed, again.me, again.views)).toEqual({
    ok: false,
    error: "other-keys",
  });
  expect(s.certified).toHaveLength(2);
});
