// #184, found in review: people who renew their keys, a lock while an export runs, and a page that
// keeps the choice and the focus while it loads
import { type AuditEvent, type MemberView, signAudit } from "@kennwort/core";
import { anna, person } from "@kennwort/core/testing";
import { describe, expect, it } from "vitest";
import { BUERO, dayOf, depsOf, idOf, ids, people, type Step, serverOf } from "./audit.test-kit.ts";
import {
  alertText,
  button,
  choose,
  click,
  leave,
  many,
  rowText,
  show,
  status,
  until,
} from "./audit-page.test-kit.tsx";

type Certificate = NonNullable<MemberView["certificate"]>;
type Keys = typeof anna;
const [k1, k2, k3, k4] = [anna, person(0x21), person(0x22), person(0x23)];
const cert = (keys: Keys, day: number) =>
  ({ edPublicKey: keys.ed.publicKey, issuedAt: dayOf(day) / 1000 }) as Certificate;
const withAnna = (over: Partial<MemberView>) =>
  people.map((p) => (p.accountId === anna.id ? { ...p, ...over } : p));
const signed = (keys: Keys, day: number, n: number): Step => ({
  action: "account-rekey",
  actor: ids.anna,
  subject: idOf(n),
  signedBy: keys.ed.secretKey,
  time: dayOf(day),
});
const confirmed = (day: number): Step => ({
  action: "member-certified",
  subject: ids.anna,
  time: dayOf(day),
});

describe("keys renewed, honest server", () => {
  it("renewed twice before anyone confirmed: not checkable, never forged, never green", async () => {
    const now = withAnna({ certificate: cert(k3, 6), previous: [cert(k1, 1)] });
    const steps = [signed(k1, 2, 1), signed(k2, 3, 2), signed(k3, 5, 3)];
    const { deps, saved, remembered } = depsOf(serverOf(steps), { people: () => now });
    const root = await show(deps);
    expect(alertText(root)).toBe("");
    expect(rowText(root, 1)).toContain("Unterschrift nicht prüfbar");
    expect(rowText(root, 0)).not.toContain("nicht prüfbar");
    expect(status(root)).toContain("Nicht geprüft: 1 Unterschrift");
    // What that means and what to do stands right there, not folded away
    expect(status(root)).toContain("Frag die Person, ob sie das war.");
    expect(status(root)).not.toContain("Alle 3");
    expect(remembered.at(-1)?.length).toBe(3);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    expect(JSON.parse(new TextDecoder().decode(saved[0]?.bytes)).chain).toMatchObject({
      whole: false,
      unchecked: [1],
    });
    // The CSV has no place for the whole check, but says it line by line
    await click(root, "CSV");
    await until(() => saved.length === 2);
    const [head = "", ...lines] = new TextDecoder().decode(saved[1]?.bytes).trimEnd().split("\r\n");
    const column = head.split(",").indexOf("signature_check");
    expect(lines.slice(0, 3).map((line) => line.split(",")[column])).toEqual([
      "checked",
      "unchecked",
      "checked",
    ]);
  });

  it("certified anew under a root this admin never saw replaced: not checkable", async () => {
    const now = withAnna({ certificate: cert(k2, 9), previous: [] });
    const root = await show(
      depsOf(serverOf([signed(k1, 2, 1), signed(k2, 9, 2)]), { people: () => now }).deps,
    );
    expect(alertText(root)).toBe("");
    expect(status(root)).toContain("Nicht geprüft: 1 Unterschrift");
  });

  it("certified under a root whose change the confirmed root signed: checked after all", async () => {
    const now = withAnna({ certificate: cert(k2, 9), previous: [], earlier: [cert(k1, 1)] });
    const root = await show(
      depsOf(serverOf([signed(k1, 2, 1), signed(k2, 9, 2)]), { people: () => now }).deps,
    );
    expect(status(root)).toContain("Alle 2 Ereignisse geprüft");
  });

  it("attack: a forged line after the key's certificate stays an alarm, whatever its time", async () => {
    // The same key certified twice (a new role): it counts from the first certificate on
    const now = withAnna({ certificate: cert(k1, 9), previous: [cert(k1, 1)] });
    for (const day of [4, 1]) {
      const steps: Step[] = [{ time: dayOf(3) }, signed(k2, day, 1)];
      const root = await show(depsOf(serverOf(steps), { people: () => now }).deps);
      expect(alertText(root)).toContain("Nr. 1 trägt nicht die Unterschrift");
      leave();
    }
  });

  it("a colleague renews while the page is open: people come anew before the check", async () => {
    const server = serverOf([{}]);
    const state = {
      served: withAnna({ certificate: cert(k1, 1), previous: [] }),
      loaded: [] as MemberView[],
    };
    const { deps, saved } = depsOf(server, {
      open: async () => {
        state.loaded = state.served;
      },
      people: () => state.loaded,
    });
    const root = await show(deps);
    const event = {
      companyId: "weber",
      actor: ids.anna,
      action: "account-rekey",
      subject: idOf(3),
    } as const;
    server.append({ ...event, signature: signAudit(k2.ed.secretKey, event) });
    state.served = withAnna({ certificate: cert(k2, 23), previous: [cert(k1, 1)] });
    await click(root, "CSV");
    await until(() => saved.length === 1);
    await until(() => rowText(root, 2) !== "");
    expect(alertText(root)).toBe("");
    expect(rowText(root, 1)).not.toContain("nicht prüfbar");
  });
});

describe("the old key after a renewal (P-12)", () => {
  it("attack: a line with the old key after the new one is an alarm, across pages too", async () => {
    // The kit was stolen, Anna renewed: who has it and the server signs an export in her name
    const now = withAnna({ certificate: cert(k2, 5), previous: [cert(k1, 1)] });
    const steps = [signed(k1, 2, 1), signed(k2, 4, 2), {}, signed(k1, 2, 3), {}];
    const root = await show(depsOf(serverOf(steps, { size: 2 }), { people: () => now }).deps);
    await until(() => alertText(root) !== "");
    expect(alertText(root)).toContain("Nr. 3 trägt nicht die Unterschrift");
  });

  it("attack: so is one after her new certificate, though the server hides the renewal", async () => {
    const now = withAnna({ certificate: cert(k2, 5), previous: [cert(k1, 1)] });
    const steps = [signed(k1, 2, 1), { time: dayOf(6) }, signed(k1, 2, 3)];
    const root = await show(depsOf(serverOf(steps), { people: () => now }).deps);
    expect(alertText(root)).toContain("Nr. 2 trägt nicht die Unterschrift");
  });

  it("renewed twice, a new role and a new root in between: every line stays checked", async () => {
    const now = withAnna({
      certificate: cert(k3, 12),
      previous: [cert(k2, 8), cert(k3, 10)],
      earlier: [cert(k1, 1), cert(k1, 3), cert(k2, 6)],
    });
    const steps = [signed(k1, 2, 1), signed(k1, 5, 2), signed(k2, 6, 3), signed(k2, 9, 4)];
    const last = [signed(k3, 10, 5), signed(k3, 13, 6)];
    const { deps } = depsOf(serverOf([...steps, ...last]), { people: () => now });
    expect(status(await show(deps))).toContain("Alle 6 Ereignisse geprüft");
  });

  it("attack: the server hides the second of three keys: the first counts no more behind it", async () => {
    const steps = [signed(k2, 4, 2), {}, signed(k1, 7, 3), signed(k3, 9, 4)];
    const now = withAnna({ certificate: cert(k3, 10), previous: [cert(k1, 1)] });
    const root = await show(depsOf(serverOf(steps), { people: () => now }).deps);
    expect(alertText(root)).toBe("");
    expect(status(root)).not.toContain("Alle 4 Ereignisse geprüft");
    // The line with the hidden key, and the one with the first key behind it
    expect(rowText(root, 0)).toContain("nicht prüfbar");
    expect(rowText(root, 2)).toContain("nicht prüfbar");
    expect(rowText(root, 3)).not.toContain("nicht prüfbar");
  });

  it("honest: a key never confirmed casts no doubt on the one confirmed after it", async () => {
    const now = withAnna({ certificate: cert(k4, 20), previous: [cert(k1, 1), cert(k3, 6)] });
    const before = [signed(k1, 2, 1), signed(k2, 3, 2), signed(k3, 4, 3), confirmed(6)];
    const steps = [...before, signed(k3, 8, 4), signed(k4, 19, 5), confirmed(20)];
    const root = await show(depsOf(serverOf(steps), { people: () => now }).deps);
    expect(alertText(root)).toBe("");
    expect(rowText(root, 1)).toContain("nicht prüfbar");
    for (const line of [2, 4]) expect(rowText(root, line)).not.toContain("nicht prüfbar");
  });
});

describe("certificates made with a replaced root, and the old key", () => {
  const steps = [signed(k2, 4, 2), confirmed(5), signed(k1, 7, 3)];
  const alarm = async (over: Partial<MemberView>) =>
    alertText(await show(depsOf(serverOf(steps), { people: () => withAnna(over) }).deps));

  it("attack: one of today's key dated back does not make it the older one", async () => {
    const earlier = [cert(k2, 1)];
    const text = await alarm({ certificate: cert(k2, 5), previous: [cert(k1, 2)], earlier });
    expect(text).toContain("trägt nicht die Unterschrift");
  });

  it("attack: nor does one of the old key with a late date", async () => {
    const earlier = [cert(k1, 6)];
    const text = await alarm({ certificate: cert(k2, 5), previous: [cert(k1, 2)], earlier });
    expect(text).toContain("trägt nicht die Unterschrift");
  });
});

describe("the old key while the page is open", () => {
  it("attack: a forged line that comes with an export is an alarm, and the file says so", async () => {
    const now = withAnna({ certificate: cert(k2, 5), previous: [cert(k1, 1)] });
    const clean = [signed(k2, 4, 2), confirmed(5)];
    const server = serverOf(clean);
    const { deps, saved } = depsOf(server, { people: () => now });
    const { sign } = deps;
    deps.sign = (subject) => {
      server.state.events = serverOf([...clean, signed(k1, 7, 3)]).state.events;
      return sign(subject);
    };
    const root = await show(deps);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    expect(alertText(root)).toContain("Nr. 2 trägt nicht die Unterschrift");
    expect(JSON.parse(new TextDecoder().decode(saved[0]?.bytes)).chain.whole).toBe(false);
  });

  it("attack: a certificate left out during an export makes the old key count no more", async () => {
    const box = { people: withAnna({ certificate: cert(k2, 5), previous: [cert(k1, 1)] }) };
    const clean = [signed(k2, 4, 2), confirmed(5)];
    const server = serverOf(clean);
    const { deps, saved } = depsOf(server, { people: () => box.people });
    const { sign } = deps;
    deps.sign = (subject) => {
      server.state.events = serverOf([...clean, signed(k1, 7, 3)]).state.events;
      box.people = withAnna({ status: "waiting", previous: [cert(k1, 1)] });
      return sign(subject);
    };
    const root = await show(deps);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    expect(JSON.parse(new TextDecoder().decode(saved[0]?.bytes)).chain.whole).toBe(false);
    expect(rowText(root, 2)).toContain("nicht prüfbar");
    expect(status(root)).not.toContain("Alle 4 Ereignisse geprüft");
  });

  it("limit: confirmed by a slow clock between page and people it warns, until opened again", async () => {
    // Her new keys were confirmed on day 5 by an admin whose clock said day 4
    const server = serverOf([{ time: dayOf(3) }, signed(k1, 5, 1), signed(k2, 5, 2)]);
    const after = withAnna({ certificate: cert(k2, 4), previous: [cert(k1, 1)] });
    const box = { people: withAnna({ status: "waiting", previous: [cert(k1, 1)] }) };
    const open = async () => {
      if (box.people === after) return;
      box.people = after;
      server.append({
        actor: ids.jonas,
        action: "member-certified",
        subject: ids.anna,
        signature: new Uint8Array(),
      });
    };
    const { deps } = depsOf(server, { people: () => box.people, open });
    expect(alertText(await show(deps))).toContain("Nr. 1 trägt nicht die Unterschrift");
    leave();
    const again = await show(deps);
    expect(alertText(again)).toBe("");
    expect(status(again)).toContain("Alle 4 Ereignisse geprüft");
  });
});

describe("a lock while an export runs", () => {
  const locking = (at: "sign" | "page", how: "session" | "leave") => {
    const server = serverOf([{}, {}]);
    const lock = { on: false };
    const fall = () => {
      if (how === "leave") leave();
      lock.on = true;
    };
    const made = depsOf(server);
    const { sign } = made.deps;
    made.deps.watchLock = () => () => how === "session" && lock.on;
    made.deps.sign = async (subject) => {
      const done = await sign(subject);
      if (at === "sign") fall();
      return done;
    };
    made.deps.page = async (place) => {
      const page = (await server.page(place)) as AuditEvent[];
      if (at === "page" && "from" in place) fall();
      return page;
    };
    return { ...made, lock };
  };

  it("leaves no file, wherever the lock falls", async () => {
    for (const at of ["sign", "page"] as const)
      for (const how of ["session", "leave"] as const) {
        const { deps, saved, lock } = locking(at, how);
        const root = await show(deps);
        button(root, "CSV").click();
        await until(() => lock.on);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(saved.map((file) => `${at} ${how} ${file.name}`)).toEqual([]);
        leave();
      }
  });
});

describe("the page while it loads", () => {
  it("keeps showing what the filter chose when older pages bring unknown accounts", async () => {
    const steps: Step[] = Array.from({ length: 1200 }, (_, i) =>
      i % 100 === 0
        ? { action: "vault-created", subject: BUERO }
        : i < 700
          ? { actor: idOf(1 + (i % 9)) }
          : {},
    );
    const root = await show(depsOf(serverOf(steps)).deps);
    const shown = (name: string) =>
      root.querySelector<HTMLSelectElement>(`select[name="${name}"]`)?.value;
    await choose(root, "vault", BUERO);
    await choose(root, "person", ids.jonas);
    expect([shown("vault"), shown("person")]).toEqual([BUERO, ids.jonas]);
  });

  it("keeps the focus when a button goes", async () => {
    const root = await show(depsOf(serverOf(many(560))).deps);
    const check = button(root, "Ganzes Protokoll prüfen");
    check.focus();
    await click(root, "Ganzes Protokoll prüfen");
    expect(document.activeElement?.textContent).toBe("Prüfung");
    await choose(root, "action", "vault-created");
    await click(root, "Filter zurücksetzen");
    // 50 rows more each time, until all 560 are there
    for (const _ of Array.from({ length: 11 })) {
      const more = button(root, "Weitere anzeigen");
      more.focus();
      await click(root, "Weitere anzeigen");
    }
    expect(root.textContent).not.toContain("Weitere anzeigen");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Ereignisse");
  });

  it("tells a screen reader the progress, the number of hits and that there are none", async () => {
    const root = await show(depsOf(serverOf(many(20))).deps);
    const spoken = () =>
      [...root.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(" ");
    await choose(root, "action", "vault-created");
    expect(spoken()).toContain("1 Ereignis passt zum Filter.");
    await choose(root, "action", "role-changed");
    expect(spoken()).toContain("Kein Ereignis passt zum Filter.");
    leave();
    const { deps } = depsOf(serverOf(many(20)), { page: () => new Promise(() => {}) });
    const opening = show(deps).catch(() => undefined);
    await until(() => document.querySelector("[data-loading]")?.closest('[role="status"]') != null);
    leave();
    void opening;
  });

  it("gives every time in a form a machine reads, unless no calendar has it", async () => {
    const steps = [{ time: dayOf(1) }, { time: Number.MAX_SAFE_INTEGER }];
    const root = await show(depsOf(serverOf(steps)).deps);
    const times = [...root.querySelectorAll("time")].map((t) => t.getAttribute("datetime"));
    expect(times).toEqual([null, new Date(dayOf(1)).toISOString()]);
  });
});
