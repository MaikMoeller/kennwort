/** A field of the entry; a secret shows as dots until revealed, copy and reveal are own buttons (DESIGN.md) */
import {
  buttonClass,
  cn,
  copyText,
  Icon,
  m,
  type Toasts,
  Tooltip,
  TooltipIconButton,
} from "@kennwort/ui";
import { Copy, ExternalLink, Eye, EyeOff } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";

export type FieldProps = {
  label: string;
  value: string;
  secret?: boolean;
  mono?: boolean;
  /** Long text (a note, an address, a key): shown whole, line breaks kept */
  multiline?: boolean;
  /** Where „Öffnen“ goes, for an address that is safe to open (open-url.ts); none without */
  href?: string | undefined;
  toasts: Toasts;
};

export const Field = (props: FieldProps) => {
  const [revealed, setRevealed] = createSignal(false);
  return (
    <div class="flex min-h-14 items-center gap-2 px-4 py-2 md:gap-1">
      <div class="grid min-w-0 flex-1 gap-0.5">
        <span class="text-xs font-medium text-muted-foreground">{props.label}</span>
        <span
          translate="no"
          class={cn(
            props.multiline ? "break-words whitespace-pre-wrap" : "truncate",
            (props.secret || props.mono) && "font-mono",
          )}
        >
          {props.secret && !revealed() ? "•".repeat(12) : props.value}
        </span>
      </div>
      <Show when={props.secret}>
        <TooltipIconButton
          label={
            revealed()
              ? m.field_hide({ field: props.label })
              : m.field_reveal({ field: props.label })
          }
          aria-pressed={revealed() ? "true" : "false"}
          onClick={() => setRevealed(!revealed())}
        >
          <Icon icon={revealed() ? EyeOff : Eye} />
        </TooltipIconButton>
      </Show>
      <Show when={props.href}>
        {(href) => (
          <Tooltip text={m.field_open({ field: props.label })}>
            {(trigger) => (
              // A new tab that gets neither `window.opener` nor the address of the entry. The
              // trigger is the link itself: `focus` does not bubble to a wrapper
              <a
                {...trigger}
                // The label is the accessible name already; the tooltip only shows it
                aria-describedby={undefined}
                href={href()}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={m.field_open({ field: props.label })}
                class={buttonClass({ variant: "ghost", size: "icon" })}
              >
                <Icon icon={ExternalLink} />
              </a>
            )}
          </Tooltip>
        )}
      </Show>
      <TooltipIconButton
        label={m.field_copy({ field: props.label })}
        onClick={() => copyText(props.value, props.label, props.toasts)}
      >
        <Icon icon={Copy} />
      </TooltipIconButton>
    </div>
  );
};
