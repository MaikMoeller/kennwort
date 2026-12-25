/** A ghost icon button whose label also shows as a tooltip on hover and focus (DESIGN.md) */
import { omit } from "solid-js";
import { type ButtonProps, IconButton } from "./button.tsx";
import { Tooltip } from "./tooltip.tsx";

export const TooltipIconButton = (
  props: Omit<ButtonProps, "size"> & {
    label: string;
    /** Shown in place of the label where its row says already what the button is for */
    tip?: string;
  },
) => (
  <Tooltip text={props.tip ?? props.label}>
    {(trigger) => (
      <IconButton
        {...omit(props, "tip", "onFocus", "onBlur", "onKeyDown", "style")}
        {...trigger}
        // The label is the accessible name already; the tooltip only shows it
        aria-describedby={undefined}
      />
    )}
  </Tooltip>
);
