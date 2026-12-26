/**
 * What the open app does to entries beyond editing them (issue 176): deleting to the trash, the
 * trash itself, moving to another vault, for the entry on screen and for several chosen in the list,
 * and the history of an entry (#194). One place hands the frame its handlers and the dialogs that go
 * with them.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import type { Toasts } from "@kennwort/ui";
import type { Navigation } from "../navigation.ts";
import { personName } from "../shares/shares.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { type createEntries, writableVaults } from "./entries-wiring.tsx";
import type { MoveWatch } from "./entry-move.tsx";
import { createTrash } from "./entry-trash.tsx";
import { createHistory } from "./entry-versions.tsx";
import { createMove } from "./move-wiring.tsx";

type Entries = Pick<ReturnType<typeof createEntries>, "trash" | "moveEntries" | "versions">;

export const createEntryActions = (
  entries: Entries,
  store: VaultStore,
  vaultName: (id: string) => string,
  nav: Navigation,
  toasts: Toasts,
  /** Takes attached files along to the target (#195) */
  carrier?: (watch: MoveWatch) => FileCarrier,
) => {
  const history = createHistory(
    {
      ...entries.versions,
      personName: (accountId) => {
        const shown = store.shown();
        return shown.state === "ready" ? personName(shown.people, accountId) : null;
      },
    },
    toasts,
  );
  const trash = createTrash({ ...entries.trash, vaultName }, nav, toasts);
  const targets = () => writableVaults(store);
  const moveEntries = (from: string, ids: string[], to: string, watch?: MoveWatch) =>
    entries.moveEntries(from, ids, to, watch && carrier?.(watch));
  const move = createMove({ targets, moveEntries }, nav, toasts);
  /** Moving is offered once there is a second vault to write in */
  const movable = () => targets().length > 1;
  return {
    trash,
    history,
    startDelete: trash.startDelete,
    /** „Verschieben …“ for the entry on screen; none without a vault to move to */
    moveOne: () => (movable() ? (entry: ShownEntry) => move.start([entry]) : undefined),
    /** What the list does with several entries at once */
    bulk: () => ({
      onDelete: trash.startDeleteMany,
      onMove: movable() ? move.start : undefined,
    }),
    dialogs: () => (
      <>
        {trash.dialogs()}
        {history.dialog()}
        {move.dialog()}
      </>
    ),
  };
};
