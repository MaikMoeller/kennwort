/**
 * The company policy (K-304, P-07, F-07): what the company decides for all its members, signed by
 * the root key so the server cannot change it. Every client checks the signature under the pinned
 * root and takes no policy older than the newest it has seen (the version is in the account state).
 *
 *   policy       = companyId, version, lockAfterMinutes, recovery (0 or 1), recovery fingerprint or empty
 *   signature v1 = F-03(root, "policy", enc("kennwort/policy/v1", policy…))
 *   signature v2 = F-03(root, "policy", enc("kennwort/policy/v2", policy…, name))
 *
 * v2 (#178) signs the company's name, in the same clean form as a member's (member-name.ts). A
 * policy with a name is v2, one without stays v1, byte for byte. Every later policy is made from the
 * one in force, so it carries the name on.
 */
import { constantTimeEqual, encode, sign, verify } from "@kennwort/crypto";
import { z } from "zod";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { isMemberName, MEMBER_NAME_LENGTH } from "./member-name.ts";

export const LOCK_MINUTES = { min: 1, max: 60, standard: 10 } as const;

const Recovery = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(false) }),
  z.object({ enabled: z.literal(true), fingerprint: bytes(32) }),
]);

export const PolicyWire = z.object({
  companyId: bytes(16),
  version: z.number().int().positive(),
  lockAfterMinutes: z.number().int().min(LOCK_MINUTES.min).max(LOCK_MINUTES.max),
  companyRecovery: Recovery,
  /** The company's signed name, only in a v2 policy (#178) */
  name: z.string().min(1).max(MEMBER_NAME_LENGTH).optional(),
  signature: bytes(65),
});
export type Policy = z.infer<typeof PolicyWire>;
export type UnsignedPolicy = Omit<Policy, "signature">;

/** The policy as JSON for the wire; PolicyWire reads it back */
export const policyToWire = (p: Policy): z.input<typeof PolicyWire> => ({
  companyId: encodeBytes(p.companyId),
  version: p.version,
  lockAfterMinutes: p.lockAfterMinutes,
  companyRecovery: p.companyRecovery.enabled
    ? { enabled: true, fingerprint: encodeBytes(p.companyRecovery.fingerprint) }
    : { enabled: false },
  ...(p.name === undefined ? {} : { name: p.name }),
  signature: encodeBytes(p.signature),
});

/** The bytes a policy signs under F-03: v2 with a name, v1 without */
export const policyMessage = (p: UnsignedPolicy) => {
  const rules = [
    p.companyId,
    p.version,
    p.lockAfterMinutes,
    p.companyRecovery.enabled ? 1 : 0,
    p.companyRecovery.enabled ? p.companyRecovery.fingerprint : new Uint8Array(),
  ];
  return p.name === undefined
    ? encode("kennwort/policy/v1", ...rules)
    : encode("kennwort/policy/v2", ...rules, p.name);
};

const cleanlyNamed = (p: UnsignedPolicy) => p.name === undefined || isMemberName(p.name);

/** Signs the policy; a name must be clean already (cleanMemberName), anything else throws */
export const signPolicy = (rootSecretKey: Uint8Array, policy: UnsignedPolicy): Policy => {
  if (!cleanlyNamed(policy)) throw new Error("bad-name");
  return { ...policy, signature: sign(rootSecretKey, "policy", policyMessage(policy)) };
};

/** enc() writes every string in NFC, so a name counts only in its one clean form (certificate.ts) */
export const isSignedPolicy = (rootPublicKey: Uint8Array, policy: Policy) =>
  cleanlyNamed(policy) && verify(rootPublicKey, policy.signature, "policy", policyMessage(policy));

/** What holds while the company has signed none: lock after ten minutes, no company recovery */
export const standardPolicy = (companyId: Uint8Array): UnsignedPolicy => ({
  companyId,
  version: 0,
  lockAfterMinutes: LOCK_MINUTES.standard,
  companyRecovery: { enabled: false },
});

export type PolicyError = "not-signed" | "other-company" | "older";

/**
 * The policy a client goes by: signed by the pinned root for this company, and not older than the
 * newest version this account has seen; no policy at all means the standard one
 */
export const checkPolicy = (
  root: Uint8Array,
  companyId: Uint8Array,
  seen: number,
  served: Policy | null,
): { ok: true; value: UnsignedPolicy } | { ok: false; error: PolicyError } => {
  if (!served)
    return seen > 0
      ? { ok: false, error: "older" }
      : { ok: true, value: standardPolicy(companyId) };
  if (!isSignedPolicy(root, served)) return { ok: false, error: "not-signed" };
  if (!constantTimeEqual(served.companyId, companyId)) return { ok: false, error: "other-company" };
  if (served.version < seen) return { ok: false, error: "older" };
  const { signature: _, ...policy } = served;
  return { ok: true, value: policy };
};
