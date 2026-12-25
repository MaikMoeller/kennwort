/**
 * Two people changed the same field of an entry (P-21, issue #321): the value that was on the server
 * first stays, and whoever saved second is told which of theirs did not. A secret is among the
 * earlier passwords; what is not shown there, such as a user name, stands in the notice itself. It
 * is kept in memory only, and goes with the app's frame when the account locks (P-03).
 */
import { labelOf } from "@kennwort/client/entries/entry-types.ts";
import type { EntryContent } from "@kennwort/core";
import { m } from "@kennwort/ui";
import { createSignal, For } from "solid-js";
import { SaveNotice } from "./save-notice.tsx";

type Field = EntryContent["fields"][number];
/** Where the value is now: in the history, beside the other as a field of its own, or only here */
export type Lost = { name: string; at: "history" | "beside" | "code" } | LostValue;
type LostValue = { name: string; at: "notice"; value: string };

const placeOf = (mine: Field, kept: Field, saved: EntryContent): Lost => {
  const { value } = mine;
  const name = labelOf(saved, mine);
  const beside = saved.fields.some((f) => f.id.startsWith(`${mine.id}~`) && f.value === value);
  if (beside) return { name, at: "beside" };
  // The history shows the values of secret fields only, and never the key of a one-time code
  if (kept.kind === "secret") return { name, at: "history" };
  return kept.kind === "totp" ? { name, at: "code" } : { name, at: "notice", value };
};

/**
 * What the person changed since the form opened and the entry does not say now that it is saved.
 * `before` is the entry as the form opened with it, and the form's own saves without an
 * answer, which this one corrects: a value taken back is a change too
 */
export const lostIn = (
  before: readonly EntryContent[],
  mine: EntryContent,
  saved: EntryContent,
): Lost[] => {
  const title: Lost[] =
    before.some((b) => b.title !== mine.title) && mine.title !== saved.title
      ? [{ name: m.entry_editor_title(), at: "notice", value: mine.title }]
      : [];
  const fields = mine.fields.flatMap((field) => {
    const kept = saved.fields.find((f) => f.id === field.id);
    const changed = before.some((content) => {
      const was = content.fields.find((f) => f.id === field.id);
      return was?.value !== field.value || was.name !== field.name;
    });
    const stays = kept?.value === field.value && kept.name === field.name;
    return changed && kept && !stays && field.value !== "" ? [placeOf(field, kept, saved)] : [];
  });
  return [...title, ...fields];
};

const textOf = (lost: Lost) => {
  const field = lost.name;
  if (lost.at === "notice") return m.save_conflict_value({ field, value: lost.value });
  if (lost.at === "code") return m.save_conflict_code({ field });
  return lost.at === "beside"
    ? m.save_conflict_beside({ field })
    : m.save_conflict_history({ field });
};

export const createConflictNotice = () => {
  const [lost, setLost] = createSignal<Lost[]>([]);
  return {
    tell: (now: Lost[]) => void setLost(now),
    clear: () => void setLost([]),
    notice: () => (
      <SaveNotice shown={lost().length > 0} onClose={() => setLost([])}>
        <p>{m.save_conflict()}</p>
        <ul class="mt-1 grid list-disc gap-1 pl-4">
          <For each={lost()}>
            {(item) => <li class="break-words whitespace-pre-wrap">{textOf(item)}</li>}
          </For>
        </ul>
      </SaveNotice>
    ),
  };
};
