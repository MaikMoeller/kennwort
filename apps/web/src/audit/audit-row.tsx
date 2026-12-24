/** An event of the page „Protokoll“ (#184): time, person, action and target in one row */
import type { AuditEvent } from "@kennwort/core";
import { Badge, m } from "@kennwort/ui";
import { Show } from "solid-js";
import {
  type AuditNames,
  actionText,
  machineTime,
  numberText,
  personText,
  targetText,
  timeText,
} from "./audit-text.ts";

/** On a phone the action leads, with person, time and number below it; from md in columns */
export const AuditEventRow = (props: {
  event: AuditEvent;
  names: AuditNames;
  /** The chain's first problem is here */
  broken: boolean;
  /** Signed by an account whose keys nobody confirmed for this device */
  unchecked: boolean;
}) => (
  <li
    data-seq={props.event.seq}
    class="grid gap-x-4 gap-y-0.5 px-3.5 py-2.5 text-[13px] md:grid-cols-[9.5rem_minmax(0,1fr)_minmax(0,1.6fr)_auto] md:items-baseline"
  >
    <div class="min-w-0 md:order-3">
      <p class="wrap-anywhere">
        <span class="font-medium">{actionText(props.event.action)}</span>
        <Show when={targetText(props.names, props.event)}>
          {(target) => <span class="text-muted-foreground"> {target()}</span>}
        </Show>
      </p>
      <Show when={props.broken}>
        <Badge variant="destructive" class="mt-1">
          {m.audit_row_problem()}
        </Badge>
      </Show>
      <Show when={props.unchecked}>
        <Badge variant="warning" class="mt-1">
          {m.audit_row_unchecked()}
        </Badge>
      </Show>
    </div>
    <p class="min-w-0 wrap-anywhere md:order-2">{personText(props.names, props.event.actor)}</p>
    <p class="text-xs text-muted-foreground tabular-nums md:order-1">
      <time datetime={machineTime(props.event.time)}>{timeText(props.event.time)}</time>
    </p>
    <p class="text-xs text-muted-foreground tabular-nums md:order-4">
      {m.audit_number({ seq: numberText(props.event.seq) })}
    </p>
  </li>
);
