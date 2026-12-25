/**
 * OpenID Connect in a company (K-604, P-25), for signed-in accounts: whether this account is linked
 * to its person of the provider and how to link it; for owners and admins whether people of the
 * provider may enrol and the enrolment address.
 */
import { EnrolmentWire, OidcLinkWire, OidcStatusWire } from "@kennwort/core";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { oidcCompanies } from "../db/schema.ts";
import { afterBody, onlyRoles } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import { type OidcDeps, startFlow } from "./routes.ts";
import { enrolmentOpen, identityOf } from "./store.ts";

const isAdmin = (c: Context<TenantEnv>) => {
  const me = c.var.scope.account(c.var.session.accountId);
  return me?.role === "owner" || me?.role === "admin";
};

export const oidcApiRoutes = (deps: OidcDeps) =>
  new Hono<TenantEnv>()
    .get("/oidc", (c) => {
      const { companyId, accountId } = c.var.session;
      const own = {
        name: deps.provider.settings.name,
        linked: identityOf(deps.db, accountId) !== undefined,
      };
      if (!isAdmin(c)) return reply(c, OidcStatusWire, own);
      const origin = new URL(deps.publicUrl).origin;
      return reply(c, OidcStatusWire, {
        ...own,
        enrolment: enrolmentOpen(deps.db, companyId),
        enrolmentUrl: `${origin}/auth/oidc/start?company=${encodeURIComponent(companyId)}`,
      });
    })
    .put(
      "/oidc/enrolment",
      afterBody(
        (c, body) => {
          if (!isAdmin(c)) return refuse(c, "forbidden", 403);
          const parsed = EnrolmentWire.safeParse(body);
          if (!parsed.success) return refuse(c, "invalid", 400);
          const { companyId, accountId } = c.var.session;
          if (parsed.data.open)
            deps.db
              .insert(oidcCompanies)
              .values({ companyId, enabledBy: accountId, enabledAt: deps.now() })
              .onConflictDoNothing()
              .run();
          else deps.db.delete(oidcCompanies).where(eq(oidcCompanies.companyId, companyId)).run();
          return reply(c, EnrolmentWire, { open: parsed.data.open });
        },
        onlyRoles("owner", "admin"),
      ),
    )
    // Linking starts like a login, with the cookie set on this answer; the callback links
    .post("/oidc/link", async (c) => {
      const url = await startFlow(deps, c, {
        companyId: null,
        linkAccount: c.var.session.accountId,
      });
      return url ? reply(c, OidcLinkWire, { url }) : refuse(c, "provider-unreachable", 502);
    });
