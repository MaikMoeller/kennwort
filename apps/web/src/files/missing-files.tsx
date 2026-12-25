/** The files that did not come along with an export or an import (#195), and why, reason by reason */
import { m } from "@kennwort/ui";
import { For, Show } from "solid-js";
import { alertClass } from "../blocks/blocks.tsx";

/** Without an entry: nobody knows which one it belongs to */
export type Missing = { entry?: string | undefined; name: string; reason: string };

export const MissingFiles = (props: { title: string; files: readonly Missing[] }) => {
  const reasons = () => [...new Set(props.files.map((file) => file.reason))];
  return (
    <Show when={props.files.length > 0}>
      <div role="alert" class={`${alertClass} grid gap-2`}>
        <p class="font-medium">{props.title}</p>
        <For each={reasons()}>
          {(reason) => (
            <div>
              <p>{reason}</p>
              <ul class="list-disc pl-5 text-foreground wrap-anywhere">
                <For each={props.files.filter((file) => file.reason === reason)}>
                  {(file) => (
                    <li>
                      {file.entry === undefined
                        ? file.name
                        : m.files_missing_item({
                            name: file.name,
                            entry: file.entry || m.import_untitled(),
                          })}
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
};
