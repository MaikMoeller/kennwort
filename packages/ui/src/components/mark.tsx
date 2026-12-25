/**
 * What stands for an entry in its frame: an icon or, in the same place, a single character (#271).
 * Always decorative, the entry's title stands beside it. An emoji or a letter wider than the frame
 * is cut at its edge.
 */
import type { IconNode } from "lucide";
import { Show } from "solid-js";
import { cn } from "../lib/cn.ts";
import { Icon } from "./icon.tsx";

export type MarkProps = {
  mark: string | IconNode;
  /** The size of the icon */
  size?: number;
  /** The size of the character, as a class */
  class?: string;
};

export const Mark = (props: MarkProps) => (
  <Show
    when={typeof props.mark === "string"}
    fallback={<Icon icon={props.mark as IconNode} size={props.size ?? 16} />}
  >
    <span
      aria-hidden="true"
      translate="no"
      class={cn(
        "grid size-full place-content-center overflow-hidden leading-none font-semibold whitespace-nowrap select-none",
        props.class ?? "text-base md:text-sm",
      )}
    >
      {props.mark as string}
    </span>
  </Show>
);
