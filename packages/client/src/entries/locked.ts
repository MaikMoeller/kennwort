/**
 * Loading the entries takes seconds with thousands of them, in turns with the page (#293), and a
 * lock may come in between (P-03): the load asks before every record and then opens nothing more.
 */
import { constantTimeEqual, overwritten } from "@kennwort/crypto";
import { getOwner, onCleanup } from "solid-js";
import type { OpenAccount, Opened } from "../session/open-account.ts";

/**
 * Whether the account open now is no longer the one on screen: locked, signed out, unlocked anew
 * (the lock overwrote this one's key) or another company's account
 */
export const lockedSince = (session: Pick<OpenAccount, "opened">) => {
  const began = session.opened();
  return () => {
    const now = session.opened();
    if (!began || !now || overwritten(began.accountKey)) return true;
    return !constantTimeEqual(now.accountId, began.accountId);
  };
};

/**
 * The account a store works for. Work of several steps asks for the account anew at each one; after
 * a lock it gets none, whoever unlocked meanwhile, and so begins no further write (P-03). `hold`
 * takes the account open at a load: the first one's, and later only the same with renewed keys
 * (P-12), as long as the page the store was made for is there
 */
export const ownAccount = (session: Pick<OpenAccount, "opened">) => {
  const own: { account?: Pick<Opened, "accountId" | "accountKey">; over?: true } = {};
  if (getOwner())
    onCleanup(() => {
      own.over = true;
    });
  const now = () => {
    const opened = session.opened();
    // Right after the lock the signal still gives the account, its key is overwritten already
    return opened && !overwritten(opened.accountKey) ? opened : undefined;
  };
  return {
    hold: () => {
      const opened = now();
      if (!opened || own.over) return;
      if (!own.account || constantTimeEqual(own.account.accountId, opened.accountId))
        own.account = { accountId: opened.accountId, accountKey: opened.accountKey };
    },
    opened: () => {
      const opened = now();
      return opened?.accountKey === own.account?.accountKey ? opened : undefined;
    },
  };
};
