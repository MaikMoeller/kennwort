/**
 * The phone's tab bar: the sections as tabs of equal width, a tab whose name needs more taking it
 * from the others (#250); touch targets of at least 44 px (DESIGN.md)
 */
import { cn, Icon, m } from "@kennwort/ui";
import { For } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { Link } from "./link.tsx";
import { isSection, sections } from "./sections.ts";

export const TabBar = (props: { nav: Navigation }) => (
  <nav
    aria-label={m.nav_main()}
    // 1fr is minmax(auto, 1fr): never narrower than the name, else all alike
    class="grid auto-cols-[1fr] grid-flow-col border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
  >
    <For each={sections}>
      {(section) => (
        <Link
          nav={props.nav}
          href={section.href}
          current={isSection(props.nav.route(), section.page)}
          class={cn(
            "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px]",
            isSection(props.nav.route(), section.page)
              ? "text-foreground"
              : "text-muted-foreground",
          )}
        >
          <Icon icon={section.icon} size={22} />
          <span class="max-w-full truncate">{(section.short ?? section.label)()}</span>
        </Link>
      )}
    </For>
  </nav>
);
