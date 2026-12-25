/**
 * The vault something is written to: a new entry, an import, a move. The one preselected is shown
 * once and never gives way to another by itself, so nothing lands where the user did not see it go
 * (#274): when it is gone, or cannot be written to from the start, the user chooses.
 */
import { m } from "@kennwort/ui";
import { createMemo, createSignal, Show } from "solid-js";
import { Choice } from "./choice.tsx";

export type TargetVault = { idText: string; name: string };

/**
 * `opened`: the vault on screen, preselected before the first of `vaults` (those to write in);
 * `loading`: whether they still load, so that having none says nothing yet
 */
export const createTarget = (
  vaults: () => TargetVault[],
  opened?: () => string | undefined,
  loading = () => false,
) => {
  const [chosen, setChosen] = createSignal<string>();
  // Empty until the first vaults arrive, also when that is after the form opened
  const preselected = createMemo<string | undefined>(
    (before) => before ?? opened?.() ?? vaults()[0]?.idText,
  );
  const wanted = () => chosen() ?? preselected();
  /** The vault to write to, empty while there is none: then nothing may be written */
  const id = () => (vaults().some((v) => v.idText === wanted()) ? (wanted() ?? "") : "");
  return {
    vaults,
    id,
    choose: setChosen,
    /** Whether the user chose, the preselected one or another */
    chosen: () => chosen() !== undefined,
    /** Why there is no vault to write to: not the one meant, or none at all */
    missing: (): "lost" | "none" | undefined =>
      id() !== "" || loading() ? undefined : vaults().length > 0 ? "lost" : "none",
  };
};

export const TargetChoice = (props: {
  label: string;
  target: ReturnType<typeof createTarget>;
  /** What to say when there is no vault to choose either */
  none: string;
  disabled?: boolean | undefined;
}) => (
  <div class="grid content-start gap-1">
    <Choice
      label={props.label}
      value={props.target.id()}
      options={props.target.vaults().map((v) => ({ value: v.idText, label: v.name }))}
      onChange={props.target.choose}
      unset={m.target_vault_unset()}
      disabled={props.disabled}
    />
    <Show when={props.target.missing()}>
      <p role="alert" class="text-[13px] text-danger">
        {props.target.missing() === "none" ? props.none : m.target_vault_lost()}
      </p>
    </Show>
  </div>
);
