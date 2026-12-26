import { describe, expect, it } from "vitest";
import { invitationBody, madeUpEnrolment, signInSetup } from "../testing/sign-in-setup.ts";

describe("invitation race", () => {
  it("a lost race on the account ID leaves the second invitation usable", async () => {
    const setup = await signInSetup();
    const jonas = await setup.member("weber", "owner");
    const mk = async () =>
      (await (
        await setup.request("/api/invitations", {
          method: "POST",
          token: jonas.token,
          body: invitationBody("Anna"),
        })
      ).json()) as { id: string; token: string };
    const a = await mk();
    const b = await mk();
    const base = madeUpEnrolment(1);
    const [ra, rb] = await Promise.all([
      setup.request(`/auth/invitations/${a.id}/accept`, { body: { ...base, token: a.token } }),
      setup.request(`/auth/invitations/${b.id}/accept`, { body: { ...base, token: b.token } }),
    ]);
    expect([ra.status, rb.status].sort()).toEqual([201, 409]);
    const again = await setup.request(
      `/auth/invitations/${(ra.status === 201 ? b : a).id}/accept`,
      {
        body: {
          ...madeUpEnrolment(5),
          token: (ra.status === 201 ? b : a).token,
        },
      },
    );
    expect(again.status).toBe(201);
  });
});
