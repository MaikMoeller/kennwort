/**
 * What the account on screen is in its company, as the vaults' load checked it (#179): an owner,
 * who gets the first steps on an empty list, or someone who accepted an invitation and has no
 * certificate yet (P-08). Without one the account can sign no vault, not even its personal one
 * (P-05), so the list says who has to confirm it and asks again until that happened.
 */
import { encodeBytes, type MemberView } from "@kennwort/core";
import { createEffect, createMemo } from "solid-js";
import type { VaultStore } from "../vaults/vault-store.ts";
import { personLabel } from "./person-name.ts";

/**
 * Who has to confirm the account: the name the members list has for whoever invited it, as the
 * company's root signed it, else the server's word marked as unconfirmed (#190). Who invited comes
 * from the server and is a label, never a claim of trust (P-08).
 */
export type Waiting = { name: string | undefined };

/** How often a waiting account asks whether it is confirmed; no notification tells it (P-24) */
export const CONFIRM_POLL_MS = 10_000;

const find = (people: readonly MemberView[], accountId: Uint8Array | null | undefined) => {
  const id = accountId ? encodeBytes(accountId) : undefined;
  return people.find((person) => encodeBytes(person.accountId) === id);
};

/** Set while the account has no certificate yet; only whoever made its invitation can confirm it */
export const waitingOf = (
  people: readonly MemberView[],
  accountId: Uint8Array,
): Waiting | undefined => {
  const me = find(people, accountId);
  if (me?.status !== "waiting") return undefined;
  const inviter = find(people, me.invitedBy);
  return { name: inviter?.leftAt == null ? personLabel(inviter) : undefined };
};

/** An owner the pinned root confirms: the server's word for the role alone does not count */
export const isOwner = (people: readonly MemberView[], accountId: Uint8Array) => {
  const me = find(people, accountId);
  return me?.status === "certified" && me.role === "owner";
};

/**
 * The account's own status from every load of the vaults. While it waits, the vaults load anew
 * every ten seconds, not while the tab is hidden and at once when it is back: the load that finds
 * the certificate makes the personal vault, and the notice goes without a reload of the page. A
 * load that failed says nothing, so the last answer stays.
 * The first steps are for an owner, and only once the entries loaded: an empty list before that
 * says nothing about the company.
 */
export const createOwnStatus = (
  store: { shown: VaultStore["shown"]; reload: () => unknown },
  accountId: () => Uint8Array | undefined,
  entriesLoaded: () => boolean,
) => {
  const people = () => {
    const shown = store.shown();
    return shown.state === "ready" ? shown.people : undefined;
  };
  const waiting = createMemo<Waiting | undefined>((previous) => {
    const [loaded, id] = [people(), accountId()];
    return loaded && id ? waitingOf(loaded, id) : previous;
  });
  /** The own row of the people as last loaded, and the name it has there (#178) */
  const me = createMemo<MemberView | undefined>((previous) => {
    const [loaded, id] = [people(), accountId()];
    return loaded && id ? find(loaded, id) : previous;
  });
  const name = () => personLabel(me());
  const firstSteps = () => {
    const id = accountId();
    return entriesLoaded() && id !== undefined && isOwner(people() ?? [], id);
  };
  createEffect(
    () => waiting() !== undefined,
    (isWaiting) => {
      if (!isWaiting) return;
      const ask = () => {
        if (!document.hidden) void store.reload();
      };
      const timer = setInterval(ask, CONFIRM_POLL_MS);
      document.addEventListener("visibilitychange", ask);
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", ask);
      };
    },
  );
  return { waiting, firstSteps, people, me, name };
};
