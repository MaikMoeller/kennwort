/** In place of a vault that was deleted, taken away or cannot be opened (#274): never another vault */
import { cn, m } from "@kennwort/ui";
import { Show } from "solid-js";
import { Link } from "../frame/link.tsx";
import type { Navigation } from "../navigation.ts";

const WHY = { gone: m.vault_gone, revoked: m.vault_revoked, closed: m.vault_closed };

export const VaultClosed = (props: {
  nav: Navigation;
  why: keyof typeof WHY;
  /** The way to all vaults; not where they are listed already and the address is theirs */
  link: boolean;
  class?: string;
}) => (
  <div
    class={cn(
      "rounded-xl border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground",
      props.class,
    )}
  >
    <p>{WHY[props.why]()}</p>
    <Show when={props.link}>
      <Link
        nav={props.nav}
        href="/vaults"
        class="mt-2 inline-flex min-h-11 items-center px-3 font-medium text-foreground underline underline-offset-2 md:min-h-8"
      >
        {m.vaults_all()}
      </Link>
    </Show>
  </div>
);
