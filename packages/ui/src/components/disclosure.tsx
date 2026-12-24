/**
 * What is rarely needed, folded away (DESIGN.md, Disclosure): a native <details>, so the keyboard,
 * the state and its announcement come from the browser. The chevron turns when it opens.
 */
import type { JSX } from "@solidjs/web";
import { ChevronRight } from "../icons.ts";
import { Icon } from "./icon.tsx";

export type DisclosureProps = {
  /** What the row says; a heading stays one */
  summary: JSX.Element;
  class?: string;
  children: JSX.Element;
};

export const Disclosure = (props: DisclosureProps) => (
  <details class={["group", props.class]}>
    <summary class="flex min-h-11 cursor-pointer list-none items-center gap-1.5 md:min-h-0 [&::-webkit-details-marker]:hidden">
      <Icon icon={ChevronRight} class="shrink-0 group-open:rotate-90" />
      {props.summary}
    </summary>
    {props.children}
  </details>
);
