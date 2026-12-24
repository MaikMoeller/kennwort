/**
 * The page „Protokoll“ (#184, P-20) for owners and admins: who did what and when, with filters,
 * the state of the chain as this device checked it, and the export of exactly what it shows.
 */
import { Button, introClass, m, pageClass, panelClass } from "@kennwort/ui";
import { For, Show } from "solid-js";
import { Alert } from "../import/import-steps.tsx";
import { ChainStatus } from "./audit-chain.tsx";
import { ExportPanel } from "./audit-export.tsx";
import { FilterPanel } from "./audit-filters.tsx";
import { type AuditLog, type AuditLogDeps, createAuditLog } from "./audit-log.ts";
import { AuditEventRow } from "./audit-row.tsx";
import { numberText } from "./audit-text.ts";
import { keepFocus } from "./keep-focus.ts";

export type AuditPageDeps = AuditLogDeps & {
  /** Only owners and admins read the log; the server refuses anyone else, too */
  allowed: () => boolean;
  /** The vaults this device opened, for the filter */
  vaults: () => readonly { id: string; name: string }[];
};

/** How many fit the filter: a number for the whole log only once it is loaded to its first event */
const countText = (log: AuditLog) => {
  const count = log.matches().length;
  const shown = numberText(count);
  return log.log().ended ? m.audit_count({ count, shown }) : m.audit_count_so_far({ shown });
};

/** The hits, or that there are none: said aloud, so the region is there before its text */
const Found = (props: { log: AuditLog }) => {
  const isEmpty = () =>
    props.log.rows().length === 0 && !props.log.loading() && !props.log.log().failed;
  return (
    <div role="status" class="empty:sr-only">
      <Show
        when={isEmpty()}
        fallback={
          <Show when={props.log.filtered()}>
            <p class="text-xs text-muted-foreground tabular-nums">{countText(props.log)}</p>
          </Show>
        }
      >
        <p class="rounded-xl border border-dashed border-border px-4 py-12 text-center text-[13px] text-muted-foreground">
          {props.log.filtered() ? m.audit_no_match() : m.audit_empty()}
        </p>
      </Show>
    </div>
  );
};

const Loading = (props: { log: AuditLog }) => {
  const events = () => props.log.log().stretch.events;
  return (
    <div role="status" class="empty:sr-only">
      <Show when={props.log.loading()}>
        <p data-loading class="py-2 text-[13px] text-muted-foreground tabular-nums">
          {events().length === 0
            ? m.audit_loading()
            : m.audit_loading_progress({
                loaded: numberText(events().length),
                total: numberText((events().at(-1)?.seq ?? 0) + 1),
              })}
        </p>
      </Show>
    </div>
  );
};

const Rows = (props: { log: AuditLog; deps: AuditPageDeps }) => {
  const stretch = () => props.log.log().stretch;
  const isBroken = (seq: number) =>
    stretch().problem?.seq === seq || props.log.log().mismatch?.seq === seq;
  return (
    <Show when={props.log.rows().length > 0}>
      <ul
        aria-label={m.audit_list()}
        class="divide-y divide-border rounded-xl border border-border"
      >
        <For each={props.log.rows()}>
          {(event) => (
            <AuditEventRow
              event={event}
              names={props.deps}
              broken={isBroken(event.seq)}
              unchecked={stretch().unchecked.includes(event.seq)}
            />
          )}
        </For>
      </ul>
    </Show>
  );
};

const Events = (props: { log: AuditLog; deps: AuditPageDeps }) => {
  const region: { el?: HTMLElement } = {};
  const failed = () => props.log.log().failed;
  const hasMore = () =>
    !failed() &&
    props.log.rows().length > 0 &&
    (props.log.matches().length > props.log.rows().length || !props.log.log().ended);
  const onMore = keepFocus(hasMore, () => region.el);
  const onRetry = keepFocus(failed, () => region.el);
  return (
    <section
      ref={(el) => {
        region.el = el;
      }}
      tabindex={-1}
      aria-label={m.audit_list()}
      class="grid content-start gap-3 outline-none"
    >
      <Found log={props.log} />
      <Rows log={props.log} deps={props.deps} />
      <Show when={failed()}>
        <div class="grid justify-items-start gap-2">
          <Alert text={m.audit_failed()} />
          <Button
            class="h-11 md:h-8"
            onClick={() => {
              onRetry();
              props.log.retry();
            }}
          >
            {m.audit_retry()}
          </Button>
        </div>
      </Show>
      <Loading log={props.log} />
      <Show when={hasMore()}>
        {/* Not `disabled` while it loads: that would drop the keyboard's focus */}
        <Button
          class="h-11 w-fit aria-disabled:opacity-50 md:h-8"
          aria-disabled={props.log.loading() ? "true" : undefined}
          onClick={() => {
            if (props.log.loading()) return;
            onMore();
            props.log.more();
          }}
        >
          {m.audit_more()}
        </Button>
      </Show>
    </section>
  );
};

const Opened = (props: { deps: AuditPageDeps }) => {
  const log = createAuditLog(props.deps);
  return (
    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <div class="grid min-w-0 content-start gap-4">
        <FilterPanel log={log} deps={props.deps} />
        <Events log={log} deps={props.deps} />
      </div>
      <div class="grid content-start gap-4 max-xl:order-first">
        <ChainStatus log={log} />
        <ExportPanel log={log} />
      </div>
    </div>
  );
};

export const AuditPage = (props: { deps: AuditPageDeps }) => (
  <section aria-labelledby="page-title" class={pageClass("wide")}>
    <h1 id="page-title" class="mb-1 text-[28px] font-semibold md:text-lg">
      {m.audit_title()}
    </h1>
    <Show
      when={props.deps.allowed()}
      fallback={<p class={`${panelClass} text-[13px]`}>{m.audit_not_allowed()}</p>}
    >
      <p class={introClass}>{m.audit_intro()}</p>
      <Opened deps={props.deps} />
    </Show>
  </section>
);
