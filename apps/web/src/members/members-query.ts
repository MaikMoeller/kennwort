/**
 * How the members page loads its list and asks again (#325). Accepting an invitation makes the
 * account first and hands in its keys right after, without further news: until they are there the
 * list is asked for again, soon at first and then ever more rarely, so that a page left open does
 * not keep the server busy. An answer that fails takes nothing off the screen.
 */
import type { UpdateState } from "@kennwort/client/session/open-account.ts";
import type { QueryClient } from "@tanstack/solid-query";
import { queryKeys } from "../queries.ts";
import type { Opened } from "../session/session.ts";
import { type Loaded, loadMembers, type MembersDeps } from "./members.ts";
import type { Load } from "./members-load.tsx";

/** How soon the list is asked for again while an account in it has no keys yet; doubles each time */
export const KEYS_MS = 3_000;
export const KEYS_MAX_MS = 30_000;

type Answer = Exclude<Load, undefined>;

/** The checked list, once it loaded without a problem */
export const listOf = (loaded: Load | undefined) => (loaded?.ok ? loaded.value : undefined);

/** The new answer; the last good list, marked, when the server gave none */
const orKept = (loaded: Answer, last: Loaded | undefined): Answer =>
  last && loaded && !loaded.ok && loaded.error === "unreachable"
    ? { ok: true, value: { ...last, stale: true } }
    : loaded;

export const createMembersQuery = (
  client: QueryClient,
  api: () => MembersDeps,
  updateState: () => UpdateState,
) => {
  /** Whose keys are missing, and how often the list was asked for since */
  const waiting = { whose: "", times: 0 };
  const load = async (current: Opened | undefined): Promise<Answer> => {
    if (!current) return null;
    const loaded = orKept(
      await loadMembers(api(), current, updateState()),
      listOf(client.getQueryData<Load>(queryKeys.members)),
    );
    const whose = listOf(loaded)?.keyless.join() ?? "";
    waiting.times = whose === waiting.whose ? waiting.times + 1 : 0;
    waiting.whose = whose;
    return loaded;
  };
  return (current: Opened | undefined) => ({
    queryKey: queryKeys.members,
    queryFn: () => load(current),
    refetchInterval: (query: { state: { data?: Load | undefined } }) =>
      listOf(query.state.data)?.keyless.length
        ? Math.min(KEYS_MS * 2 ** waiting.times, KEYS_MAX_MS)
        : (false as const),
  });
};
