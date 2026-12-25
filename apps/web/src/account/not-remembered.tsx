/**
 * Says after unlocking that the device could not remember the account (session/device-memory.ts): its
 * storage is full, perhaps with another account whose Secret Key must not be replaced (P-12)
 */
import { Button, Icon, m } from "@kennwort/ui";
import { TriangleExclamationPoint } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";
import type { Session } from "../session/session.ts";

export const NotRemembered = (props: { session: Pick<Session, "opened" | "device"> }) => {
  const [read, setRead] = createSignal(false);
  return (
    <div role="status" aria-live="polite">
      <Show when={!read() && props.session.opened() && !props.session.device()}>
        <div class="fixed right-4 bottom-20 left-4 z-50 flex items-start gap-3 rounded-xl border border-warning bg-background p-3 text-[13px] shadow-lg md:right-auto md:left-1/2 md:w-96 md:-translate-x-1/2">
          <span class="text-warning">
            <Icon icon={TriangleExclamationPoint} size={18} />
          </span>
          <p class="flex-1 text-foreground">{m.unlock_not_remembered()}</p>
          <Button onClick={() => setRead(true)}>{m.notice_understood()}</Button>
        </div>
      </Show>
    </div>
  );
};
