/** A row of the settings (DESIGN.md, Einstellungen): label and help on the left, the control right */
import type { JSX } from "@solidjs/web";

export const Row = (props: { label: string; help: string; id?: string; children: JSX.Element }) => (
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
    <div class="grid min-w-48 flex-1 gap-0.5">
      <p id={props.id} class="font-medium">
        {props.label}
      </p>
      <p class="text-xs text-muted-foreground">{props.help}</p>
    </div>
    {props.children}
  </div>
);
