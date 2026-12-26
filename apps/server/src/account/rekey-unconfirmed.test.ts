// P-12, P-08: an invited person whose keys nobody confirmed yet cannot renew them: the invitation's
// MAC names the first keys, and without it nobody could confirm the account any more
import { describe, expect, it } from "bun:test";
import {
  certifyInvited,
  checkMembers,
  createAccount,
  emptyState,
  encodeBytes,
  invitationMac,
  keysProof,
  MembersWire,
  newInvitation,
  rekeyAccount,
  rekeyToWire,
} from "@kennwort/core";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { enrolmentBody, SERVER_ORIGIN } from "../testing/sign-in-setup.ts";

const setup = async () => {
  const o = await ownerWithKeys("setup-code-of-weber-haustechnik", "Heizung-Wasser-Licht-Kupfer");
  const invitation = newInvitation(o.owner.accountKey, o.owner.accountId);
  const made = await o.setup.request("/api/invitations", {
    token: o.token,
    body: {
      id: encodeBytes(invitation.id),
      sealedSecret: encodeBytes(invitation.sealedSecret),
      label: "Anna",
    },
  });
  const { token } = (await made.json()) as { token: string };
  const pass = "Anna Heizung Bad Fliese";
  const anna = createAccount(pass, emptyState(new Uint8Array(32)), { derive: quick });
  const u = anna.upload;
  const accepted = await o.setup.request(`/auth/invitations/${encodeBytes(invitation.id)}/accept`, {
    body: {
      token,
      ...enrolmentBody(u),
    },
  });
  const session = (await accepted.json()) as { token: string };
  const bundle = {
    accountId: anna.accountId,
    xwingPublicKey: u.xwingPublicKey,
    edPublicKey: u.edPublicKey,
  };
  const uploaded = await o.setup.request("/api/account/keys", {
    method: "PUT",
    token: session.token,
    body: {
      xwingPublicKey: encodeBytes(u.xwingPublicKey),
      edPublicKey: encodeBytes(u.edPublicKey),
      keyBlock: encodeBytes(u.keyBlock),
      unlock: {
        passphrase: encodeBytes(u.unlock.passphrase),
        recovery: encodeBytes(u.unlock.recovery),
      },
      recoveryLoginPublicKey: encodeBytes(u.recoveryLoginPublicKey),
      ...keysProof(u, SERVER_ORIGIN),
      state: encodeBytes(u.state),
      stateCounter: 0,
      inviteMac: encodeBytes(invitationMac(invitation.secret, invitation.id, bundle)),
    },
  });
  expect(uploaded.status).toBe(201);
  const seenByOwner = async () => {
    const wire = MembersWire.parse(
      await (await o.setup.request("/api/members", { token: o.token })).json(),
    );
    const views = checkMembers(o.company.rootPublicKey, wire.members);
    return views.find((v) => encodeBytes(v.accountId) === encodeBytes(anna.accountId));
  };
  const renew = () => {
    const next = rekeyAccount({ ...anna, stateCounter: 0 }, pass, [], { derive: quick });
    return o.setup.request("/api/account/rekey", {
      method: "PUT",
      token: session.token,
      body: rekeyToWire(next.upload, SERVER_ORIGIN),
    });
  };
  return { o, seenByOwner, renew };
};

describe("PUT /api/account/rekey before anyone confirmed the account", () => {
  it("replaces nothing, and the owner can still confirm the person", async () => {
    const s = await setup();
    const refused = await s.renew();
    expect([refused.status, await refused.json()]).toEqual([403, { error: "not-confirmed" }]);
    const view = await s.seenByOwner();
    expect(view?.status).toBe("pending");
    const { owner, company } = s.o;
    const done = certifyInvited(
      {
        accountKey: owner.accountKey,
        accountId: owner.accountId,
        companyId: company.companyId,
        rootSecretKey: company.owner.state.rootSecretKey,
        certified: {},
      },
      view?.pending as never,
    );
    expect(done.ok).toBe(true);
  });
});
