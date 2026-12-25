/** Members and invitations (K-304): the server keeps and hands out, the client checks (members.ts) */
import {
  type Certificate,
  type CertificateWire,
  CompanyWire,
  encodeBytes,
  type InvitationRequest,
  InvitedWire,
  type KeyBlockUpdate,
  MembersWire,
  type NewInvitation,
  OpenInvitationsWire,
  type RoleChange,
  RootGrantWire,
  type RootRotation,
  type RootRotationWire,
  rootRotationToWire,
  StaleWire,
  type StateUpdate,
  toWire,
} from "@kennwort/core";
import type { Call } from "./api.ts";

export type RoleAnswer = "ok" | "stale" | "failed";
export type StateWrite = { ok: true } | { ok: false; stale: boolean };

/** Invitations an owner or admin makes, lists and takes back (P-08) */
const invitationCalls = (call: Call) => ({
  invite: async (token: string, invitation: NewInvitation, label: string) => {
    const body = {
      id: encodeBytes(invitation.id),
      sealedSecret: encodeBytes(invitation.sealedSecret),
      label,
    };
    const answer = await call<typeof InvitationRequest>("POST", "/api/invitations", body, token);
    const parsed = InvitedWire.safeParse(answer.json);
    return answer.status === 201 && parsed.success ? parsed.data : undefined;
  },
  /** The company's open invitations, for owners and admins; undefined when the server refuses */
  openInvitations: async (token: string) => {
    const answer = await call("GET", "/api/invitations", undefined, token);
    const parsed = OpenInvitationsWire.safeParse(answer.json);
    return answer.status === 200 && parsed.success ? parsed.data.invitations : undefined;
  },
  /** Takes an open invitation back: the server deletes it, so its link is worth nothing (P-08) */
  revokeInvitation: async (token: string, id: Uint8Array) =>
    (await call("DELETE", `/api/invitations/${encodeBytes(id)}`, undefined, token)).status === 200,
});

export const memberCalls = (call: Call) => ({
  ...invitationCalls(call),
  company: async (token: string) => {
    const parsed = CompanyWire.safeParse(
      (await call("GET", "/api/company", undefined, token)).json,
    );
    return parsed.success ? parsed.data : undefined;
  },
  members: async (token: string) => {
    const answer = await call("GET", "/api/members", undefined, token);
    const parsed = MembersWire.safeParse(answer.json);
    return answer.status === 200 && parsed.success ? parsed.data.members : undefined;
  },
  certify: async (token: string, certificate: Certificate) =>
    (
      await call<typeof CertificateWire>(
        "PUT",
        `/api/members/${encodeBytes(certificate.accountId)}/certificate`,
        toWire(certificate),
        token,
      )
    ).status === 200,
  /** A member's name signed into its certificate by an owner or admin (#190, F-06 v2) */
  nameMember: async (token: string, certificate: Certificate) =>
    (
      await call<typeof CertificateWire>(
        "PUT",
        `/api/members/${encodeBytes(certificate.accountId)}/name`,
        toWire(certificate),
        token,
      )
    ).status === 200,
  /** The root key wrapped to this account, once an owner made it owner or admin */
  rootGrant: async (token: string) => {
    const answer = await call("GET", "/api/account/root-grant", undefined, token);
    const parsed = RootGrantWire.safeParse(answer.json);
    return answer.status === 200 && parsed.success ? parsed.data.rootGrant : undefined;
  },
  /** "stale": another owner changed the member first, the list this one saw is old (#315) */
  changeRole: async (
    token: string,
    certificate: Certificate,
    rootGrant: Uint8Array | undefined,
    recoveryGrant?: Uint8Array,
  ): Promise<RoleAnswer> => {
    const { status, json } = await call<typeof RoleChange>(
      "PUT",
      `/api/members/${encodeBytes(certificate.accountId)}/role`,
      {
        certificate: toWire(certificate),
        ...(rootGrant ? { rootGrant: encodeBytes(rootGrant) } : {}),
        ...(recoveryGrant ? { recoveryGrant: encodeBytes(recoveryGrant) } : {}),
      },
      token,
    );
    if (status === 200) return "ok";
    const { error } = (json ?? {}) as { error?: unknown };
    return status === 409 && error === "stale" ? "stale" : "failed";
  },
  /**
   * The account leaves the company (K-307, P-11): the server shuts it out at once; its vaults then
   * owe a removal and a key rotation, which a manager's client signs
   */
  leave: async (token: string, accountId: Uint8Array) =>
    (await call("DELETE", `/api/members/${encodeBytes(accountId)}`, undefined, token)).status ===
    200,
  /**
   * A new company root (K-307 part f, P-07): the change, the new certificates, the grants and the
   * policy at once; the server takes it only as the one change from the root it holds
   */
  replaceRoot: async (token: string, rotation: Omit<RootRotation, "rootSecretKey">) =>
    (
      await call<typeof RootRotationWire>(
        "PUT",
        "/api/company/root",
        rootRotationToWire(rotation),
        token,
      )
    ).status === 200,
  /**
   * The key block under AK, written anew once it names a new root (P-07), with the account's own
   * signature over it (key-block-proof.ts)
   */
  writeKeyBlock: async (token: string, sealed: Uint8Array, proof: Uint8Array) =>
    (
      await call<typeof KeyBlockUpdate>(
        "PUT",
        "/api/account/key-block",
        { keyBlock: encodeBytes(sealed), proof: encodeBytes(proof) },
        token,
      )
    ).status === 200,
  /** The sealed account state under the next counter; stale when another device wrote first */
  writeState: async (token: string, sealed: Uint8Array, counter: number): Promise<StateWrite> => {
    const answer = await call<typeof StateUpdate>(
      "PUT",
      "/api/account/state",
      { state: encodeBytes(sealed), stateCounter: counter },
      token,
    );
    if (answer.status === 200) return { ok: true };
    return { ok: false, stale: StaleWire.safeParse(answer.json).success };
  },
});

export type MembersApi = ReturnType<typeof memberCalls>;
