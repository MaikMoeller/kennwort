/**
 * What the save prompt writes (K-404), each after a click that counts (bridge.ts): a new login
 * into the chosen vault, the new password into an entry (the old one into its history), or the
 * site onto the never list in the account state. Entries go through the web app's entry store,
 * which encrypts, signs and binds each version to entry and vault (P-09) and refuses a vault this
 * account may only read or one with a rotation due (P-11); the account state is sealed under AK.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { EntryStore, SaveError } from "@kennwort/client/entries/entry-store.ts";
import { saveErrorText } from "@kennwort/client/entries/save-error-text.ts";
import { newTries, saveTry } from "@kennwort/client/entries/save-tries.ts";
import { m } from "@kennwort/ui";
import { createSignal } from "solid-js";
import type { PopupAccount } from "../account/popup-account.ts";
import type { VisibilityGuard } from "../menu/visibility.ts";
import { newLogin, withPassword } from "../save/contents.ts";
import type { Capture } from "../save/messages.ts";
import { confirmed, type PromptBridge } from "./bridge.ts";

const errorText = (error: SaveError) =>
  saveErrorText(error, {
    "read-only": m.save_prompt_read_only,
    "rotation-due": m.save_prompt_rotation_due,
    unreachable: m.save_prompt_failed,
    "not-saved": m.save_prompt_failed,
  });

export type PromptActionDeps = {
  account: PopupAccount;
  capture: Capture;
  bridge: PromptBridge;
  guard: VisibilityGuard;
  store: EntryStore | undefined;
  /** A note over the prompt (why nothing was written), or none */
  onNote: (note: string | undefined) => void;
  /** Written: what to say before the prompt closes */
  onDone: (text: string) => void;
  /** The site is on the never list: the prompt closes */
  onNever: () => void;
};

export const createPromptActions = (deps: PromptActionDeps) => {
  const [busy, setBusy] = createSignal(false);
  /** What this prompt saves, however often it takes until the server answers */
  const saving = { tries: newTries() };
  let running = false;

  /** Runs a write after a click that counts; says why not otherwise */
  const act = async (event: Event, write: () => Promise<void>) => {
    if (running) return;
    running = true;
    setBusy(true);
    try {
      if (!(await confirmed(deps.bridge, deps.guard, event)))
        return deps.onNote(m.save_prompt_hidden());
      deps.onNote(undefined);
      await write();
    } finally {
      running = false;
      setBusy(false);
    }
  };

  return {
    busy,
    saveNew: (event: Event, vaultIdText: string) =>
      act(event, async () => {
        if (!deps.store) return deps.onNote(m.save_prompt_failed());
        const make = () => newLogin(deps.capture);
        const { saved } = await saveTry(deps.store, saving.tries, vaultIdText, undefined, make);
        if (saved.ok) return deps.onDone(m.save_prompt_saved());
        deps.onNote(errorText(saved.error));
      }),
    update: (event: Event, entry: ShownEntry) =>
      act(event, async () => {
        const stored = deps.store?.entries().find((e) => e.idText === entry.id);
        if (!deps.store || !stored) return deps.onNote(m.save_prompt_failed());
        const make = (from = stored.content) =>
          withPassword(from, deps.capture.password, Date.now());
        const { saved } = await saveTry(deps.store, saving.tries, stored.vaultIdText, stored, make);
        if (!saved.ok) return deps.onNote(errorText(saved.error));
        const now = saved.content.fields.find((field) => field.id === "password")?.value;
        if (now === deps.capture.password) return deps.onDone(m.save_prompt_updated());
        // Someone else's new password was first and stays (P-21). Another click is a new change to
        // the entry as it is now, so it puts this one in place
        saving.tries = newTries();
        deps.onNote(m.save_prompt_other());
      }),
    never: (event: Event) =>
      act(event, async () => {
        const api = deps.account.api();
        const host = deps.capture.host;
        const saved =
          api &&
          (await deps.account.updateState(api, (state) => ({
            ...state,
            neverSave: [...new Set([...state.neverSave, host])].sort(),
          })));
        if (saved?.ok) return deps.onNever();
        deps.onNote(m.save_prompt_failed());
      }),
  };
};

export type PromptActions = ReturnType<typeof createPromptActions>;
