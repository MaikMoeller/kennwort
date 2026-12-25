/**
 * Who may write is asked once the body is there. A sender decides how long a request body takes, so
 * an answer from before it can be out of date: meanwhile the account was removed or given another
 * role, or its session ended. Every route under /api that takes a body goes through here.
 */
import type { Context } from "hono";
import { refuse } from "../web/reply.ts";
import type { TenantEnv } from "./routes.ts";

type Env = Context<TenantEnv>;
type Answer = Response | Promise<Response>;

/**
 * Reads the JSON body (undefined when it is none), asks again whether the session holds, and runs
 * `handle` in the same step: what it checks before its first `await` still holds when it writes.
 * `before` refuses unread what is refused anyway, so nobody without the right sends the server
 * large bodies; it decides nothing for good, `handle` checks the same again.
 */
export const afterBody =
  (handle: (c: Env, body: unknown) => Answer, before?: (c: Env) => Response | undefined) =>
  async (c: Env): Promise<Response> => {
    const refused = before?.(c);
    if (refused) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    if (!c.var.stillSignedIn()) return refuse(c, "unauthenticated", 401);
    return handle(c, body);
  };

/** For `before`: only accounts with one of these roles in the company */
export const onlyRoles =
  (...roles: ("owner" | "admin" | "member")[]) =>
  (c: Env) => {
    const role = c.var.scope.account(c.var.session.accountId)?.role;
    return role && roles.includes(role) ? undefined : refuse(c, "forbidden", 403);
  };
