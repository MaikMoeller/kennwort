/**
 * The bundles this account knows of others (docs/sicherheitsdesign.md P-07, P-08): each account's
 * newest, by fingerprint, and which accounts ever had another one before (`rekeyed`). An invitation
 * or a first comparison (P-25) confirms an account's first keys only: later ones come with a
 * certificate or as renewed ones (P-12), and whoever kept a replaced root could have put them there
 * (#247). The IDs only grow, so two devices' states merge as their union.
 */
import { constantTimeEqual } from "@kennwort/crypto";

type Known = {
  bundles: Record<string, Uint8Array>;
  certificates: Record<string, number>;
  rekeyed: string[];
};

const union = (some: readonly string[], more: readonly string[]) =>
  [...new Set([...some, ...more])].sort();

/** Whether these can be the account's first keys: it is known with no other ones, now or before */
export const isFirstBundle = (
  state: Pick<Known, "bundles" | "rekeyed">,
  id: string,
  fingerprint: Uint8Array,
) => {
  const known = state.bundles[id];
  return !state.rekeyed.includes(id) && (!known || constantTimeEqual(known, fingerprint));
};

/** The state with this bundle for the account; another one known before stays noted for good */
export const knowBundle = <S extends Known>(state: S, id: string, fingerprint: Uint8Array): S => {
  const known = state.bundles[id];
  const isOther = known !== undefined && !constantTimeEqual(known, fingerprint);
  return {
    ...state,
    bundles: { ...state.bundles, [id]: fingerprint },
    rekeyed: isOther ? union(state.rekeyed, [id]) : state.rekeyed,
  };
};

/**
 * Each account's bundle from either side. Another bundle for a known account counts only from the
 * side that saw a newer certificate for it: the account renewed its keys (P-12); with none newer
 * it is an attack (P-07). Except where both count as seen just before a change of the root
 * (capAtRootChange): which came last is not known any more, and the next certificate decides
 */
export const mergeBundles = (
  mine: Known,
  theirs: Known,
  retired: readonly { until: number }[],
): Pick<Known, "bundles" | "rekeyed"> | undefined => {
  const bundles = { ...theirs.bundles, ...mine.bundles };
  const others: string[] = [];
  for (const [id, fingerprint] of Object.entries(theirs.bundles)) {
    const known = mine.bundles[id];
    if (!known || constantTimeEqual(known, fingerprint)) continue;
    const mineAt = mine.certificates[id] ?? 0;
    const theirsAt = theirs.certificates[id] ?? 0;
    if (theirsAt === mineAt && !retired.some((root) => root.until - 1 === mineAt)) return undefined;
    if (theirsAt > mineAt) bundles[id] = fingerprint;
    others.push(id);
  }
  return { bundles, rekeyed: union([...mine.rekeyed, ...theirs.rekeyed], others) };
};
