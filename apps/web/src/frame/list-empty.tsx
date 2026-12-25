/**
 * A list without entries: that they still load (#325), an owner's first steps while there is no entry at all (#179), what the
 * search did not find (#325), else „Keine Einträge“
 */
import { m, NothingFound } from "@kennwort/ui";
import { Match, Switch } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { FirstSteps } from "./first-start.tsx";

const lineClass =
  "m-2 rounded-xl border border-dashed border-border px-4 py-10 text-center text-[13px] text-muted-foreground";

/**
 * Under the rows there are while more may come: at the lower edge of the list, so it is in view
 * however long the list is, and no row moves when it goes
 */
export const MoreLoading = () => (
  <p
    role="status"
    class="sticky bottom-0 mt-1 rounded-lg border border-border bg-background px-3 py-2 text-center text-xs text-muted-foreground"
  >
    {m.popup_loading()}
  </p>
);

export const ListEmpty = (props: {
  nav: Navigation;
  loading: boolean;
  firstSteps: boolean;
  search: string;
  /** How many entries the search finds in all entries, 0 where the list shows them already */
  inAll: number;
  onNew?: (() => void) | undefined;
}) => (
  <Switch fallback={<p class={lineClass}>{m.list_empty()}</p>}>
    <Match when={props.loading}>
      <p role="status" class={lineClass}>
        {m.popup_loading()}
      </p>
    </Match>
    <Match when={props.firstSteps}>
      <FirstSteps nav={props.nav} onNew={props.onNew} />
    </Match>
    <Match when={props.search !== ""}>
      <NothingFound
        search={props.search}
        inAll={props.inAll}
        onAll={() => props.nav.go("/entries")}
      />
    </Match>
  </Switch>
);
