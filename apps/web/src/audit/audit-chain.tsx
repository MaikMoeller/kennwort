/**
 * What the device checked of the log (#184, P-20), and what no check of it can prove. Green only
 * once every event down to the first is loaded and holds (DESIGN.md: green means checked).
 */
import { isWhole } from "@kennwort/core";
import { Button, Icon, m, panelClass, panelTitleClass } from "@kennwort/ui";
import { ChevronRight, ShieldCheck, ShieldExclamationPoint } from "@kennwort/ui/icons";
import { Show } from "solid-js";
import { AcceptState } from "./audit-accept.tsx";
import type { AuditLog } from "./audit-log.ts";
import { numberText, problemText } from "./audit-text.ts";
import { keepFocus } from "./keep-focus.ts";

/** The chain's first problem and the log's difference to what was seen before, each in a line */
const Problem = (props: { log: AuditLog }) => {
  const problem = () => props.log.log().stretch.problem;
  const mismatch = () => props.log.log().mismatch;
  return (
    <Show when={problem() ?? mismatch()}>
      <div
        role="alert"
        class="grid gap-1.5 rounded-xl border border-danger p-4 text-[13px] text-danger"
      >
        <p class="flex items-center gap-2 text-sm font-semibold">
          <Icon icon={ShieldExclamationPoint} /> {m.audit_problem_title()}
        </p>
        <Show when={problem()}>{(p) => <p>{problemText(p().problem, p().seq)}</p>}</Show>
        <Show when={mismatch()}>{(p) => <p>{problemText(p().problem, p().seq)}</p>}</Show>
        {/* A restored backup explains a missing end, never a broken chain */}
        <p class="text-foreground">
          {problem() ? m.audit_problem_help() : m.audit_problem_seen_help()}
        </p>
      </div>
    </Show>
  );
};

/** All of it is loaded: green only if nothing is left open, neither a signature nor the head seen */
const Whole = (props: { log: AuditLog; total: number }) => (
  <Show
    when={!props.log.log().mismatch && props.log.log().stretch.unchecked.length === 0}
    fallback={<p>{m.audit_chain_linked({ total: numberText(props.total) })}</p>}
  >
    <p class="flex items-start gap-2 text-success">
      <Icon icon={ShieldCheck} class="mt-0.5 shrink-0" />
      <span>{m.audit_chain_whole({ total: numberText(props.total) })}</span>
    </p>
  </Show>
);

/** How far the check went; nothing while the chain is broken or nothing is loaded */
const Checked = (props: { log: AuditLog; heading: () => HTMLElement | undefined }) => {
  const stretch = () => props.log.log().stretch;
  const checked = () => (stretch().problem ? undefined : stretch().checked);
  const onCheck = keepFocus(() => checked() !== undefined && !isWhole(stretch()), props.heading);
  return (
    <Show when={checked()}>
      {(range) => (
        <>
          <Show
            when={isWhole(stretch())}
            fallback={
              <>
                <p>
                  {m.audit_chain_part({
                    from: numberText(range().from),
                    to: numberText(range().to),
                  })}
                </p>
                <Button
                  class="h-11 w-fit aria-disabled:opacity-50 md:h-8"
                  aria-disabled={props.log.loading() ? "true" : undefined}
                  onClick={() => {
                    if (props.log.loading()) return;
                    onCheck();
                    props.log.checkAll();
                  }}
                >
                  {m.audit_chain_check_all()}
                </Button>
              </>
            }
          >
            <Whole log={props.log} total={range().to + 1} />
          </Show>
          <Show when={props.log.log().reached && !props.log.log().mismatch}>
            <p class="text-xs text-muted-foreground">
              {props.log.log().seen ? m.audit_chain_joined() : m.audit_chain_first()}
            </p>
          </Show>
        </>
      )}
    </Show>
  );
};

const Limits = () => (
  <details class="group text-xs text-muted-foreground">
    <summary class="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-foreground md:min-h-0 [&::-webkit-details-marker]:hidden">
      <Icon icon={ChevronRight} class="group-open:rotate-90" />
      {m.audit_limits_title()}
    </summary>
    <ul class="mt-1.5 grid list-disc gap-1.5 pl-4">
      <li>{m.audit_limits_tail()}</li>
      <li>{m.audit_limits_server()}</li>
      <li>{m.audit_limits_time()}</li>
    </ul>
  </details>
);

export const ChainStatus = (props: { log: AuditLog }) => {
  const heading: { el?: HTMLElement } = {};
  const unchecked = () => props.log.log().stretch.unchecked.length;
  return (
    <>
      <Problem log={props.log} />
      <section aria-labelledby="audit-chain" class={panelClass}>
        <h2
          id="audit-chain"
          tabindex={-1}
          class={[panelTitleClass, "outline-none"]}
          ref={(el) => {
            heading.el = el;
          }}
        >
          {m.audit_chain_title()}
        </h2>
        <div data-chain class="grid gap-2 text-[13px] empty:hidden">
          <Checked log={props.log} heading={() => heading.el} />
          {/* Also beside a problem: a signature nobody checked is never passed over */}
          <Show when={unchecked()}>
            {(count) => (
              <div class="grid gap-1 text-xs">
                <p class="text-warning">{m.audit_chain_unchecked({ count: count() })}</p>
                <p class="text-muted-foreground">{m.audit_unchecked_help()}</p>
              </div>
            )}
          </Show>
          <AcceptState log={props.log} heading={() => heading.el} />
        </div>
        <Limits />
      </section>
    </>
  );
};
