/** The numbers of the interface's load test: median and worst value against the targets */

export type ProfileId = "phone" | "computer";

/** Every measurement with its name in the table and its target per device, in milliseconds */
export const MEASUREMENTS = {
  unlock: { label: "Unlock until the list shows", target: { phone: 10_000, computer: 2500 } },
  "unlock-all": { label: "Unlock until every entry is there" },
  "unlock-argon": { label: "… of it Argon2id" },
  "unlock-blocked": {
    label: "Loading the entries: longest block",
    target: { phone: 100, computer: 100 },
  },
  search: { label: "Search: key press until the result", target: { phone: 200, computer: 100 } },
  "search-cleared": { label: "Search emptied until the full list" },
  scroll: { label: "Scrolling: longest frame", target: { phone: 100, computer: 50 } },
  open: { label: "Opening an entry", target: { phone: 200, computer: 100 } },
  "offline-start": { label: "Offline: start until the passphrase field" },
  "offline-unlock": {
    label: "Offline: unlock until the list shows",
    target: { phone: 10_000, computer: 2500 },
  },
  "offline-unlock-all": { label: "Offline: unlock until every entry is there" },
  "offline-argon": { label: "… of it Argon2id" },
  "offline-blocked": {
    label: "Offline: loading the entries, longest block",
    target: { phone: 100, computer: 100 },
  },
} as const satisfies Record<string, { label: string; target?: Record<ProfileId, number> }>;

export type MeasurementId = keyof typeof MEASUREMENTS;
export type Samples = Partial<Record<MeasurementId, number[]>>;

export type Row = {
  id: MeasurementId;
  label: string;
  /** How many values the median is of */
  values: number;
  median: number;
  worst: number;
  target?: number;
  /** Whether the median is within the target; the worst value only shows how much it varies */
  met?: boolean;
};

export const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? Number.NaN;
  return sorted.length % 2 === 1 ? upper : ((sorted[half - 1] ?? Number.NaN) + upper) / 2;
};

const targetOf = (id: MeasurementId, profile: ProfileId): number | undefined => {
  const measurement = MEASUREMENTS[id];
  return "target" in measurement ? measurement.target[profile] : undefined;
};

export const rowsOf = (samples: Samples, profile: ProfileId): Row[] =>
  (Object.keys(MEASUREMENTS) as MeasurementId[]).flatMap((id) => {
    const values = samples[id] ?? [];
    if (values.length === 0) return [];
    const middle = Math.round(median(values));
    const target = targetOf(id, profile);
    return [
      {
        id,
        label: MEASUREMENTS[id].label,
        values: values.length,
        median: middle,
        worst: Math.round(Math.max(...values)),
        ...(target === undefined ? {} : { target, met: middle <= target }),
      },
    ];
  });

/** A Markdown table, to read in the terminal and to paste into docs/lasttest.md */
export const tableOf = (rows: readonly Row[]) =>
  [
    "| Measurement | Median | Worst | Target |",
    "| --- | --- | --- | --- |",
    ...rows.map(({ label, median: middle, worst, target, met }) => {
      const goal = target === undefined ? "–" : `${target} ms${met ? "" : " (missed)"}`;
      return `| ${label} | ${middle} ms | ${worst} ms | ${goal} |`;
    }),
  ].join("\n");
