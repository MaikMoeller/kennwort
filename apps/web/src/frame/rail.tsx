/**
 * The rail on the desktop: the sections and the notifications as icons with their short names
 * below, as in the phone's tab bar (#272); at the bottom „Sperren“ (Strg/Cmd+L) and the account,
 * which stay when a low window scrolls the rest; before that the items move closer together. As wide as the longest name needs. Tooltips only
 * for what the names do not say. No logo: a lock up top read as a second lock button.
 */
import { cn, Icon, m, Tooltip } from "@kennwort/ui";
import { Lock, User } from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, onSettled } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { Link } from "./link.tsx";
import { isSection, sections } from "./sections.ts";

// The 11 px of the tab bar in rem, so that the names follow the browser's font size
const itemClass =
  "relative grid justify-items-center gap-0.5 rounded-lg px-1 py-1.5 text-[0.6875rem] leading-normal whitespace-nowrap [@media(height<32rem)]:py-0.5";

/** An item of the rail that leads somewhere or does something; the bell looks the same */
export const railItemClass = (current: boolean) =>
  cn(
    itemClass,
    "transition-colors",
    current
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-foreground",
  );

/** Strg+L or Cmd+L locks from anywhere in the app, as the tooltip says */
export const isLockKey = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === "l";

/**
 * `bell`: the notifications (K-602), where the app has an account open; `account`: whose account it
 * is, as the members list names them (#178)
 */
export const Rail = (props: {
  nav: Navigation;
  onLock: () => void;
  bell?: (() => JSX.Element) | undefined;
  account?: string | undefined;
}) => {
  const account = () =>
    props.account === undefined ? m.nav_own_account() : m.nav_account({ name: props.account });
  const onKey = (event: KeyboardEvent) => {
    if (!isLockKey(event)) return;
    event.preventDefault();
    props.onLock();
  };
  onSettled(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <nav
      aria-label={m.nav_main()}
      class="hidden shrink-0 flex-col border-r border-border bg-muted py-2 md:flex"
    >
      <div class="scroll-hint grid min-h-0 flex-1 content-start gap-1 overflow-y-auto p-1 [scrollbar-width:none] [@media(height<32rem)]:gap-0">
        <For each={sections}>
          {(section) => (
            <Link
              nav={props.nav}
              href={section.href}
              label={section.label()}
              current={isSection(props.nav.route(), section.page)}
              class={railItemClass(isSection(props.nav.route(), section.page))}
            >
              <Icon icon={section.icon} size={18} />
              <span>{(section.short ?? section.label)()}</span>
            </Link>
          )}
        </For>
        {props.bell?.()}
      </div>
      <div class="grid gap-1 border-t border-border p-1 [@media(height<32rem)]:gap-0">
        <Tooltip text={m.lock_shortcut()}>
          {(trigger) => (
            <button
              type="button"
              {...trigger}
              // aria-keyshortcuts says it already; the tooltip only shows it
              aria-describedby={undefined}
              aria-keyshortcuts="Control+L Meta+L"
              class={railItemClass(false)}
              onClick={() => props.onLock()}
            >
              <Icon icon={Lock} size={18} />
              <span>{m.lock()}</span>
            </button>
          )}
        </Tooltip>
        <Tooltip text={account()}>
          {(trigger) => (
            <span
              {...trigger}
              // The label is the accessible name already; the tooltip only shows it
              aria-describedby={undefined}
              tabindex={0}
              class={cn(itemClass, "text-muted-foreground")}
              role="img"
              aria-label={account()}
            >
              <Icon icon={User} size={18} />
              <span>{m.nav_account_short()}</span>
            </span>
          )}
        </Tooltip>
      </div>
    </nav>
  );
};
