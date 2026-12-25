/** What a save has to say once its form is gone: above the page, until the person has read it */
import { Button, Icon, m } from "@kennwort/ui";
import { TriangleExclamationPoint } from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export const SaveNotice = (props: {
  shown: boolean;
  onClose: () => void;
  children: JSX.Element;
}) => (
  <div role="status" aria-live="polite">
    <Show when={props.shown}>
      <div class="fixed right-4 bottom-20 left-4 z-50 flex items-start gap-3 rounded-xl border border-warning bg-background p-3 text-[13px] shadow-lg md:right-auto md:left-1/2 md:w-96 md:-translate-x-1/2">
        <span class="text-warning">
          <Icon icon={TriangleExclamationPoint} size={18} />
        </span>
        <div class="max-h-[50vh] min-w-0 flex-1 overflow-y-auto text-foreground">
          {props.children}
        </div>
        <Button onClick={() => props.onClose()}>{m.notice_understood()}</Button>
      </div>
    </Show>
  </div>
);
