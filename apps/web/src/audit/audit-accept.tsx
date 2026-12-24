/**
 * „Neuen Stand annehmen“ (#184, P-20): after a server was restored from a backup, its log no longer
 * continues the one this account saw. Only a person can tell that from an attack, so the question
 * says what may be lost and whom to ask, and Cancel has the focus.
 */
import { Button, Dialog, m } from "@kennwort/ui";
import { createEffect, createSignal, Show } from "solid-js";
import { Alert } from "../import/import-steps.tsx";
import type { AuditLog, AcceptState as State } from "./audit-log.ts";
import { numberText } from "./audit-text.ts";
import { keepFocus } from "./keep-focus.ts";

const ERRORS: Partial<Record<State, () => string>> = {
  failed: m.audit_accept_failed,
  changed: m.audit_accept_changed,
};

type Acceptable = NonNullable<ReturnType<AuditLog["acceptable"]>>;

const lossText = ({ mismatch, seen, head }: Acceptable) =>
  mismatch.problem === "truncated"
    ? m.audit_accept_truncated({
        seen: numberText(seen?.length ?? 0),
        total: numberText(head.length),
      })
    : m.audit_accept_forked({ seq: numberText(mismatch.seq) });

export const AcceptState = (props: { log: AuditLog; heading: () => HTMLElement | undefined }) => {
  const [asking, setAsking] = createSignal(false);
  const refs: { cancel?: HTMLButtonElement } = {};
  const possible = () => props.log.acceptable() !== undefined;
  const saving = () => props.log.accepting() === "saving";
  const onAccept = keepFocus(possible, props.heading);
  createEffect(asking, (open) => {
    if (open) queueMicrotask(() => refs.cancel?.focus());
  });
  // Another device answered it: the question is over, and must not come back with a later one
  createEffect(possible, (there) => {
    if (!there) setAsking(false);
  });
  const ask = (open: boolean) => {
    props.log.askAccept();
    setAsking(open);
  };
  return (
    <Show when={props.log.acceptable()}>
      {(wanted) => (
        <>
          <Button class="h-11 w-fit md:h-8" onClick={() => ask(true)}>
            {m.audit_accept()}
          </Button>
          <Dialog
            open={asking()}
            onClose={() => setAsking(false)}
            role="alertdialog"
            variant="destructive"
            size="sm"
            title={m.audit_accept_title()}
            description={m.audit_accept_desc()}
            footer={
              <>
                <Button
                  ref={(el) => {
                    refs.cancel = el;
                  }}
                  disabled={saving()}
                  onClick={() => ask(false)}
                >
                  {m.ui_cancel()}
                </Button>
                <Button
                  variant="danger"
                  disabled={saving()}
                  onClick={() => {
                    onAccept();
                    void props.log.accept();
                  }}
                >
                  {m.audit_accept()}
                </Button>
              </>
            }
          >
            <ul class="flex list-disc flex-col gap-1.5 pl-4.5">
              <li>{lossText(wanted())}</li>
              <li>{m.audit_accept_unasked()}</li>
              <li>{m.audit_accept_scope()}</li>
            </ul>
            <Alert text={ERRORS[props.log.accepting()]?.()} />
          </Dialog>
        </>
      )}
    </Show>
  );
};
