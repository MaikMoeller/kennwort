/**
 * An owner creates a company (P-07) with the setup code the operator put into the server's
 * settings; one server carries many companies (docs/plan.md, Entscheidungen), so the code is the
 * operator's key to new companies, never to existing ones. The company ID and the account come from the device,
 * which also makes the root key; the server gets only IDs, the sign-in key and the salt, and the
 * first policy, in which the root signed the company's name (F-07 v2, #178).
 */
import { bytes, encodeBytes, isSignedPolicy, PolicyWire, policyToWire } from "@kennwort/core";
import { checkSetupCode } from "@speicherstadt/auth-security/setup-code";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { companies } from "../db/schema.ts";
import type { Auth } from "./better-auth.ts";
import type { ClientAddress, ClientEnv } from "./client-address.ts";
import { startSession } from "./devices.ts";
import { enrol } from "./enrol.ts";

const id = bytes(16).transform((id) => encodeBytes(id));
const SetupRequest = z.object({
  code: z.string().max(256),
  companyId: id,
  accountId: id,
  loginPublicKey: bytes(32),
  accountSalt: bytes(16),
  rootPublicKey: bytes(32),
  policy: PolicyWire.optional(),
});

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
};

export const setupRoute = ({ db, auth, now, setupCode, allow, address }: SetupDeps) =>
  new Hono().post("/setup", async (c) => {
    if (!setupCode) return c.json({ error: "not-found" }, 404);
    if (!allow(`setup:${address(c.req.raw, c.env as ClientEnv)}`))
      return c.json({ error: "too-many-requests" }, 429);
    const parsed = SetupRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "invalid" }, 400);
    if (!checkSetupCode(parsed.data.code, setupCode)) return c.json({ error: "wrong-code" }, 401);
    if (!isFirstPolicy(parsed.data)) return c.json({ error: "invalid" }, 400);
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
    if (!claimed) return c.json({ error: "company-exists" }, 409);
    const owner = await enrol(db, auth, { ...account, companyId, role: "owner", at });
    if (!owner) {
      db.delete(companies).where(eq(companies.id, companyId)).run();
      return c.json({ error: "account-exists" }, 409);
    }
    // The owner's first device: remembered, nobody to tell (issue #196)
    const session = await startSession({ db, auth, now }, owner.id, c.req.raw, true);
    return session
      ? c.json({ accountId: owner.id, companyId, token: session.token }, 201)
      : c.json({ error: "internal" }, 500);
  });
