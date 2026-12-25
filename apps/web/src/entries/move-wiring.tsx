/**
 * Starts moving entries (issue 176): „Verschieben …“ in an entry's menu or for the entries chosen in
 * the list opens the dialog (entry-move.tsx), and the app follows the entry on screen to its vault.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { Moved } from "@kennwort/client/entries/entry-move.ts";
import { createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { MoveDialog } from "../parts/parts.ts";
import { routePath } from "../routes.ts";
import type { MoveDeps } from "./entry-move.tsx";

export const createMove = (deps: MoveDeps, nav: Navigation) => {
  const [moving, setMoving] = createSignal<ShownEntry[]>();
  /** The entry on screen moved: on to where it is now; any other move leaves the screen as it is */
  const follow = (to: string, value: Moved) => {
    const route = nav.route();
    const open = route.page === "entries" ? route.entry : undefined;
    const now = value.moved.find((move) => move.from === open);
    if (now)
      nav.go(routePath({ page: "entries", filter: { kind: "vault", id: to }, entry: now.to }));
  };
  return {
    start: (entries: ShownEntry[]) => setMoving(entries),
    dialog: () => (
      <Show when={moving()} keyed>
        {(entries) => (
          <MoveDialog
            entries={entries}
            deps={deps}
            onClose={(moved) => {
              setMoving(undefined);
              if (moved) follow(moved.to, moved.value);
            }}
          />
        )}
      </Show>
    ),
  };
};
