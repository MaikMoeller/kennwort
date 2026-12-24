/**
 * Deleting the account and downloading what the server keeps about it (K-607, P-28): what a
 * deletion would do, the challenge the sign-in key answers, the deletion itself and the export.
 */
import {
  type ChallengeAnswer,
  ChallengeWire,
  DeletionPlanWire,
  encodeBytes,
  type WireInput,
} from "@kennwort/core";
import type { Call } from "./api.ts";

/** What the app reads of the plan; it finds out about the company from the answer to the deletion */
const PlanRead = DeletionPlanWire.pick({ vaults: true, refused: true });
export type ServerDeletionPlan = WireInput<typeof PlanRead>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const REFUSALS = ["last-owner", "sole-manager"] as const;
const refusalIn = (value: unknown) => REFUSALS.find((r) => r === value);

export type DeletionChallenge = {
  challengeId: string;
  challenge: Uint8Array;
  accountSalt: Uint8Array;
};

const challengeOf = (json: unknown): DeletionChallenge | undefined => {
  const { data } = ChallengeWire.safeParse(json);
  return data?.challengeId ? data : undefined;
};

/** Why the server did not delete: as the server says it, or that it did not answer */
export type DeletionRefusal =
  | "denied"
  | "locked"
  | "last-owner"
  | "sole-manager"
  | "unreachable"
  | "unexpected";

const refusalOf = (status: number, json: unknown): DeletionRefusal => {
  if (status === 0) return "unreachable";
  if (status === 401) return "denied";
  if (status === 423) return "locked";
  const refused = status === 409 && isRecord(json) ? refusalIn(json.error) : undefined;
  return refused ?? "unexpected";
};

export const privacyCalls = (call: Call) => ({
  /** What deleting the account would do now, by the server's view of the logs */
  deletionPlan: async (token: string) => {
    const answer = await call("GET", "/api/account/deletion", undefined, token);
    return answer.status === 200 ? PlanRead.safeParse(answer.json).data : undefined;
  },
  deletionChallenge: async (token: string) => {
    const answer = await call("POST", "/api/account/deletion/challenge", undefined, token);
    return answer.status === 200 ? challengeOf(answer.json) : undefined;
  },
  deleteAccount: async (
    token: string,
    challengeId: string,
    signature: Uint8Array,
  ): Promise<{ ok: true; company: boolean } | { ok: false; error: DeletionRefusal }> => {
    const body = { challengeId, signature: encodeBytes(signature) };
    const answer = await call<typeof ChallengeAnswer>("DELETE", "/api/account", body, token);
    const json = answer.json;
    return answer.status === 200 && isRecord(json) && json.deleted === true
      ? { ok: true, company: json.company === true }
      : { ok: false, error: refusalOf(answer.status, json) };
  },
  /** The server's data about the account as JSON, for a download; undefined when it gave none */
  privacyExport: async (token: string) => {
    const answer = await call("GET", "/api/account/export", undefined, token);
    return answer.status === 200 && isRecord(answer.json) ? answer.json : undefined;
  },
});

export type PrivacyApi = ReturnType<typeof privacyCalls>;
