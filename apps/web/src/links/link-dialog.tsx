/**
 * „Einmal-Link“ on an entry (K-601, P-18): the entry's fields with a value (no TOTP seed), sealed
 * on this device, the address shown once (nothing of a passkey). What goes out is listed first.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { linkContentOfEntry } from "@kennwort/core";
import { Dialog, m } from "@kennwort/ui";
import { createSignal, Show, untrack } from "solid-js";
import { LinkOptionsForm, MadeLinkView, makeErrorText } from "./link-form.tsx";
import {
  type LinkOptions,
  type MadeLink,
  type MakeDeps,
  type MakeError,
  makeLink,
} from "./links.ts";

export const LinkDialog = (props: {
  entry: ShownEntry;
  /** Deleted, or taken away, while the dialog was open: no link of it any more */
  gone?: boolean;
  deps: MakeDeps;
  onClose: () => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<MakeError>();
  const [made, setMade] = createSignal<MadeLink>();
  const content = () => linkContentOfEntry(props.entry);
  /** What the link would have carried when the dialog opened */
  const first = untrack(() => JSON.stringify(content()));
  const note = () => {
    if (props.gone) return m.link_gone();
    return JSON.stringify(content()) === first ? undefined : m.link_changed();
  };
  const submit = async (options: LinkOptions) => {
    if (props.gone) return;
    setBusy(true);
    const result = await makeLink(props.deps, content(), options);
    setBusy(false);
    if (result.ok) setMade(result.value);
    else setError(result.error);
  };
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={m.link_title({ title: props.entry.title })}
      description={m.link_intro()}
    >
      <Show
        when={made()}
        fallback={
          <Show
            when={content().fields.length > 0}
            fallback={<p class="text-[13px] text-muted-foreground">{m.link_nothing()}</p>}
          >
            <LinkOptionsForm
              busy={busy()}
              disabled={props.gone}
              onSubmit={(options) => void submit(options)}
            >
              <p class="text-[13px]">
                {m.link_fields({
                  fields: content()
                    .fields.map((f) => f.label)
                    .join(", "),
                })}
              </p>
              <Show when={note()}>
                {(text) => (
                  <p role="status" class="text-[13px] font-medium">
                    {text()}
                  </p>
                )}
              </Show>
              <Show when={error()}>
                {(e) => (
                  <p
                    role="alert"
                    class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger"
                  >
                    {makeErrorText(e())}
                  </p>
                )}
              </Show>
            </LinkOptionsForm>
          </Show>
        }
      >
        {(link) => <MadeLinkView made={link()} onDone={props.onClose} />}
      </Show>
    </Dialog>
  );
};
