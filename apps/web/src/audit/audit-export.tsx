/** The export of the page „Protokoll“ (#184): the rows of the view as CSV or JSON */
import { Button, m, panelClass, panelTitleClass } from "@kennwort/ui";
import { Match, Switch } from "solid-js";
import { Alert } from "../import/import-steps.tsx";
import type { AuditLog, ExportError, ExportState } from "./audit-log.ts";
import { numberText } from "./audit-text.ts";

const ERRORS: Record<ExportError, () => string> = {
  empty: m.audit_export_empty,
  refused: m.audit_export_refused,
  missing: m.audit_export_missing,
  unloaded: m.audit_export_unloaded,
};

const inState = <S extends ExportState["state"]>(now: ExportState, state: S) =>
  now.state === state ? (now as Extract<ExportState, { state: S }>) : undefined;

export const ExportPanel = (props: { log: AuditLog }) => {
  const now = () => props.log.exporting();
  const busy = () => ["loading", "writing"].includes(now().state);
  return (
    <section aria-labelledby="audit-export" class={panelClass}>
      <h2 id="audit-export" class={panelTitleClass}>
        {m.audit_export_title()}
      </h2>
      <p class="text-xs text-muted-foreground">{m.audit_export_hint()}</p>
      <div class="flex flex-wrap gap-2">
        <Button class="h-11 md:h-8" disabled={busy()} onClick={() => props.log.exportAs("csv")}>
          {m.audit_export_csv()}
        </Button>
        <Button class="h-11 md:h-8" disabled={busy()} onClick={() => props.log.exportAs("json")}>
          {m.audit_export_json()}
        </Button>
      </div>
      <div role="status" class="text-[13px] wrap-anywhere empty:hidden">
        <Switch>
          <Match when={now().state === "loading"}>{m.audit_export_loading()}</Match>
          <Match when={now().state === "writing"}>{m.audit_export_writing()}</Match>
          <Match when={inState(now(), "done")}>
            {(done) => (
              <p>
                {m.audit_export_done({
                  count: done().count,
                  shown: numberText(done().count),
                  name: done().name,
                })}
              </p>
            )}
          </Match>
        </Switch>
      </div>
      <Alert
        text={(() => {
          const failed = inState(now(), "failed");
          return failed && ERRORS[failed.error]();
        })()}
      />
    </section>
  );
};
