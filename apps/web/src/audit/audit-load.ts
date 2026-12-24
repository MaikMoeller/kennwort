/**
 * Loading the audit log for its page (#184, P-20): each page checked and joined with the people as
 * they are after it was fetched, and the whole compared with what this account saw before.
 */
import {
  type AuditFailure,
  type AuditKey,
  type AuditPartCheck,
  type AuditSeen,
  type AuditStretch,
  addNewer,
  addOlder,
  compareSeen,
  emptyStretch,
  encodeBytes,
  laterAuditSeen,
  type MemberView,
  sameAuditSeen,
} from "@kennwort/core";
import type { AuditLogDeps } from "./audit-log.ts";

export type Log = {
  stretch: AuditStretch;
  /** The server has nothing older */
  ended: boolean;
  /** The head this account saw before, and whether the log is loaded down to it */
  seen: AuditSeen | undefined;
  /** What this device knew before `seen` came from another one: the log must continue that too */
  before: AuditSeen | undefined;
  reached: boolean;
  /** Why the log does not continue that head; the chain is checked all the same */
  mismatch: AuditFailure | undefined;
  failed: boolean;
};

export const unloaded: Log = {
  stretch: emptyStretch,
  ended: false,
  seen: undefined,
  before: undefined,
  reached: false,
  mismatch: undefined,
  failed: false,
};

const sameKey = (a: Uint8Array, b: Uint8Array) => encodeBytes(a) === encodeBytes(b);

/**
 * The confirmed key of an account and since when it is the one: from the first of the certificates
 * that name it without another key in between (a new role or a new root certifies it again)
 */
const currentKeyOf = ({ certificate, previous = [], earlier = [] }: MemberView) => {
  if (!certificate) return undefined;
  const key = certificate.edPublicKey;
  const all = [...previous, ...earlier].toSorted((a, b) => b.issuedAt - a.issuedAt);
  const other = all.findIndex((c) => !sameKey(c.edPublicKey, key));
  const same = other === -1 ? all : all.slice(0, other);
  return { key, since: (same.at(-1) ?? certificate).issuedAt * 1000 };
};

/**
 * The keys of an account in the order they replaced each other: every certificate after a renewal
 * is issued later than the ones before (P-12), so a key's newest one gives its place. A key
 * certified under today's root comes last: whoever has a replaced root can date a certificate back
 * and would otherwise make it the older one. For someone who left it is only the server's word which
 * key was the last one, so there the dates alone count
 */
const historyOf = ({
  status,
  certificate,
  previous = [],
  earlier = [],
}: MemberView): AuditKey[] => {
  const served = certificate ? [certificate] : [];
  const all = [...previous, ...earlier, ...served].toSorted((a, b) => b.issuedAt - a.issuedAt);
  const newestFirst = status === "certified" ? [...served, ...all] : all;
  const keys = new Map(newestFirst.map((c) => [encodeBytes(c.edPublicKey), c.edPublicKey]));
  return [...keys.values()].toReversed().map((key) => {
    const since = newestFirst.filter((c) => sameKey(c.edPublicKey, key)).map((c) => c.issuedAt);
    return { key, since: Math.min(...since) * 1000 };
  });
};

/**
 * The keys that count for an account: those of its certificates, also under a replaced root. Worked
 * out once for each person, since the check asks for every line
 */
const checkOf = (companyId: string, people: readonly MemberView[]): AuditPartCheck => {
  const byId = new Map(
    people.map((person) => {
      const history = historyOf(person);
      const keys = history.map(({ key }) => key);
      return [encodeBytes(person.accountId), { keys, history, current: currentKeyOf(person) }];
    }),
  );
  return {
    companyId,
    publicKeysOf: (actor) => byId.get(actor)?.keys ?? [],
    currentOf: (actor) => byId.get(actor)?.current,
    historyOf: (actor) => byId.get(actor)?.history ?? [],
  };
};

const checkNow = (deps: AuditLogDeps) => {
  const companyId = deps.companyId();
  return companyId === undefined ? undefined : checkOf(companyId, deps.people());
};

/** A head counts beside another one unless a person accepted a log in between */
export const besides = (before: AuditSeen | undefined, seen: AuditSeen | undefined) =>
  before?.accepted === seen?.accepted ? before : undefined;

/** The log with its comparison to the head seen before */
export const compared = (log: Log): Log => {
  const own = compareSeen(log.stretch, log.before);
  const seen = own.problem ? log.before : log.seen;
  const { reached, problem } = compareSeen(log.stretch, seen);
  return { ...log, seen, reached: own.reached && reached, mismatch: problem };
};

/**
 * The newest page with the head to compare it with. The head is read before the page: what another
 * device remembers after it may name events the page lacks. The people come after the page, since a
 * key in it may be newer than theirs; if loading them brings a newer head, page and people are
 * loaded once more, or a log cut before that head would go unnoticed on this visit. The merge kept the
 * longer head only, so the log is compared with the one from before it as well
 */
const newestPage = async (deps: AuditLogDeps, log: Log) => {
  // A load that failed before may have merged another head already
  const failedWith = (seen: AuditSeen | undefined) =>
    sameAuditSeen(log.seen, seen) ? undefined : log.seen;
  const load = async (seen: AuditSeen | undefined) => {
    const page = await deps.page({ before: "end" });
    await deps.open();
    return { page, seen, before: besides(log.before ?? failedWith(seen), seen) };
  };
  const seen = laterAuditSeen(deps.seen(), log.seen);
  const first = await load(seen);
  const now = laterAuditSeen(deps.seen(), seen);
  if (!first.page || sameAuditSeen(now, seen)) return first;
  const again = await load(now);
  return { ...again, before: again.before ?? besides(seen, now) };
};

/** The log with the page before its oldest event; the newest page if there is none yet */
export const loadOlder = async (deps: AuditLogDeps, log: Log): Promise<Log> => {
  const oldest = log.stretch.events[0];
  const { page, seen, before } = oldest
    ? { ...log, page: await deps.page({ before: oldest.seq }) }
    : await newestPage(deps, log);
  const check = checkNow(deps);
  if (!page || !check) return { ...log, seen, before, failed: true };
  const stretch = addOlder(log.stretch, page, check);
  const nothingNew = stretch.events.length === log.stretch.events.length;
  return compared({
    ...log,
    stretch,
    seen,
    before,
    ended: nothingNew || stretch.events[0]?.seq === 0,
  });
};

/**
 * The log from its newest event anew, against what another device saved meanwhile: down to that
 * place, or to the first event if something does not fit. A page that fails leaves the rest to the
 * person
 */
export const loadAnew = (
  deps: AuditLogDeps,
  seen: AuditSeen | undefined,
  before?: AuditSeen,
): Promise<Log> => {
  const down = async (from: Log): Promise<Log> => {
    const log = await loadOlder(deps, from);
    return log.failed || log.ended || (log.reached && !log.mismatch) ? log : down(log);
  };
  return down({ ...unloaded, seen, before });
};

/**
 * The log with everything after its newest event, page after page until none is new; undefined if
 * one does not load, which is no word on whether there is more
 */
export const withNewest = async (
  deps: AuditLogDeps,
  stretch: AuditStretch,
): Promise<AuditStretch | undefined> => {
  const last = stretch.events.at(-1)?.seq ?? -1;
  const page = await deps.page({ from: last + 1 });
  if (!page?.some((event) => event.seq > last)) return page && stretch;
  // A colleague may have renewed the keys while the page was open
  await deps.open();
  const check = checkNow(deps);
  return check ? withNewest(deps, addNewer(stretch, page, check)) : undefined;
};
