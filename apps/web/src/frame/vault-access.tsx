/** „Zugriff · N“ beside the search of an open vault: how many people see it, and the way to them */
import { buttonClass, cn, Icon, m } from "@kennwort/ui";
import { Users } from "@kennwort/ui/icons";
import { Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { type ListFilter, routePath } from "../routes.ts";
import { Link } from "./link.tsx";

/** A vault the app loaded (K-305) */
export type ShownVault = { idText: string; name: string | undefined };

/** How many people a vault has, where the app loaded its log; one (personal) where not */
export const membersOf = (vault: ShownVault) =>
  (vault as { log?: { members?: ReadonlyMap<string, unknown> } }).log?.members?.size ?? 1;

/**
 * For every vault, the personal one too: its page says that nobody else sees it, not even owners
 * (#274). Beside the search and not beside the title, which has no room to give.
 */
export const VaultAccess = (props: {
  nav: Navigation;
  filter: ListFilter;
  vaults?: ShownVault[] | undefined;
}) => {
  const vault = () => {
    const f = props.filter;
    return f.kind === "vault" ? props.vaults?.find((v) => v.idText === f.id) : undefined;
  };
  return (
    <Show when={vault()}>
      {(open) => (
        <Link
          nav={props.nav}
          href={routePath({ page: "vaults", vault: open().idText })}
          label={m.vault_access_of({
            count: membersOf(open()),
            name: open().name ?? m.vaults_unnamed(),
          })}
          returnFocus="access"
          class={cn(buttonClass({ size: "sm" }), "h-11 md:h-8")}
        >
          <Icon icon={Users} /> {m.vault_access()} · {membersOf(open())}
        </Link>
      )}
    </Show>
  );
};
