/**
 * Short messages in a polite live region (DESIGN.md): each disappears after a while, but not while
 * the mouse was moved into the region or the focus is in it, so nobody loses a message they are
 * reading. One that offers an action, such as undoing, stays longer. Coming up under a resting
 * mouse does not count: it would cover what is there for good. A button that takes its message away
 * gives the focus back to where it came from.
 */
import { X } from "lucide";
import { createSignal, For, Show } from "solid-js";
import { cn } from "../lib/cn.ts";
import { m } from "../paraglide/messages.js";
import { Button, IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";

/** What a message offers to do about it; it can be done once and takes the message away */
export type ToastAction = { label: string; run: () => void };

export type Toast = {
  id: number;
  text: string;
  tone?: "neutral" | "success" | "danger";
  /** What it is about, where a newer message makes it out of date, such as "copy" (#325) */
  topic?: string | undefined;
  action?: ToastAction | undefined;
};

export const TOAST_MS = 5000;
/** Long enough to read it, decide and get to its button, with the keyboard too */
export const TOAST_ACTION_MS = 12_000;

export const createToasts = (schedule: typeof setTimeout = setTimeout) => {
  const [toasts, setToasts] = createSignal<Toast[]>([]);
  let next = 0;
  let held = false;
  const dismiss = (id: number) => {
    // The focus or the mouse that held it goes with it, without an event that says so
    held = false;
    setToasts((list) => list.filter((toast) => toast.id !== id));
  };
  const expire = (id: number, after: number) => {
    if (held) schedule(() => expire(id, after), after);
    else dismiss(id);
  };
  const once = (id: number, action: ToastAction): ToastAction => {
    const used = { yet: false };
    const run = () => {
      if (used.yet) return;
      used.yet = true;
      dismiss(id);
      action.run();
    };
    return { label: action.label, run };
  };
  return {
    toasts,
    dismiss,
    /** With a topic, the message takes the place of the last one about it */
    show: (text: string, tone: Toast["tone"] = "neutral", topic?: string, action?: ToastAction) => {
      const id = next++;
      setToasts((list) => [
        ...list.filter((toast) => topic === undefined || toast.topic !== topic),
        { id, text, tone, topic, action: action && once(id, action) },
      ]);
      const after = action ? TOAST_ACTION_MS : TOAST_MS;
      schedule(() => expire(id, after), after);
      return id;
    },
    /** While true, nothing expires; expiry is tried again a full interval later */
    hold: (value: boolean) => {
      held = value;
    },
  };
};

export type Toasts = ReturnType<typeof createToasts>;

export const Toaster = (props: { toasts: Toasts }) => {
  const came: { from?: HTMLElement } = {};
  const giveBack = (button: HTMLElement) => {
    if (document.activeElement !== button) return;
    const back = came.from?.isConnected ? came.from : document.querySelector("main");
    back?.focus({ preventScroll: true });
  };
  return (
    <section
      aria-label={m.ui_notifications()}
      class="pointer-events-none fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 grid gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-80"
      onPointerMove={() => {
        if (matchMedia("(any-hover: hover)").matches) props.toasts.hold(true);
      }}
      onPointerLeave={() => props.toasts.hold(false)}
      onFocusIn={(event) => {
        props.toasts.hold(true);
        const before = event.relatedTarget;
        if (before instanceof HTMLElement && !event.currentTarget.contains(before))
          came.from = before;
      }}
      onFocusOut={() => props.toasts.hold(false)}
    >
      <div role="status" aria-live="polite" class="grid gap-2">
        <For each={props.toasts.toasts()}>
          {(toast) => (
            <div
              role={toast.tone === "danger" ? "alert" : undefined}
              class={cn(
                "pointer-events-auto flex items-start gap-2 rounded-xl border border-border bg-background p-3 text-[13px] shadow-lg",
                toast.tone === "success" && "border-success/40",
                toast.tone === "danger" && "border-danger/40",
              )}
            >
              <p class="flex-1 text-foreground">{toast.text}</p>
              <Show when={toast.action}>
                {(action) => (
                  <Button
                    size="sm"
                    class="h-11 md:h-7"
                    onClick={(event) => {
                      giveBack(event.currentTarget);
                      action().run();
                    }}
                  >
                    {action().label}
                  </Button>
                )}
              </Show>
              <IconButton
                label={m.ui_close()}
                onClick={(event) => {
                  giveBack(event.currentTarget);
                  props.toasts.dismiss(toast.id);
                }}
              >
                <Icon icon={X} />
              </IconButton>
            </div>
          )}
        </For>
      </div>
    </section>
  );
};
