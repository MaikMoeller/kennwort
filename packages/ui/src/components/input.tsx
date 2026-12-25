/** Text fields with a visible label (DESIGN.md), and the search with magnifier and shortcut */

import type { JSX } from "@solidjs/web";
import { Eye, EyeOff, Search } from "lucide";
import { createEffect, createSignal, createUniqueId, flush, omit, onSettled, Show } from "solid-js";
import { m } from "../paraglide/messages.js";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";

const fieldClass =
  "h-11 w-full rounded-lg border border-border bg-background px-2.5 text-base placeholder:text-muted-foreground disabled:opacity-50 md:h-8 md:text-[13px]";

/**
 * For a field that holds a key, a code or a link as it is: no spell check (some browsers ask a
 * service on the net), no capital first letter, no autocorrect. Strings, because Solid 2 leaves an
 * attribute out for `false`. Spread it on the field: `<Input {...verbatim} … />`
 */
export const verbatim = { spellcheck: "false", autocapitalize: "off", autocorrect: "off" } as const;

export type InputProps = JSX.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string | undefined;
  /**
   * What is wrong with this field, under it (#326). Set it when the form is sent, not while someone
   * types: the cursor goes to the field each time an error comes
   */
  error?: string | undefined;
  /** A button beside the field, such as the one that reveals it */
  side?: JSX.Element;
};

export const Input = (props: InputProps) => {
  const id = createUniqueId();
  const describedBy = () =>
    [props.hint && `${id}-hint`, props.error && `${id}-error`].filter(Boolean).join(" ");
  createEffect(
    () => props.error,
    (error) => {
      if (error) document.getElementById(id)?.focus();
    },
  );
  return (
    <div class="grid gap-1.5">
      <label for={id} class="text-xs font-medium">
        {props.label}
      </label>
      <div class="flex items-center gap-1">
        <input
          id={id}
          {...omit(props, "label", "hint", "error", "side", "class")}
          aria-invalid={props.error ? "true" : undefined}
          aria-describedby={describedBy() || undefined}
          class={[fieldClass, props.error && "border-danger", props.class]}
        />
        {props.side}
      </div>
      <Show when={props.hint}>
        <p id={`${id}-hint`} class="text-xs text-muted-foreground">
          {props.hint}
        </p>
      </Show>
      <Show when={props.error}>
        <p id={`${id}-error`} role="alert" class="text-[13px] text-danger">
          {props.error}
        </p>
      </Show>
    </div>
  );
};

/**
 * A passphrase to type (#326): hidden until someone reveals it, and hidden again as soon as the
 * form is sent, before anything else sees the form. It stays the same field with the same
 * `autocomplete`, so password managers fill and save it either way; `verbatim` keeps a revealed
 * passphrase from the browser's spell check, which may ask a service on the net
 */
export const PassphraseInput = (props: Omit<InputProps, "type" | "side">) => {
  const [revealed, setRevealed] = createSignal(false);
  const here: { button?: HTMLButtonElement } = {};
  const hide = () => {
    setRevealed(false);
    flush();
  };
  onSettled(() => {
    const form = here.button?.form;
    form?.addEventListener("submit", hide, { capture: true });
    return () => form?.removeEventListener("submit", hide, { capture: true });
  });
  return (
    <Input
      {...verbatim}
      {...props}
      type={revealed() ? "text" : "password"}
      side={
        <Button
          ref={(element) => {
            here.button = element;
          }}
          variant="ghost"
          size="icon"
          class="size-11 shrink-0 md:size-8"
          aria-pressed={revealed() ? "true" : "false"}
          onClick={() => setRevealed(!revealed())}
        >
          <Icon icon={revealed() ? EyeOff : Eye} />
          <span class="sr-only">
            {revealed()
              ? m.field_hide({ field: props.label })
              : m.field_reveal({ field: props.label })}
          </span>
        </Button>
      }
    />
  );
};

export type TextAreaProps = JSX.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string };

/** Long text (a note, an address, a key) with a visible label, like Input */
export const TextArea = (props: TextAreaProps) => {
  const id = createUniqueId();
  return (
    <div class="grid gap-1.5">
      <label for={id} class="text-xs font-medium">
        {props.label}
      </label>
      <textarea
        id={id}
        rows={4}
        {...omit(props, "label", "class")}
        class={[fieldClass, "h-auto min-h-20 py-1.5", props.class]}
      />
    </div>
  );
};

/** Typing the shortcut anywhere outside a field focuses the search, as "/" does in the list */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export const SearchInput = (props: Omit<InputProps, "hint" | "type"> & { shortcut?: string }) => {
  const id = createUniqueId();
  let input: HTMLInputElement | undefined;
  const onKey = (event: KeyboardEvent) => {
    if (!props.shortcut || event.key !== props.shortcut || isTyping(event.target)) return;
    event.preventDefault();
    input?.focus();
  };
  // On the whole page while the field is on screen, and gone with it
  onSettled(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <div class="relative">
      <label for={id} class="sr-only">
        {props.label}
      </label>
      <Icon
        icon={Search}
        class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id={id}
        ref={(el) => {
          input = el;
        }}
        type="search"
        {...omit(props, "label", "shortcut", "class")}
        aria-keyshortcuts={props.shortcut}
        class={[fieldClass, "pl-8", props.shortcut && "md:pr-8", props.class]}
      />
      <Show when={props.shortcut}>
        {(key) => (
          <kbd
            class="absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-border px-1 font-mono text-[11px] text-muted-foreground md:inline-block"
            title={m.ui_search_shortcut({ key: key() })}
          >
            {key()}
          </kbd>
        )}
      </Show>
    </div>
  );
};
