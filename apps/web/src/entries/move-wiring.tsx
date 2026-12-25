/**
 * Starts moving entries (issue 176): „Verschieben …“ in an entry's menu or for the entries chosen in
 * the list opens the dialog (entry-move.tsx); then the app says where the entries are now and
 * follows the one on screen to its vault.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { Moved } from "@kennwort/client/entries/entry-move.ts";
import { m, type Toasts } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { MoveDialog } from "../parts/parts.ts";
import { routePath } from "../routes.ts";
import type { MoveDeps } from "./entry-move.tsx";

export const createMove = (deps: MoveDeps, nav: Navigation, toasts: Toasts) => {
  const [moving, setMoving] = createSignal<ShownEntry[]>();
  /** The entry on screen moved: on to where it is now; any other move leaves the screen as it is */
  const follow = (to: string, value: Moved) => {
    const route = nav.route();
    const open = route.page === "entries" ? route.entry : undefined;
    const now = value.moved.find((move) => move.from === open);
    if (now)
      nav.go(routePath({ page: "entries", filter: { kind: "vault", id: to }, entry: now.to }));
  };
  /** What did not move was in the dialog already */
  const tell = (entries: readonly ShownEntry[], to: string, { moved }: Moved) => {
    const vault = deps.targets().find((v) => v.idText === to)?.name ?? m.vaults_unnamed();
    const [first] = moved;
    if (!first) return;
    const title = entries.find((entry) => entry.id === first.from)?.title ?? "";
    toasts.show(
      moved.length === 1
        ? m.move_done_one({ title, vault })
        : m.move_done_many({ count: moved.length, vault }),
      "success",
    );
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
              if (!moved) return;
              follow(moved.to, moved.value);
              tell(entries, moved.to, moved.value);
            }}
          />
        )}
      </Show>
    ),
  };
};
