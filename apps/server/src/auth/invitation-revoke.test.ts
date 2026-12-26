import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { INVITATION_MS } from "../auth/invitations.ts";
import { invitationBody, madeUpEnrolment, signInSetup } from "../testing/sign-in-setup.ts";

type Setup = Awaited<ReturnType<typeof signInSetup>>;
type Invited = { id: string; token: string; expiresAt: number };
type Open = { id: string; label: string; createdAt: number; expiresAt: number };

const invite = async (setup: Setup, token: string, label: string) =>
  (await (
    await setup.request("/api/invitations", { method: "POST", token, body: invitationBody(label) })
  ).json()) as Invited;

let accountsMade = 0;
/** A new device accepts with the link's token, as the invited person's client does */
const accept = (setup: Setup, invitation: { id: string; token: string }) => {
  accountsMade += 1;
  return setup.request(`/auth/invitations/${invitation.id}/accept`, {
    body: {
      token: invitation.token,
      ...madeUpEnrolment(accountsMade),
    },
  });
};
const list = (setup: Setup, token?: string) =>
  setup.request("/api/invitations", token ? { token } : {});
const open = async (setup: Setup, token: string) =>
  ((await (await list(setup, token)).json()) as { invitations: Open[] }).invitations;
const revoke = (setup: Setup, id: string, token?: string) =>
  setup.request(`/api/invitations/${id}`, { method: "DELETE", ...(token ? { token } : {}) });
const accountCount = (setup: Setup) =>
  (setup.db.get(sql`select count(*) as n from accounts`) as { n: number }).n;

describe("open invitations", () => {
  it("lists them to the company's owners and admins, with name, day and expiry and nothing secret", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const sandra = await setup.member("weber", "admin");
    const made = setup.clock.now();
    const max = await invite(setup, jonas.token, "Max");
    setup.clock.advance(60_000);
    const lea = await invite(setup, sandra.token, "Lea");

    // Seven days from the moment each was made
    const week = 7 * 24 * 60 * 60 * 1000;
    const both = [
      { id: max.id, label: "Max", createdAt: made, expiresAt: made + week },
      { id: lea.id, label: "Lea", createdAt: made + 60_000, expiresAt: made + 60_000 + week },
    ];
    expect(await open(setup, jonas.token)).toEqual(both);
    expect(await open(setup, sandra.token)).toEqual(both);
    // Neither the token, its hash nor the sealed secret: the list is for reading and revoking
    const raw = await (await list(setup, jonas.token)).text();
    expect(raw).not.toContain(max.token);
    expect(raw).not.toMatch(/token|secret/i);
  });

  it("shows them to nobody else: not to members, other companies or without a session", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const tim = await setup.member("weber", "member");
    const mueller = await setup.member("mueller", "owner");
    await invite(setup, jonas.token, "Max");
    expect((await list(setup, tim.token)).status).toBe(403);
    expect((await list(setup)).status).toBe(401);
    expect(await open(setup, mueller.token)).toEqual([]);
  });

  it("leaves out what is accepted or expired", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const max = await invite(setup, jonas.token, "Max");
    const lea = await invite(setup, jonas.token, "Lea");
    expect((await accept(setup, max)).status).toBe(201);
    expect((await open(setup, jonas.token)).map((i) => i.id)).toEqual([lea.id]);
    setup.clock.advance(INVITATION_MS);
    expect(await open(setup, jonas.token)).toEqual([]);
  });
});

describe("revoking an invitation", () => {
  it("makes its link worthless: accepting answers 410 and no account is made", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const max = await invite(setup, jonas.token, "Max");
    const before = accountCount(setup);

    expect((await revoke(setup, max.id, jonas.token)).status).toBe(200);
    const refused = await accept(setup, max);
    expect(refused.status).toBe(410);
    expect(await refused.json()).toEqual({ error: "invalid-invitation" });
    expect(accountCount(setup)).toBe(before);
    expect(await open(setup, jonas.token)).toEqual([]);
    // Gone, not just hidden: a second revoke finds nothing
    expect((await revoke(setup, max.id, jonas.token)).status).toBe(404);
    const audit = setup.db.all(
      sql`select actor, action, subject from audit_events where action like 'invitation-%' order by seq`,
    );
    expect(audit).toEqual([
      { actor: jonas.id, action: "invitation-created", subject: max.id },
      { actor: jonas.id, action: "invitation-revoked", subject: max.id },
    ]);
  });

  it("lets an admin take back an owner's invitation", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const sandra = await setup.member("weber", "admin");
    const max = await invite(setup, jonas.token, "Max");
    expect((await revoke(setup, max.id, sandra.token)).status).toBe(200);
    expect((await accept(setup, max)).status).toBe(410);
  });

  it("refuses everyone else, and the link keeps working", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const tim = await setup.member("weber", "member");
    const mueller = await setup.member("mueller", "owner");
    const max = await invite(setup, jonas.token, "Max");
    expect((await revoke(setup, max.id, tim.token)).status).toBe(403);
    // Another company's owner learns nothing: as if there were no such invitation
    expect((await revoke(setup, max.id, mueller.token)).status).toBe(404);
    expect((await revoke(setup, max.id)).status).toBe(401);
    expect((await revoke(setup, "not-an-id", jonas.token)).status).toBe(404);
    expect((await open(setup, jonas.token)).map((i) => i.id)).toEqual([max.id]);
    expect((await accept(setup, max)).status).toBe(201);
  });

  it("does not undo an acceptance: the new member stays, with the name it was invited by", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const max = await invite(setup, jonas.token, "Max");
    const accepted = (await (await accept(setup, max)).json()) as { accountId: string };
    expect((await revoke(setup, max.id, jonas.token)).status).toBe(404);
    const members = (await (
      await setup.request("/api/members", { token: jonas.token })
    ).json()) as {
      members: { id: string; name: string | null }[];
    };
    expect(members.members.find((member) => member.id === accepted.accountId)?.name).toBe("Max");
  });

  it("decides a revoke and an acceptance at the same moment for exactly one of them", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    for (let round = 0; round < 5; round++) {
      const max = await invite(setup, jonas.token, "Max");
      const [revoked, accepted] = await Promise.all([
        revoke(setup, max.id, jonas.token),
        accept(setup, max),
      ]);
      expect([
        [200, 410],
        [404, 201],
      ]).toContainEqual([revoked.status, accepted.status]);
    }
  });
});
