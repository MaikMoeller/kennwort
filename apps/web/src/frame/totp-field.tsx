/**
 * A TOTP field in the detail (K-306 part 4): the current code in Geist Mono, in two groups, and
 * how many seconds it still holds, worked out on the device at every whole second; copying takes
 * the code, never the key (DESIGN.md: Einmalcode 18 px, 22 px on a phone)
 */
import { totpCode } from "@kennwort/core";
import {
  copyText,
  createSecondClock,
  groupedCode,
  Icon,
  m,
  type Toasts,
  TooltipIconButton,
} from "@kennwort/ui";
import { Copy } from "@kennwort/ui/icons";
import { Show } from "solid-js";

export const TotpField = (props: {
  label: string;
  value: string;
  toasts: Toasts;
  now?: () => number;
}) => {
  const now = () => (props.now ?? Date.now)();
  const time = createSecondClock(now);
  const current = () => totpCode(props.value, time());
  return (
    <div class="flex min-h-14 items-center gap-1 px-4 py-2">
      <div class="grid min-w-0 flex-1 gap-0.5">
        <span class="text-xs font-medium text-muted-foreground">{props.label}</span>
        <Show
          when={current()}
          keyed
          fallback={<span class="text-[13px] text-danger">{m.totp_invalid()}</span>}
        >
          {(result) =>
            result.ok ? (
              <span class="flex items-baseline gap-2">
                <span translate="no" class="font-mono text-[22px] tabular-nums md:text-lg">
                  {groupedCode(result.value.code)}
                </span>
                <span class="text-xs text-muted-foreground tabular-nums">
                  {m.totp_remaining({ seconds: result.value.remaining })}
                </span>
              </span>
            ) : (
              <span class="text-[13px] text-danger">{m.totp_invalid()}</span>
            )
          }
        </Show>
      </div>
      <Show when={current().ok}>
        <TooltipIconButton
          label={m.field_copy({ field: props.label })}
          onClick={() => {
            // The code at the click, not at the last tick
            const result = totpCode(props.value, now());
            if (result.ok) void copyText(result.value.code, props.label, props.toasts);
          }}
        >
          <Icon icon={Copy} />
        </TooltipIconButton>
      </Show>
    </div>
  );
};
