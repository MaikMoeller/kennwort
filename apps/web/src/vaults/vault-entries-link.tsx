/** The way from a vault's people to its entries (#274), the counterpart of „Zugriff · N“ there */
import { buttonClass, Icon, m } from "@kennwort/ui";
import { List } from "@kennwort/ui/icons";
import { Link } from "../frame/link.tsx";
import type { Navigation } from "../navigation.ts";
import { routePath } from "../routes.ts";

export const VaultEntriesLink = (props: {
  nav: Navigation;
  vaultId: string;
  vaultName: string;
  count: number;
}) => {
  const entries = () =>
    props.count === 1
      ? m.vault_access_entries_one()
      : m.vault_access_entries_many({ count: String(props.count) });
  return (
    <Link
      nav={props.nav}
      href={routePath({ page: "entries", filter: { kind: "vault", id: props.vaultId } })}
      label={m.vault_access_entries_open({ entries: entries(), vault: props.vaultName })}
      returnFocus="entries"
      // 44 px to tap on a phone, drawn as low as the badges beside it, like the filter chips
      class="flex min-h-11 items-center md:min-h-7"
    >
      <span class={buttonClass({ size: "sm" })}>
        <Icon icon={List} /> {entries()}
      </span>
    </Link>
  );
};
