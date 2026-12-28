/**
 * The inline menu (K-403, DESIGN.md Inline-Menü): an extension page framed under a login field by
 * the content script. Head with logo and host, the entries for the frame's exact host as buttons
 * (↑↓, Enter, Esc), a footer with the keys. It opens the account the popup unlocked, never moves
 * the lock time (popup-account.ts, movesLock), and loads the entries itself; they stay in this
 * frame, which the page cannot read.
 *
 * A fill starts only with a click or Enter on an entry: the browser must deliver the event
 * (`isTrusted`), and the menu must have been visible, uncovered and opaque for a while
 * (visibility.ts). Then the service worker checks the frame and its address again and hands the
 * login to the content script of that frame alone (fill/broker.ts). The list itself, with the
 * one-time codes (#183), is menu-entries.tsx.
 */

import { Button, Icon, m } from "@kennwort/ui";
import { Lock } from "@kennwort/ui/icons";
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import type { PopupAccount } from "../account/popup-account.ts";
import type { MenuAnswer } from "../fill/messages.ts";
import { HostEnd } from "../page/host-end.tsx";
import { Entries, type MenuBridge, type MenuNote } from "./menu-entries.tsx";
import { ARM_AFTER_MS, createVisibilityGuard, watchVisibility } from "./visibility.ts";

export type { MenuBridge } from "./menu-entries.tsx";

const entryButtons = (root: HTMLElement | undefined) =>
  Array.from(root?.querySelectorAll<HTMLButtonElement>("button[data-entry]") ?? []);

/** ↑↓ move between the entries, Esc closes the menu and hands the keyboard back to the field */
const onKeys =
  (root: () => HTMLElement | undefined, close: () => void) => (event: KeyboardEvent) => {
    if (event.key === "Escape") return close();
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = entryButtons(root());
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? at + 1 : at - 1;
    event.preventDefault();
    buttons[(next + buttons.length) % buttons.length]?.focus();
  };

export const InlineMenu = (props: { account: PopupAccount; bridge: MenuBridge }) => {
  const [page, setPage] = createSignal<MenuAnswer>();
  const [armed, setArmed] = createSignal(false);
  const [note, setNote] = createSignal<MenuNote>();
  const guard = createVisibilityGuard();
  let root: HTMLElement | undefined;
  const close = () => void props.bridge.request({ type: "menu-close", nonce: props.bridge.nonce });

  onSettled(() => {
    void props.account.restore();
    void props.bridge
      .request({ type: "menu-page", nonce: props.bridge.nonce })
      .then((answer) => setPage(answer ?? { ok: false, error: "not-delivered" }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    const stop = root
      ? watchVisibility(
          root,
          guard,
          (visible) => {
            if (visible === shown) return;
            shown = visible;
            clearTimeout(timer);
            setArmed(false);
            // Shows in the page (data-armed) when the menu takes clicks; the guard decides
            if (visible)
              timer = setTimeout(() => setArmed(guard.armed(props.bridge.now())), ARM_AFTER_MS);
          },
          props.bridge.Observer,
        )
      : () => {};
    const size = () => {
      const height = Math.ceil(root?.getBoundingClientRect().height ?? 0);
      if (height > 0)
        void props.bridge.request({ type: "menu-size", nonce: props.bridge.nonce, height });
    };
    const resizes = globalThis.ResizeObserver ? new ResizeObserver(size) : undefined;
    if (root) resizes?.observe(root);
    // The content script moves the keyboard here on ↓ in the field
    const focusFirst = () => entryButtons(root)[0]?.focus();
    window.addEventListener("focus", focusFirst);
    return () => {
      stop();
      clearTimeout(timer);
      resizes?.disconnect();
      window.removeEventListener("focus", focusFirst);
    };
  });

  const host = () => {
    const answer = page();
    return answer?.ok ? answer.host : undefined;
  };
  /** Under a field for a one-time code the menu offers codes, under any other the logins */
  const field = () => {
    const answer = page();
    return answer?.ok && answer.field === "code" ? "code" : "login";
  };

  return (
    <main
      ref={(el) => {
        root = el;
      }}
      aria-label={m.inline_menu_frame()}
      data-armed={armed() ? "true" : "false"}
      class="flex flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground"
      onKeyDown={onKeys(() => root, close)}
    >
      <header class="flex items-center gap-2 border-b border-border px-3 py-2">
        <span class="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground">
          <Icon icon={Lock} size={12} />
        </span>
        <span translate="no" class="text-[13px] font-semibold">
          {m.app_name()}
        </span>
        <HostEnd host={host()} />
      </header>
      <Show when={!props.bridge.verifiable}>
        <p class="px-3 pt-2 text-xs text-warning">{m.inline_menu_unverified()}</p>
      </Show>
      <Show when={note()}>
        {(said) => (
          <p
            role={said().tone}
            class={["px-3 pt-2 text-xs", said().tone === "alert" ? "text-danger" : "text-success"]}
          >
            {said().text}
          </p>
        )}
      </Show>
      <Switch>
        <Match when={page() !== undefined && !page()?.ok}>
          <p class="px-3 py-2 text-xs text-muted-foreground">{m.inline_menu_foreign()}</p>
        </Match>
        <Match
          when={
            page()?.ok &&
            (props.account.phase() === "locked" || props.account.phase() === "connect")
          }
        >
          <div class="grid gap-2 px-3 py-2">
            <p class="text-[13px] font-medium">
              {props.account.phase() === "locked" ? m.unlock_title() : m.popup_connect_title()}
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void props.bridge.request({ type: "menu-unlock" })}
            >
              {m.inline_menu_unlock()}
            </Button>
          </div>
        </Match>
        <Match when={props.account.phase() === "open" && host()}>
          {(exact) => (
            <Entries
              account={props.account}
              host={exact()}
              field={field()}
              bridge={props.bridge}
              guard={guard}
              onNote={setNote}
            />
          )}
        </Match>
        <Match when={true}>
          <p role="status" class="px-3 py-2 text-xs text-muted-foreground">
            {m.popup_loading()}
          </p>
        </Match>
      </Switch>
      <footer class="border-t border-border bg-muted px-3 py-1.5 text-[11px] text-muted-foreground">
        {m.inline_menu_keys()}
      </footer>
    </main>
  );
};
