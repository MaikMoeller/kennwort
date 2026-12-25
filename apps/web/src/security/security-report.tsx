/**
 * The monthly report (K-603) for owners and admins: once a month, on the security page, how the
 * passwords in the vaults their device opens are doing, as counts per vault. No titles: a title
 * such as „Kündigung Müller“ can say more than the person wants on a screen someone looks over;
 * the list above has them for whoever acts on them. „Gelesen“ remembers the month in the sealed
 * account state, so every device of the account knows it. Delivery by push or mail comes with
 * K-602 (notifications).
 */
import { Button, m } from "@kennwort/ui";
import { createSignal, For, Show } from "solid-js";
import type { ReportRow } from "./overview.ts";

const cell = "px-2 py-1.5 text-right tabular-nums";

/** The counts of a vault as texts, in one order for the desktop's table and the phone's cards */
const columns: { label: () => string; of: (row: ReportRow) => string }[] = [
  { label: () => m.security_report_entries(), of: (row) => String(row.entries) },
  { label: () => m.security_weak(), of: (row) => String(row.weak) },
  { label: () => m.security_reused(), of: (row) => String(row.reused) },
  {
    label: () => m.security_leaked(),
    of: (row) => (row.leaked === undefined ? m.security_not_checked() : String(row.leaked)),
  },
  { label: () => m.security_marked(), of: (row) => String(row.marked) },
];

/** "November 2026" in the app's language, from "2026-11" */
export const monthName = (month: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** A phone has no room for six columns: there every vault is a card with its counts */
const VaultCards = (props: { label: string; rows: ReportRow[] }) => (
  <ul aria-label={props.label} class="grid gap-2 md:hidden">
    <For each={props.rows}>
      {(row) => (
        <li class="grid gap-2 rounded-lg border border-border bg-background p-3 text-[13px]">
          <h3 class="font-medium wrap-anywhere">{row.name}</h3>
          <dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1">
            <For each={columns}>
              {(column) => (
                <>
                  <dt class="text-muted-foreground">{column.label()}</dt>
                  <dd class="text-right tabular-nums">{column.of(row)}</dd>
                </>
              )}
            </For>
          </dl>
        </li>
      )}
    </For>
  </ul>
);

export const ReportCard = (props: {
  month: string;
  locale: string;
  rows: ReportRow[];
  /** A vault could not be loaded: said in the report itself, which is printed and passed on */
  incomplete: boolean;
  onSeen: () => Promise<boolean>;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const title = () => m.security_report_title({ month: monthName(props.month, props.locale) });
  const seen = async () => {
    setBusy(true);
    const saved = await props.onSeen();
    setBusy(false);
    setFailed(!saved);
  };
  return (
    <section
      aria-labelledby="security-report"
      class="grid gap-3 rounded-xl border border-border bg-muted p-3.5"
    >
      <h2 id="security-report" class="text-sm font-semibold">
        {title()}
      </h2>
      <p class="text-[13px] text-muted-foreground">{m.security_report_intro()}</p>
      <Show when={props.incomplete}>
        <p class="text-[13px] font-medium">{m.security_report_incomplete()}</p>
      </Show>
      <VaultCards label={title()} rows={props.rows} />
      <div class="hidden overflow-x-auto md:block" tabindex={0}>
        <table class="w-full min-w-[34rem] text-[13px]">
          <thead class="text-xs text-muted-foreground">
            <tr>
              <th scope="col" class="px-2 py-1.5 text-left font-medium">
                {m.security_report_vault()}
              </th>
              <For each={columns}>
                {(column) => (
                  <th scope="col" class={cell}>
                    {column.label()}
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <For each={props.rows}>
              {(row) => (
                <tr>
                  <th scope="row" class="px-2 py-1.5 text-left font-normal">
                    {row.name}
                  </th>
                  <For each={columns}>{(column) => <td class={cell}>{column.of(row)}</td>}</For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <Show when={failed()}>
        <p role="alert" class="text-[13px] text-danger">
          {m.security_report_save_failed()}
        </p>
      </Show>
      <Button class="w-fit" disabled={busy()} onClick={() => void seen()}>
        {m.security_report_seen()}
      </Button>
    </section>
  );
};
