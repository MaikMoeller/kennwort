// #184: the page „Protokoll“ reads the log backwards, newest events first, and exports it
import { describe, expect, it } from "bun:test";
import {
  AuditExport,
  addOlder,
  auditExportSubject,
  emptyStretch,
  encodeBytes,
  isWhole,
} from "@kennwort/core";
import { signInSetup } from "../testing/sign-in-setup.ts";
import { giveSigningKey, signedAction } from "../testing/signing.ts";
import { syncSetup } from "../testing/sync-setup.ts";
import { AUDIT_PAGE } from "./routes.ts";
import { recordAudit } from "./store.ts";

type Page = { events: { seq: number }[]; previous: number | null };

const withEvents = (n: number) => {
  const setup = syncSetup();
  setup.db.transaction((tx) => {
    for (let i = 0; i < n; i++)
      recordAudit(tx, {
        companyId: "weber",
        time: i,
        actor: "jonas",
        action: "signed-in",
        subject: "session",
        signature: new Uint8Array(),
      });
  });
  const page = async (query: string, token = "t-jonas") =>
    (await (await setup.request(`/api/audit${query}`, token)).json()) as Page;
  return { setup, page };
};
const seqs = (page: Page) => page.events.map((e) => e.seq);

describe("GET /api/audit backwards (#184)", () => {
  it("gives the newest page, then the one before it, each oldest first", async () => {
    const { page } = withEvents(7);
    const newest = await page("?before=end&limit=3");
    expect(seqs(newest)).toEqual([4, 5, 6]);
    expect(newest.previous).toBe(4);
    const older = await page(`?before=${newest.previous}&limit=3`);
    expect(seqs(older)).toEqual([1, 2, 3]);
    const first = await page(`?before=${older.previous}&limit=3`);
    expect(seqs(first)).toEqual([0]);
    expect(first.previous).toBeNull();
    expect(await page("?before=0")).toMatchObject({ events: [], previous: null });
  });

  it("gives an empty company an empty page, and never another company's events", async () => {
    const { page } = withEvents(3);
    expect(await page("?before=end", "t-petra")).toMatchObject({ events: [], previous: null });
  });

  it("refuses members, and what is no place in the log or two at once", async () => {
    const { setup } = withEvents(1);
    expect((await setup.request("/api/audit?before=end", "t-anna")).status).toBe(403);
    for (const query of ["?before=x", "?before=-1", "?before=", "?before=end&from=0"])
      expect((await setup.request(`/api/audit${query}`, "t-jonas")).status).toBe(400);
  });

  it("serves 10 000 events in pages a client joins to one checked chain, quickly", async () => {
    const { setup } = withEvents(10_000);
    const check = { companyId: "weber", publicKeysOf: () => [], uncertain: () => false };
    const started = performance.now();
    let stretch = emptyStretch;
    let requests = 0;
    while (!isWhole(stretch) && !stretch.problem) {
      const before = stretch.events[0]?.seq ?? "end";
      const answer = await setup.request(`/api/audit?before=${before}`, "t-jonas");
      stretch = addOlder(stretch, AuditExport.parse(await answer.json()).events, check);
      requests += 1;
    }
    const ms = performance.now() - started;
    console.info(`10 000 events read and checked in ${Math.round(ms)} ms, ${requests} requests`);
    expect(stretch.checked).toEqual({ from: 0, to: 9_999 });
    expect(requests).toBe(10_000 / AUDIT_PAGE.max);
    // Far above what it takes; it fails when a page reads the whole log
    expect(ms).toBeLessThan(15_000);
  }, 60_000);
});

describe("the export of the log in the log (#184)", () => {
  const subject = auditExportSubject({
    format: "csv",
    rows: 12,
    id: encodeBytes(new Uint8Array(16).fill(1)),
  });
  const weber = async () => {
    const setup = await signInSetup();
    const person = async (role: "owner" | "admin" | "member", seed: number) => {
      const { id: actor, token } = await setup.member("weber", role);
      const { secretKey } = giveSigningKey(setup.db, actor, seed);
      const post = (subject: string) => {
        const event = { companyId: "weber", actor, action: "audit-export", subject } as const;
        return setup.request("/api/audit", { token, body: signedAction(secretKey, event) });
      };
      return { id: actor, token, post };
    };
    return { setup, person };
  };

  it("takes it from owners and admins, signed, and holds it as the newest event", async () => {
    const { setup, person } = await weber();
    const jonas = await person("owner", 1);
    expect((await jonas.post(subject)).status).toBe(201);
    const log = AuditExport.parse(
      await (await setup.request("/api/audit?before=end", { token: jonas.token })).json(),
    );
    expect(log.events.at(-1)).toMatchObject({ actor: jonas.id, action: "audit-export", subject });
    const sandra = await person("admin", 3);
    expect((await sandra.post(subject)).status).toBe(409);
    expect((await sandra.post(subject.replace("12", "13"))).status).toBe(201);
  });

  it("attack: refuses a member, and a subject that does not say what left", async () => {
    const { person } = await weber();
    const jonas = await person("owner", 1);
    const max = await person("member", 2);
    expect((await max.post(subject)).status).toBe(403);
    for (const bad of ["export", "=cmd", subject.replace("csv", "kdbx")])
      expect((await jonas.post(bad)).status).toBe(400);
  });
});

it("attack: no odd place shows another company's events or breaks the server", async () => {
  const { setup } = withEvents(3);
  const other = ["before=end", "before=3", "before=999999999999999", "from=0"];
  for (const query of [...other, "before=end&companyId=weber"]) {
    const answer = await setup.request(`/api/audit?${query}`, "t-petra");
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as Page).events).toEqual([]);
  }
  const odd = ["1e3", "1.5", "END", "1000000000000000", "%201", "0x1", "end&limit=0", "1;--"];
  for (const place of odd)
    expect((await setup.request(`/api/audit?before=${place}`, "t-jonas")).status).toBe(400);
  expect((await setup.request("/api/audit?before=end", "nope")).status).toBe(401);
});
