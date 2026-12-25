/** The company routes under /api; each reads only through the session's company scope */
import { AccountsWire, AccountWire, CompanyAnswerWire, PolicyWire } from "@kennwort/core";
import { Hono } from "hono";
import { refuse, reply, storedJson } from "../web/reply.ts";
import type { CompanyScope } from "./scope.ts";
import type { Session } from "./session.ts";

export type TenantEnv = {
  Variables: {
    session: Session;
    scope: CompanyScope;
    /** Whether the session and its account still hold, asked after a body came in (after-body.ts) */
    stillSignedIn: () => boolean;
  };
};

const publicAccount = (row: { id: string; createdAt: number }) => ({
  id: row.id,
  createdAt: row.createdAt,
});

export const companyRoutes = () =>
  new Hono<TenantEnv>()
    .get("/company", (c) => {
      const company = c.var.scope.company();
      return company
        ? reply(c, CompanyAnswerWire, {
            id: company.id,
            createdAt: company.createdAt,
            rootPublicKey: company.rootPublicKey,
            policy: company.policy ? storedJson(PolicyWire, company.policy) : null,
            recoveryPublicKey: company.recoveryPublicKey,
            rootChanges: c.var.scope.rootChanges(),
          })
        : refuse(c, "not-found", 404);
    })
    .get("/accounts", (c) => reply(c, AccountsWire, c.var.scope.accounts().map(publicAccount)))
    .get("/accounts/:accountId", (c) => {
      const account = c.var.scope.account(c.req.param("accountId"));
      return account ? reply(c, AccountWire, publicAccount(account)) : refuse(c, "not-found", 404);
    });
