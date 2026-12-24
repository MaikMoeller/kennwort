// A log of Weber Haustechnik for the tests of the page „Protokoll“ (#184), and a server that
// serves it honestly or, with `lie`, as an attacker would
import {
  AUDIT_GENESIS,
  type AuditEvent,
  type AuditFields,
  type AuditHead,
  type AuditSeen,
  chainAudit,
  encodeBytes,
  headOf,
  type MemberView,
  signAudit,
} from "@kennwort/core";
import { anna, jonas, max, sandra } from "@kennwort/core/testing";
import type { ExportFile } from "../export/export.ts";
import type { AuditPageDeps } from "./audit-page.tsx";

export const idOf = (byte: number) => encodeBytes(new Uint8Array(16).fill(byte));
export const ids = {
  jonas: encodeBytes(jonas.id),
  anna: encodeBytes(anna.id),
  max: encodeBytes(max.id),
  sandra: encodeBytes(sandra.id),
};
export const BUERO = idOf(0xb0);
const OFFICE = "Büro"; // i18n-ignore: a vault name a person chose
export const TECHNIK = idOf(0xb1);
const COMPANY = "weber";
/** Noon in the tests' time zone, one day after the other */
export const dayOf = (day: number) => new Date(2026, 11, day, 12).getTime();

export type Step = Partial<Pick<AuditFields, "actor" | "action" | "subject" | "time">> & {
  signedBy?: Uint8Array;
};
export const chainOf = (steps: readonly Step[]) => {
  const out: AuditEvent[] = [];
  for (const [seq, { signedBy, ...step }] of steps.entries()) {
    const fields = {
      companyId: COMPANY,
      seq,
      time: dayOf(1),
      actor: ids.jonas,
      action: "signed-in" as const,
      subject: "session",
      signature: new Uint8Array(),
      ...step,
    };
    const signature = signedBy ? signAudit(signedBy, fields as never) : fields.signature;
    out.push(chainAudit(out.at(-1)?.hash ?? AUDIT_GENESIS, { ...fields, signature }));
  }
  return out;
};

const view = (person: typeof jonas, over: Partial<MemberView>): MemberView => ({
  accountId: person.id,
  name: null,
  role: "member",
  status: "certified",
  previous: [],
  leftAt: null,
  ...over,
});
export const people: MemberView[] = [
  view(jonas, {
    name: "Jonas Weber",
    role: "owner",
    certificate: { edPublicKey: jonas.ed.publicKey, issuedAt: 1 } as NonNullable<
      MemberView["certificate"]
    >,
  }),
  view(anna, { name: "Anna Bauer" }),
  // Known, and without any name yet
  view(sandra, { name: null, status: "waiting" }),
  // Nobody signed Max's name: the server alone says so (#190)
  view(max, { unconfirmedName: "Max", status: "waiting" }),
];

type Lie = (page: AuditEvent[]) => AuditEvent[] | undefined;

export const serverOf = (steps: readonly Step[], options: { lie?: Lie; size?: number } = {}) => {
  const state = { events: chainOf(steps), requests: 0 };
  const size = options.size ?? 500;
  const lie = options.lie ?? ((page) => page);
  return {
    state,
    page: async (place: { before: number | "end" } | { from: number }) => {
      state.requests += 1;
      const { events } = state;
      if ("from" in place) return lie(events.filter((e) => e.seq >= place.from).slice(0, size));
      const { before } = place;
      return lie(events.filter((e) => before === "end" || e.seq < before).slice(-size));
    },
    append: (event: Omit<AuditFields, "seq" | "companyId" | "time">) => {
      const last = state.events.at(-1);
      state.events = [
        ...state.events,
        chainAudit(last?.hash ?? AUDIT_GENESIS, {
          ...event,
          companyId: COMPANY,
          time: dayOf(24),
          seq: state.events.length,
        }),
      ];
    },
  };
};

export const headAt = (events: readonly AuditEvent[], length = events.length) =>
  headOf({ events: events.slice(0, length), unchecked: [] }) as AuditHead;

/** The page's dependencies over such a server; what it saved and remembered stays readable */
export const depsOf = (server: ReturnType<typeof serverOf>, over: Partial<AuditPageDeps> = {}) => {
  const saved: ExportFile[] = [];
  const remembered: AuditSeen[] = [];
  const deps: AuditPageDeps = {
    allowed: () => true,
    open: async () => {},
    companyId: () => COMPANY,
    me: () => ids.jonas,
    people: () => people,
    vaults: () => [{ id: BUERO, name: OFFICE }],
    vaultName: (id) => (id === BUERO ? OFFICE : undefined),
    page: server.page,
    seen: () => undefined,
    remember: async (stretch, seen) => {
      const head = headOf(stretch);
      if (head && head.length > (deps.seen()?.length ?? 0))
        remembered.push({ ...head, accepted: seen?.accepted ?? 0 });
      return undefined;
    },
    reportMismatch: async () => undefined,
    accept: async () => ({ state: "failed" }),
    watchLock: () => () => false,
    sign: async (subject) => {
      const event = {
        companyId: COMPANY,
        actor: ids.jonas,
        action: "audit-export",
        subject,
      } as const;
      server.append({ ...event, signature: signAudit(jonas.ed.secretKey, event) });
      return true;
    },
    save: (file) => saved.push({ ...file, bytes: file.bytes.slice() }),
    now: () => dayOf(24),
    newId: () => idOf(7),
    ...over,
  };
  return { deps, saved, remembered };
};
