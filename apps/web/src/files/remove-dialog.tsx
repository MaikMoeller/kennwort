/** The question before a file leaves its entry (#195): „Abbrechen“ is the safe choice, with the focus */
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { saveErrorText } from "@kennwort/client/entries/save-error-text.ts";
import { Button, Dialog, m } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { Saved } from "./file-deps.ts";

const errorText = (error: SaveError) =>
  saveErrorText(error, {
    "read-only": m.file_error_read_only,
    "rotation-due": m.file_error_rotation_due,
    unreachable: m.file_error_unreachable,
  });

export const RemoveDialog = (props: {
  name: string;
  remove: () => Promise<Saved>;
  onClose: (removed: boolean) => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<SaveError>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    const done = await props.remove();
    setBusy(false);
    if (done.ok) props.onClose(true);
    else setError(done.error);
  };
  return (
    <Dialog
      open
      onClose={() => props.onClose(false)}
      title={m.file_remove_title()}
      description={m.file_remove_text({ name: props.name })}
      variant="destructive"
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button autofocus onClick={() => props.onClose(false)}>
            {m.ui_cancel()}
          </Button>
          <Button variant="danger" disabled={busy()} onClick={() => void run()}>
            {m.file_remove_confirm()}
          </Button>
        </>
      }
    >
      <Show when={error()}>
        {(e) => (
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {errorText(e())}
          </p>
        )}
      </Show>
    </Dialog>
  );
};
