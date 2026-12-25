/**
 * The small round count on an icon, as shadcn puts it on a bell: the one badge that stays round.
 * `beside`: right of the icon instead of on it, where there is room. Decorative; the link around it says the count in words. "99+" past 99 so it stays small.
 */
import type { JSX } from "@solidjs/web";
import { cn } from "../lib/cn.ts";

export const CountDot = (props: { count: number; beside?: boolean }): JSX.Element => (
  <span
    aria-hidden="true"
    class={cn(
      "absolute -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums",
      props.beside ? "left-full" : "-right-1",
    )}
  >
    {props.count > 99 ? "99+" : String(props.count)}
  </span>
);
