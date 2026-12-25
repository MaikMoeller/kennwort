/**
 * A save the lock cut short (P-03): the editor that would say so is gone with the lock, so the app
 * says it after unlocking, to the same account only. Which entry it was is kept nowhere.
 */
import { Button, Icon, m } from "@kennwort/ui";
import { TriangleExclamationPoint } from "@kennwort/ui/icons";
import { Show } from "solid-js";
import { lockTold } from "../files/lock-told.ts";
import type { Session } from "../session/session.ts";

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
      <div role="status" aria-live="polite">
        <Show when={told.cut("save")}>
          <div class="fixed right-4 bottom-20 left-4 z-50 flex items-start gap-3 rounded-xl border border-warning bg-background p-3 text-[13px] shadow-lg md:right-auto md:left-1/2 md:w-96 md:-translate-x-1/2">
            <span class="text-warning">
              <Icon icon={TriangleExclamationPoint} size={18} />
            </span>
            <p class="flex-1 text-foreground">{m.save_cut_by_lock()}</p>
            <Button onClick={() => told.clear()}>{m.notice_understood()}</Button>
          </div>
        </Show>
      </div>
    ),
  };
};
