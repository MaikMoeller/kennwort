/**
 * The leak check while the account is open (K-603, P-23): the state the security page shows, and
 * a run over the entries it is given. The ranges stay in the check's memory (packages/core,
 * createLeakCheck) and go with the account when it locks; while the check is off nothing is asked.
 * A run that a newer one overtook leaves the state to the newer one and sends no further batch.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { LeakCheck, LeakCounts, LeakError } from "@kennwort/core";
import { createSignal } from "solid-js";
import { type LeakedEntries, leakedByEntry, passwordsToCheck } from "./overview.ts";

export type LeakState =
  | { kind: "off" }
  /** With what the last check found of the passwords still in use, so the list keeps them (#273) */
  | { kind: "checking"; leaked: LeakedEntries | undefined }
  | { kind: "done"; leaked: LeakedEntries }
  | { kind: "failed"; error: Exclude<LeakError, "off"> };

/** What a check found: the one that is done, or the last one while a new one runs */
export const foundBy = (state: LeakState) =>
  state.kind === "done" || state.kind === "checking" ? state.leaked : undefined;

export const createLeaks = (check: LeakCheck) => {
  const [state, setState] = createSignal<LeakState>({ kind: "off" });
  let latest = 0;
  /** What the last answer said, by password: a changed password takes no finding along */
  const last: { counts?: LeakCounts | undefined } = {};
  const refresh = async (entries: readonly ShownEntry[], enabled: boolean) => {
    const run = ++latest;
    // Written only after this point: refresh may be called from an effect's apply
    await Promise.resolve();
    if (run !== latest) return;
    if (!enabled) {
      last.counts = undefined;
      return setState({ kind: "off" });
    }
    setState({ kind: "checking", leaked: last.counts && leakedByEntry(entries, last.counts) });
    // A newer run (the switch turned off, other entries) stops this one before its next batch
    const result = await check.check(passwordsToCheck(entries), () => run === latest);
    if (run !== latest) return;
    last.counts = result.ok ? result.value : undefined;
    if (result.ok) setState({ kind: "done", leaked: leakedByEntry(entries, result.value) });
    else
      setState(result.error === "off" ? { kind: "off" } : { kind: "failed", error: result.error });
  };
  return { state, refresh };
};

export type Leaks = ReturnType<typeof createLeaks>;
