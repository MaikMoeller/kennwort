/**
 * An owner creates a company (P-07) with the setup code the operator put into the server's
 * settings; one server carries many companies (docs/plan.md, Decisions), so the code is the
 * operator's key to new companies, never to existing ones. The company ID and the account come from the device,
 * which also makes the root key; the server gets only IDs, the sign-in key and the salt, and the
 * first policy, in which the root signed the company's name (F-07 v2, #178).
 */
import { encodeBytes, isSignedPolicy, policyToWire, SetupRequest, SetupWire } from "@kennwort/core";
import { checkSetupCode } from "@speicherstadt/auth-security/setup-code";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import type { Db } from "../db/database.ts";
import { companies } from "../db/schema.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Auth } from "./better-auth.ts";
import type { ClientAddress, ClientEnv } from "./client-address.ts";
import { startSession } from "./devices.ts";
import { enrol } from "./enrol.ts";
import { enrolmentRefusal } from "./enrolment-proof.ts";
import type { SecurityEvents } from "./security-events.ts";

/**
 * The company's first policy: signed by the root of the same request, for this company, and without
 * company recovery, whose key the server does not hold yet. An app from before #178 sends none
 */
const isFirstPolicy = ({ policy, companyId, rootPublicKey }: z.infer<typeof SetupRequest>) =>
  policy === undefined ||
  (policy.version === 1 &&
    !policy.companyRecovery.enabled &&
    encodeBytes(policy.companyId) === companyId &&
    isSignedPolicy(rootPublicKey, policy));

export type SetupDeps = {
  db: Db;
  auth: Auth;
  now: () => number;
  setupCode: string | undefined;
  allow: (key: string) => boolean;
  address: ClientAddress;
  /** The server's own origin (KENNWORT_PUBLIC_URL), which the new account is signed for */
  origin: string;
  security?: SecurityEvents;
};

export const setupRoute = (deps: SetupDeps) => {
  const { db, auth, now, setupCode, allow, address } = deps;
  return new Hono().post("/setup", async (c) => {
    if (!setupCode) return refuse(c, "not-found", 404);
    if (!allow(`setup:${address(c.req.raw, c.env as ClientEnv)}`))
      return refuse(c, "too-many-requests", 429);
    const parsed = SetupRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return refuse(c, "invalid", 400);
    if (!checkSetupCode(parsed.data.code, setupCode)) return refuse(c, "wrong-code", 401);
    const refused = enrolmentRefusal(deps, parsed.data, address(c.req.raw, c.env as ClientEnv));
    if (refused) return refuse(c, refused.error, refused.status);
    if (!isFirstPolicy(parsed.data)) return refuse(c, "invalid", 400);
    const at = now();
    const { companyId, rootPublicKey, policy, ...account } = parsed.data;
    // The company ID is the device's; one that exists already is not taken over
    const claimed = db
      .insert(companies)
      .values({
        id: companyId,
        createdAt: at,
        rootPublicKey: encodeBytes(rootPublicKey),
        policy: policy ? JSON.stringify(policyToWire(policy)) : null,
      })
      .onConflictDoNothing()
      .returning()
      .get();
    if (!claimed) return refuse(c, "company-exists", 409);
    const owner = await enrol(db, auth, { ...account, companyId, role: "owner", at });
    if (!owner) {
      db.delete(companies).where(eq(companies.id, companyId)).run();
      return refuse(c, "account-exists", 409);
    }
    // The owner's first device: remembered, nobody to tell (issue #196)
    const session = await startSession({ db, auth, now }, owner.id, c.req.raw, true);
    return session
      ? reply(c, SetupWire, { accountId: owner.id, companyId, token: session.token }, 201)
      : refuse(c, "internal", 500);
  });
};
