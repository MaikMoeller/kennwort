/**
 * Loading the entries takes seconds with thousands of them, in turns with the page (#293), and a
 * lock may come in between (P-03): the load asks before every record and then opens nothing more.
 */
import { constantTimeEqual, overwritten } from "@kennwort/crypto";
import type { OpenAccount } from "../session/open-account.ts";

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
