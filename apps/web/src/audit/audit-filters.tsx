/** The filter of the page „Protokoll“ (#184): period, person, action and vault */
import type { AuditEvent } from "@kennwort/core";
import { encodeBytes } from "@kennwort/core";
import { Button, Input, m, panelClass, selectClass } from "@kennwort/ui";
import { createMemo, createUniqueId, For, Show } from "solid-js";
import { type AuditFilter, noFilter, vaultIdIn } from "./audit-filter.ts";
import type { AuditLog } from "./audit-log.ts";
import type { AuditPageDeps } from "./audit-page.tsx";
import { actionChoices, personText, vaultText } from "./audit-text.ts";

type Choice = { value: string; label: string };

/** What the device knows, then what only the log names, so nothing in it is out of reach */
const withUnknown = (
  known: readonly Choice[],
  events: readonly AuditEvent[],
  idOf: (event: AuditEvent) => string | undefined,
  textOf: (id: string) => string,
): Choice[] => {
  const ids = new Set(known.map((choice) => choice.value));
  const unknown = new Set(
    events.map(idOf).filter((id): id is string => id !== undefined && !ids.has(id)),
  );
  return [...known, ...[...unknown].map((id) => ({ value: id, label: textOf(id) }))];
};

const Choose = (props: {
  name: keyof AuditFilter;
  label: string;
  all: string;
  value: string;
  choices: readonly Choice[];
  onChoose: (value: string) => void;
}) => {
  const id = createUniqueId();
  return (
    <div class="grid min-w-0 gap-1.5">
      <label for={id} class="text-xs font-medium">
        {props.label}
      </label>
      <select
        id={id}
        name={props.name}
        class={`${selectClass} w-full`}
        value={props.value}
        onChange={(event) => props.onChoose(event.currentTarget.value)}
      >
        <option value="">{props.all}</option>
        {/* By value: an option that stays the same one keeps the choice while older pages add more */}
        <For each={props.choices} keyed={(choice) => choice.value}>
          {(choice) => <option value={choice().value}>{choice().label}</option>}
        </For>
      </select>
    </div>
  );
};

const Day = (props: {
  name: "from" | "to";
  label: string;
  value: string;
  onChoose: (day: string) => void;
}) => (
  <Input
    type="date"
    class="min-w-0"
    name={props.name}
    label={props.label}
    value={props.value}
    onChange={(event) => props.onChoose(event.currentTarget.value)}
  />
);

export const FilterPanel = (props: { log: AuditLog; deps: AuditPageDeps }) => {
  const events = () => props.log.log().stretch.events;
  const filter = () => props.log.filter();
  const people = createMemo(() =>
    withUnknown(
      props.deps.people().map((person) => {
        const id = encodeBytes(person.accountId);
        return { value: id, label: personText(props.deps, id) };
      }),
      events(),
      (event) => event.actor,
      (id) => personText(props.deps, id),
    ),
  );
  const vaults = createMemo(() =>
    withUnknown(
      props.deps.vaults().map(({ id, name }) => ({ value: id, label: name })),
      events(),
      vaultIdIn,
      (id) => vaultText(props.deps, id),
    ),
  );
  // An export takes the filter it started with: no change while it runs
  const busy = () => ["loading", "writing"].includes(props.log.exporting().state);
  return (
    <fieldset aria-label={m.audit_filter()} disabled={busy()} class={panelClass}>
      <div class="grid grid-cols-2 gap-3 *:min-w-0 lg:grid-cols-5">
        <Day
          name="from"
          label={m.audit_filter_from()}
          value={filter().from}
          onChoose={(from) => props.log.choose({ from })}
        />
        <Day
          name="to"
          label={m.audit_filter_to()}
          value={filter().to}
          onChoose={(to) => props.log.choose({ to })}
        />
        <Choose
          name="person"
          label={m.audit_filter_person()}
          all={m.audit_filter_person_all()}
          value={filter().person}
          choices={people()}
          onChoose={(person) => props.log.choose({ person })}
        />
        <Choose
          name="action"
          label={m.audit_filter_action()}
          all={m.audit_filter_action_all()}
          value={filter().action}
          choices={actionChoices()}
          onChoose={(action) => props.log.choose({ action })}
        />
        <Choose
          name="vault"
          label={m.audit_filter_vault()}
          all={m.audit_filter_vault_all()}
          value={filter().vault}
          choices={vaults()}
          onChoose={(vault) => props.log.choose({ vault })}
        />
      </div>
      <Show when={props.log.filtered()}>
        <Button
          variant="ghost"
          class="h-11 w-fit md:h-8"
          onClick={() => props.log.choose(noFilter)}
        >
          {m.audit_filter_reset()}
        </Button>
      </Show>
    </fieldset>
  );
};
