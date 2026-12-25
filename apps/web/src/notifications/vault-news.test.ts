import type { Notification, NotificationKind } from "@kennwort/core";
import { describe, expect, it, vi } from "vitest";
import type { Session } from "../session/session.ts";
import type { NotificationsDeps } from "./notifications-query.ts";
import { createVaultNews } from "./vault-news.ts";

// Issue #177: the vaults load anew when the live channel brings news of a vault (added, renamed,
// deleted), and only then: any other notification leaves them, and the account state, alone
const note = (id: string, kind: NotificationKind): Notification => ({
  id,
  kind,
  subject: "buero",
  actor: "jonas",
  createdAt: 1,
  read: false,
});
const world = (first: Notification[]) => {
  const listed = { notifications: first };
  const session = { opened: () => ({ token: "tok" }) } as unknown as Session;
  const api = {
    notifications: async () => ({ notifications: listed.notifications, unread: 0 }),
  };
  const reload = vi.fn();
  const reloadMembers = vi.fn();
  const deps = { api, session } as unknown as NotificationsDeps;
  const news = createVaultNews(deps, reload, reloadMembers);
  return { listed, reload, reloadMembers, news };
};

describe("createVaultNews", () => {
  it("loads the vaults anew for a rename, a deletion or an add, once each", async () => {
    const w = world([note("old", "vault-renamed")]);
    await w.news("ready");
    expect(w.reload).not.toHaveBeenCalled();
    for (const kind of ["vault-renamed", "vault-deleted", "vault-added"] as const) {
      w.listed.notifications = [note(kind, kind), ...w.listed.notifications];
      await w.news("notification");
      await w.news("notification");
    }
    expect(w.reload).toHaveBeenCalledTimes(3);
  });

  it("leaves the vaults alone for any other notification", async () => {
    const w = world([]);
    await w.news("ready");
    w.listed.notifications = [note("a", "account-recovered"), note("b", "share-received")];
    await w.news("notification");
    expect(w.reload).not.toHaveBeenCalled();
  });

  // #325: the open members page shows who accepted, with „Bestätigen“, without a change of page
  it("loads the members anew when someone accepted, enrolled or renewed the keys, once each", async () => {
    const w = world([note("old", "invitation-accepted")]);
    await w.news("ready");
    expect(w.reloadMembers).not.toHaveBeenCalled();
    for (const kind of ["invitation-accepted", "member-enrolled", "member-renewed"] as const) {
      w.listed.notifications = [note(kind, kind), ...w.listed.notifications];
      await w.news("notification");
      await w.news("notification");
    }
    expect(w.reloadMembers).toHaveBeenCalledTimes(3);
    w.listed.notifications = [note("v", "vault-added"), ...w.listed.notifications];
    await w.news("notification");
    expect(w.reloadMembers).toHaveBeenCalledTimes(3);
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("catches up after the stream was down: what came meanwhile is news at the next ready", async () => {
    const w = world([]);
    await w.news("ready");
    w.listed.notifications = [note("a", "vault-deleted")];
    await w.news("ready");
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("does nothing while locked or when the list does not load", async () => {
    const reload = vi.fn();
    const locked = { opened: () => undefined } as unknown as Session;
    const api = { notifications: vi.fn(async () => undefined) };
    await createVaultNews(
      { api, session: locked } as unknown as NotificationsDeps,
      reload,
    )("notification");
    expect(api.notifications).not.toHaveBeenCalled();
    const open = { opened: () => ({ token: "tok" }) } as unknown as Session;
    const news = createVaultNews({ api, session: open } as unknown as NotificationsDeps, reload);
    await news("ready");
    await news("notification");
    expect(reload).not.toHaveBeenCalled();
  });
});
