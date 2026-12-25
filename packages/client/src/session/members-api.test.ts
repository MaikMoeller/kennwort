import { encodeBytes, newInvitation } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import type { Call } from "./api.ts";
import { memberCalls } from "./members-api.ts";

// #186 (P-08): what the invitation calls put on the wire, and what they read back
const recording = (answer: { status: number; json: unknown }) => {
  const sent: { method: string; path: string; body: unknown; token: string | undefined }[] = [];
  const call: Call = async (method, path, body, token) => {
    sent.push({ method, path, body, token });
    return answer;
  };
  return { sent, api: memberCalls(call) };
};

describe("invitation calls", () => {
  it("send the invitation's ID, the sealed secret and the label, never the secret itself", async () => {
    const invitation = newInvitation(new Uint8Array(32).fill(1), new Uint8Array(16).fill(2));
    const { sent, api } = recording({ status: 201, json: { token: "einmal", expiresAt: 5 } });
    expect(await api.invite("t", invitation, "Max")).toEqual({ token: "einmal", expiresAt: 5 });
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/api/invitations",
        body: {
          id: encodeBytes(invitation.id),
          sealedSecret: encodeBytes(invitation.sealedSecret),
          label: "Max",
        },
        token: "t",
      },
    ]);
    expect(JSON.stringify(sent)).not.toContain(encodeBytes(invitation.secret));
  });

  it("read the open invitations as the server lists them, and nothing it does not answer with 200", async () => {
    const id = new Uint8Array(16).fill(7);
    const listed = { id: encodeBytes(id), label: "Max", createdAt: 10, expiresAt: 20 };
    const { sent, api } = recording({ status: 200, json: { invitations: [listed] } });
    expect(await api.openInvitations("t")).toEqual([{ ...listed, id }]);
    expect(sent).toEqual([
      { method: "GET", path: "/api/invitations", body: undefined, token: "t" },
    ]);
    expect(
      await recording({ status: 403, json: { error: "forbidden" } }).api.openInvitations("t"),
    ).toBeUndefined();
    // An ID that is no invitation ID is refused whole, not passed on into an address
    expect(
      await recording({
        status: 200,
        json: { invitations: [{ ...listed, id: "../members" }] },
      }).api.openInvitations("t"),
    ).toBeUndefined();
  });

  it("revoke by the invitation's ID, with nothing else, and say whether the server took it back", async () => {
    const id = new Uint8Array(16).fill(7);
    const { sent, api } = recording({ status: 200, json: { ok: true } });
    expect(await api.revokeInvitation("t", id)).toBe(true);
    expect(sent).toEqual([
      {
        method: "DELETE",
        path: `/api/invitations/${encodeBytes(id)}`,
        body: undefined,
        token: "t",
      },
    ]);
    expect(await recording({ status: 404, json: {} }).api.revokeInvitation("t", id)).toBe(false);
  });
});

describe("changeRole", () => {
  const certificate = {
    accountId: new Uint8Array(16).fill(3),
    companyId: new Uint8Array(16).fill(4),
    xwingPublicKey: new Uint8Array(1216),
    edPublicKey: new Uint8Array(32),
    role: "member" as const,
    issuedAt: 7,
    signature: new Uint8Array(65),
  };

  it.each([
    [200, { role: "member" }, "ok"],
    [409, { error: "stale" }, "stale"],
    [409, { error: "left" }, "failed"],
    [400, { error: "stale" }, "failed"],
    [0, undefined, "failed"],
  ])("reads %i %o as %s", async (status, json, answer) => {
    const { api } = recording({ status, json });
    expect(await api.changeRole("t", certificate, undefined)).toBe(answer);
  });
});
