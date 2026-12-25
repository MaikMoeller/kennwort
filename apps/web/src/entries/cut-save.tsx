/**
 * A save the lock cut short (P-03): the editor that would say so is gone with the lock, so the app
 * says it after unlocking, to the same account only. Which entry it was is kept nowhere.
 */
import { m } from "@kennwort/ui";
import { lockTold } from "../files/lock-told.ts";
import type { Session } from "../session/session.ts";
import { SaveNotice } from "./save-notice.tsx";

export const createCutSave = (session: Pick<Session, "opened" | "lockAfter" | "cutShort">) => {
  const told = lockTold(session);
  return {
    /** Hands a save's answer on, and keeps that the lock ended it */
    watch: async <T extends { ok: true } | { ok: false; error: string }>(saving: Promise<T>) => {
      const saved = await saving;
      if (!saved.ok && saved.error === "locked") told.keep({ kind: "save", finished: 0, total: 1 });
      return saved;
    },
    notice: () => (
      <SaveNotice shown={told.cut("save") !== undefined} onClose={() => told.clear()}>
        <p>{m.save_cut_by_lock()}</p>
      </SaveNotice>
    ),
  };
};
