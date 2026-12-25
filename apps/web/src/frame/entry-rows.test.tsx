// #276: a row is kept while it shows the same, so it must follow every single thing it shows
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { expect, it } from "vitest";
import { createRows } from "./entry-rows.tsx";

const entry: ShownEntry = {
  id: "aral",
  type: "login",
  title: "Aral",
  subtitle: "jonas",
  fields: [],
  username: "jonas",
  password: "",
  website: "",
  vault: "office",
  favorite: false,
  tags: [],
  history: [],
  weak: false,
  reused: 0,
  changedAt: 0,
  changedBy: "",
  access: [],
  sharedBy: "Anna",
};
const weak = { ...entry, weak: true };

it.each<[string, ShownEntry, Partial<ShownEntry>]>([
  ["kind", entry, { type: "wifi" }],
  ["title", entry, { title: "Aral Kiel" }],
  ["subtitle", entry, { subtitle: "max" }],
  ["vault", entry, { vault: "workshop" }],
  ["person who shared it", entry, { sharedBy: "Max" }],
  ["badge", entry, { weak: true }],
  ["color of the badge", weak, { expiresIn: 3 }],
])("makes a row anew when only its %s changed", (_, before, change) => {
  const rowOf = createRows((vaultId) => vaultId);
  const first = rowOf(before);
  expect(rowOf({ ...before })).toBe(first);
  expect(rowOf({ ...before, ...change })).not.toBe(first);
});
