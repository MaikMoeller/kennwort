/** A search without a hit: what was searched for, and the way to all entries if they have hits (#325) */
import { Show } from "solid-js";
import { m } from "../paraglide/messages.js";
import { Button } from "./button.tsx";

export const NothingFound = (props: {
  search: string;
  /** How many entries the search finds without the filter; 0 where the list shows all already */
  inAll: number;
  onAll: () => void;
}) => (
  <div class="m-2 grid justify-items-center gap-3 rounded-xl border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
    <p class="wrap-anywhere">{m.list_nothing_found({ search: props.search })}</p>
    <Show when={props.inAll > 0}>
      <Button onClick={() => props.onAll()}>
        {props.inAll === 1
          ? m.list_found_in_all_one()
          : m.list_found_in_all_many({ count: props.inAll })}
      </Button>
    </Show>
  </div>
);
