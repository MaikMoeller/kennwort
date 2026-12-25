/**
 * The made-up entries of the interface's load test (docs/lasttest.md): what a trade business
 * collects over the years, in four vaults. The same seed gives the same entries, so two runs
 * measure the same list.
 */
import type { EntryContent } from "@kennwort/core";

export type VaultPlan = { name: string; personal: boolean; entries: EntryContent[] };

type Random = () => number;

/** mulberry32: small, seeded and good enough to spread test data, never for a secret */
const seeded = (seed: number): Random => {
  const state = new Uint32Array([seed]);
  return () => {
    const next = ((state[0] ?? 0) + 0x6d2b79f5) >>> 0;
    state[0] = next;
    const a = Math.imul(next ^ (next >>> 15), next | 1);
    const b = a ^ (a + Math.imul(a ^ (a >>> 7), a | 61));
    return ((b ^ (b >>> 14)) >>> 0) / 2 ** 32;
  };
};

const PROVIDERS = [
  "Stadtwerke",
  "Baumarkt",
  "Großhandel",
  "Versicherung",
  "Router",
  "Heizungsregler",
  "Kundenportal",
  "Lieferant",
  "Handwerkskammer",
  "Baustelle",
];
const PLACES = [
  "Hamburg",
  "Kiel",
  "Lübeck",
  "Bremen",
  "Flensburg",
  "Schwerin",
  "Lüneburg",
  "Husum",
];
const PEOPLE = ["jonas", "anna", "sandra", "max", "buero", "werkstatt"];
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789-_!";

const pick = <T>(random: Random, from: readonly T[]): T =>
  from[Math.floor(random() * from.length)] as T;
const text = (random: Random, length: number) =>
  Array.from({ length }, () => pick(random, [...LETTERS])).join("");

/** One in ten passwords is weak and used again elsewhere, as in a grown stock */
const password = (random: Random) =>
  random() < 0.1 ? `Sommer${2010 + Math.floor(random() * 15)}` : text(random, 18);

const field = (id: string, kind: EntryContent["fields"][number]["kind"], value: string) => ({
  id,
  name: id,
  kind,
  value,
});

/** Mostly logins, every tenth entry a note and every tenth a Wi-Fi */
const fieldsOf = (
  random: Random,
  index: number,
  host: string,
): Pick<EntryContent, "type" | "fields"> => {
  if (index % 10 === 3)
    return { type: "note", fields: [field("note", "note", `Zähler ${text(random, 200)}`)] };
  if (index % 10 === 7)
    return {
      type: "wifi",
      fields: [field("ssid", "text", host), field("password", "secret", password(random))],
    };
  return {
    type: "login",
    fields: [
      field("username", "text", `${pick(random, PEOPLE)}@weber-haustechnik.example`),
      field("password", "secret", password(random)),
      field("website", "url", `https://${host}.example/login`),
    ],
  };
};

const entry = (random: Random, index: number): EntryContent => {
  const provider = pick(random, PROVIDERS);
  const place = pick(random, PLACES);
  return {
    // The number keeps every title unique, so the test finds the entry it opened
    title: `${provider} ${place} ${index + 1}`,
    ...fieldsOf(random, index, `${provider}-${place}-${index + 1}`.toLowerCase()),
    tags: random() < 0.3 ? [place] : [],
    favorite: index % 50 === 0,
    history: [],
  };
};

/** The vaults and the share of all entries each holds */
const VAULTS = [
  { name: "Persönlich", personal: true, share: 0.1 },
  { name: "Büro", personal: false, share: 0.25 },
  { name: "Baustellen", personal: false, share: 0.2 },
];

/** `count` entries over the vaults; the last vault takes the rest */
export const planVaults = (count: number, seed = 276): VaultPlan[] => {
  const random = seeded(seed);
  const all = Array.from({ length: count }, (_, index) => entry(random, index));
  const sizes = VAULTS.map(({ share }) => Math.floor(count * share));
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((sum, size) => sum + size, 0));
  const rest = sizes.reduce((sum, size) => sum + size, 0);
  return [
    ...VAULTS.map(({ name, personal }, i) => ({
      name,
      personal,
      entries: all.slice(starts[i], (starts[i] ?? 0) + (sizes[i] ?? 0)),
    })),
    { name: "Kunden", personal: false, entries: all.slice(rest) },
  ];
};
