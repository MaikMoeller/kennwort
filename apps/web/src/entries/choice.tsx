/** A labelled select of the entry editor: the vault and type of a new entry, a field's kind */
import { selectClass } from "@kennwort/ui";
import { createUniqueId, For, Show } from "solid-js";

export const Choice = (props: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  /** What stands there while nothing is chosen; the form asks for a choice then */
  unset?: string | undefined;
  disabled?: boolean | undefined;
}) => {
  // Labelled by ID, not by wrapping: a wrapped select adds its chosen option to its name
  const id = createUniqueId();
  return (
    <div class="grid gap-1">
      <label for={id} class="text-xs font-medium">
        {props.label}
      </label>
      <select
        id={id}
        class={selectClass}
        value={props.value}
        disabled={props.disabled}
        required={props.unset !== undefined}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      >
        <Show when={props.value === "" && props.unset}>
          <option value="" disabled>
            {props.unset}
          </option>
        </Show>
        {/* By value: options made anew would leave the browser showing the first one */}
        <For each={props.options} keyed={(o) => o.value}>
          {(o) => <option value={o().value}>{o().label}</option>}
        </For>
      </select>
    </div>
  );
};
