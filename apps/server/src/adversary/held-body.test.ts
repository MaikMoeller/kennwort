// A sender decides how long a request body takes. Whoever loses a role, the vault, the company or
// the session while their body is on its way writes nothing with it any more: every route under
// /api that takes a body asks again once the body is there (tenancy/after-body.ts).
import { describe, expect, it } from "bun:test";
import {
  changeAccess,
  encodeBytes,
  makeShare,
  recordToWire,
  removeMember,
  sealRecord,
  sealTombstone,
  shareToWire,
  toWire,
} from "@kennwort/core";
import {
  anna,
  bank,
  certificate,
  contextFor,
  id,
  jonas,
  log,
  sandra,
  vaultId,
} from "@kennwort/core/testing";
import { eq } from "drizzle-orm";
import {
  accounts,
  authSession,
  emergencyGrants,
  entryRecords,
  entryShares,
  invitations,
  vaultLog,
  vaults,
} from "../db/schema.ts";
import type { PushDeps } from "../notifications/push.ts";
import type { Provider } from "../oidc/provider.ts";
import { heldRequest } from "../testing/held-request.ts";
import { invitationBody, signInSetup } from "../testing/sign-in-setup.ts";
import { ids, syncSetup } from "../testing/sync-setup.ts";

const vault = encodeBytes(vaultId);
const e1 = encodeBytes(id(0xe1));

/** Routes for some roles of the company only, and the role that is refused */
const ROLES: Record<string, "member" | "admin"> = {
  "PUT /api/company/policy": "admin",
  "PUT /api/company/recovery-key": "admin",
  "PUT /api/company/root": "admin",
  "PUT /api/members/:id/role": "admin",
  "PUT /api/members/:id/certificate": "member",
  "PUT /api/members/:id/name": "member",
  "PUT /api/oidc/enrolment": "member",
  "POST /api/invitations": "member",
};
/** Routes of a vault, for its members */
const IN_VAULT = [
  "POST /api/vaults/:vaultId/entries/:entryId/attachments",
  "PUT /api/vaults/:vaultId/entries/:entryId/attachments/:id/chunks/:index",
  "POST /api/vaults/:vaultId/log",
  "PUT /api/vaults/:vaultId/entries/:entryId/shares",
  "PUT /api/vaults/:vaultId/records",
];
const FOR_ANYONE = [
  "DELETE /api/account",
  "DELETE /api/emergency/:grantee",
  "DELETE /api/push/subscription",
  "POST /api/audit",
  "POST /api/emergency/:grantee/approval",
  "POST /api/emergency/:grantee/objection",
  "POST /api/emergency/:grantor/request",
  "POST /api/links",
  "POST /api/vaults",
  "PUT /api/account/key-block",
  "PUT /api/account/keys",
  "PUT /api/account/passphrase",
  "PUT /api/account/recovery-deposit",
  "PUT /api/account/rekey",
  "PUT /api/account/state",
  "PUT /api/account/unlock",
  "PUT /api/account/unlock-passkeys",
  "PUT /api/emergency/:grantee",
  "PUT /api/notifications/preferences",
  "PUT /api/pairings/:id",
  "PUT /api/push/subscription",
];
/** They read no body: what they check and what they write is one step */
const WITHOUT_BODY = [
  "DELETE /api/vaults/:vaultId/entries/:entryId/attachments/:id",
  "DELETE /api/account/unlock-passkeys/:credentialId",
  "DELETE /api/devices/:id",
  "DELETE /api/invitations/:id",
  "DELETE /api/links/:id",
  "DELETE /api/members/:id",
  "DELETE /api/notifications/:id",
  "DELETE /api/vaults/:vaultId/entries/:entryId/shares/:recipient",
  "DELETE /api/vaults/:vaultId/requests/:accountId",
  "POST /api/account/deletion/challenge",
  "POST /api/notifications/:id/read",
  "POST /api/notifications/read",
  "POST /api/oidc/link",
  "POST /api/pairings/:id/confirm",
  "POST /api/vaults/:vaultId/requests",
];

/** Weber with Jonas as owner and another member, each the other's emergency contact */
const company = async () => {
  const setup = await signInSetup({
    push: { allowHost: () => true } as unknown as PushDeps,
    oidc: () => ({}) as Provider,
  });
  const me = await setup.member("weber", "owner");
  const other = await setup.member("weber", "member");
  for (const [grantor, grantee] of [
    [me.id, other.id],
    [other.id, me.id],
  ] as const)
    setup.db
      .insert(emergencyGrants)
      .values({ grantor, grantee, grant: "{}", packages: "{}", time: 1, storedAt: 1 })
      .run();
  const send = (route: string, body: unknown = {}) => {
    const [method = "", pattern = ""] = route.split(" ");
    const path = pattern.replace(/:\w+/, other.id);
    return heldRequest(setup.app, path, { method, token: me.token, body });
  };
  const change = (values: Partial<typeof accounts.$inferInsert>) => () =>
    setup.db.update(accounts).set(values).where(eq(accounts.id, me.id)).run();
  return { ...setup, me, send, change };
};

const answerOf = async (response: Response) => [response.status, await response.json()];
const FORBIDDEN = [403, { error: "forbidden" }];
const SIGNED_OUT = [401, { error: "unauthenticated" }];

describe("a request body held back", () => {
  it("is known of every writing route under /api", async () => {
    const { app } = await company();
    const writing = app.routes
      .filter(({ method, path }) => path.startsWith("/api/") && !["GET", "ALL"].includes(method))
      .map(({ method, path }) => `${method} ${path}`);
    expect([...new Set(writing)].sort()).toEqual(
      [...Object.keys(ROLES), ...IN_VAULT, ...FOR_ANYONE, ...WITHOUT_BODY].sort(),
    );
  });

  it.each(Object.entries(ROLES))("%s: refuses who became %s meanwhile", async (route, role) => {
    const { send, change } = await company();
    expect(await answerOf(await send(route).after(change({ role })))).toEqual(FORBIDDEN);
  });

  it.each(Object.entries(ROLES))("%s: refuses %s without waiting for it", async (route, role) => {
    const { send, change } = await company();
    change({ role })();
    const { answer, release } = send(route);
    expect(await answerOf(await answer)).toEqual(FORBIDDEN);
    release();
  });

  it.each([...Object.keys(ROLES), ...FOR_ANYONE])(
    "%s: refuses who left the company meanwhile",
    async (route) => {
      const { send, change } = await company();
      expect(await answerOf(await send(route).after(change({ leftAt: 5 })))).toEqual(SIGNED_OUT);
    },
  );

  it.each([...Object.keys(ROLES), ...FOR_ANYONE])(
    "%s: refuses a session ended meanwhile",
    async (route) => {
      const { send, db, me } = await company();
      const signOut = () => db.delete(authSession).where(eq(authSession.userId, me.id)).run();
      expect(await answerOf(await send(route).after(signOut))).toEqual(SIGNED_OUT);
    },
  );

  it("makes no vault for a session that ran out meanwhile", async () => {
    const { send, db, me } = await company();
    const expiresAt = new Date(1000);
    const runOut = () =>
      db.update(authSession).set({ expiresAt }).where(eq(authSession.userId, me.id)).run();
    const made = send("POST /api/vaults", { id: vault });
    expect(await answerOf(await made.after(runOut))).toEqual(SIGNED_OUT);
    expect(db.select().from(vaults).all()).toEqual([]);
  });

  it("invites nobody after the admin became a member", async () => {
    const { send, change, db } = await company();
    const held = send("POST /api/invitations", invitationBody("Max"));
    expect((await held.after(change({ role: "member" }))).status).toBe(403);
    expect(db.select().from(invitations).all()).toEqual([]);
  });

  it("makes no vault for someone who left", async () => {
    const { send, change, db } = await company();
    const made = send("POST /api/vaults", { id: vault });
    expect((await made.after(change({ leftAt: 5 }))).status).toBe(401);
    expect(db.select().from(vaults).all()).toEqual([]);
  });
});

const signer = { accountId: jonas.id, edSecretKey: jonas.ed.secretKey };
const { author, ring, lastSeen } = contextFor(anna);
const at = 1_800_000_030;
const RECORDS = `/api/vaults/${vault}/records`;

/** Büro with one entry in three versions by Anna, who edits */
const buero = async () => {
  const setup = syncSetup();
  await setup.openBuero();
  for (const version of [1, 2, 3]) {
    const body = recordToWire(sealRecord(author, ring, id(0xe1), version, bank, lastSeen));
    expect((await setup.request(RECORDS, "t-anna", { method: "PUT", body })).status).toBe(200);
  }
  const held = (method: string, path: string, body: unknown, token = "t-anna") =>
    heldRequest(setup.app, path, { method, token, body });
  const append = (entry: Parameters<typeof toWire>[0]) => async () => {
    const body = { entry: toWire(entry) };
    expect((await setup.request(`/api/vaults/${vault}/log`, "t-jonas", { body })).status).toBe(201);
  };
  const leave = (accountId: string) => () =>
    setup.db.update(accounts).set({ leftAt: 5 }).where(eq(accounts.id, accountId)).run();
  const versions = () =>
    setup.db
      .select()
      .from(entryRecords)
      .all()
      .map((row) => row.version);
  return { ...setup, held, append, leave, versions };
};

const toReader = changeAccess(signer, log, vaultId, anna.id, { role: "read", validUntil: 0 }, at);
const annaOut = removeMember(signer, log, vaultId, anna.id, at);
const share = shareToWire(
  makeShare(
    { id: anna.id, edSecretKey: anna.ed.secretKey },
    new Uint8Array(32).fill(7),
    certificate(sandra),
    { vaultId, entryId: id(0xe1) },
    { validUntil: 0, time: at },
  ),
);
const tombstone = recordToWire(sealTombstone(author, ring, id(0xe1), 4, lastSeen));

describe("a body held back in a vault", () => {
  it.each([
    ["became a reader", toReader, 403],
    ["was removed from the vault", annaOut, 404],
  ] as const)("a tombstone of who %s deletes nothing", async (_, entry, status) => {
    const { held, append, versions } = await buero();
    expect((await held("PUT", RECORDS, tombstone).after(append(entry))).status).toBe(status);
    expect(versions()).toEqual([1, 2, 3]);
  });

  it("a tombstone of who left the company deletes nothing", async () => {
    const { held, leave, versions } = await buero();
    expect((await held("PUT", RECORDS, tombstone).after(leave(ids.anna))).status).toBe(401);
    expect(versions()).toEqual([1, 2, 3]);
  });

  it("a share of who became a reader reaches nobody", async () => {
    const { held, append, db } = await buero();
    const answer = await held("PUT", `/api/vaults/${vault}/entries/${e1}/shares`, share).after(
      append(toReader),
    );
    expect(answer.status).toBe(403);
    expect(db.select().from(entryShares).all()).toEqual([]);
  });

  it("a log entry of a manager who left the company is not appended", async () => {
    const { held, leave, db } = await buero();
    const before = db.select().from(vaultLog).all().length;
    const body = { entry: toWire(annaOut) };
    const answer = await held("POST", `/api/vaults/${vault}/log`, body, "t-jonas").after(
      leave(ids.jonas),
    );
    expect(answer.status).toBe(401);
    expect(db.select().from(vaultLog).all()).toHaveLength(before);
  });

  it.each([
    ["PUT", RECORDS],
    ["PUT", `/api/vaults/${vault}/entries/${e1}/shares`],
  ])("%s %s refuses a reader without waiting for the body", async (method, path) => {
    const { held } = await buero();
    const { answer, release } = held(method, path, {}, "t-max");
    expect((await answer).status).toBe(403);
    release();
  });
});
