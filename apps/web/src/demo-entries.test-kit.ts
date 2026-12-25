/**
 * Entries and vaults for the interface tests: Weber Haustechnik as in DESIGN.md, Testdaten. The app
 * itself never shows them (#178); the demo writes demo.json into its own company (demo/seed.ts).
 */
import { type ShownEntry, subtitleOf } from "@kennwort/client/entries/entries.ts";
import { m } from "@kennwort/ui";
import data from "./demo.json";
import type { ShownVault } from "./frame/vault-access.tsx";

export const vaults: ShownVault[] = data.vaults.map(({ id, name }) => ({
  idText: id,
  name,
}));

/** A field whose label follows the app's language, read when shown, not when this module loads */
const field = (
  id: string,
  label: () => string,
  value: string,
  kind: ShownEntry["fields"][number]["kind"],
) => ({
  id,
  get label() {
    return label();
  },
  value,
  kind,
});

/** The demo's entries in the shape of the real entries: type and fields */
export const entries: ShownEntry[] = data.entries.map((entry) => {
  const password = field("password", m.field_password, entry.password, "secret");
  const fields: ShownEntry["fields"] =
    entry.ssid === undefined
      ? [
          field("username", m.field_username, entry.username, "text"),
          password,
          field("website", m.field_website, entry.website, "url"),
        ]
      : [
          field("ssid", m.field_ssid, entry.ssid, "text"),
          password,
          field("security", m.field_security, entry.security, "text"),
        ];
  return {
    ...entry,
    username: entry.username ?? "",
    website: entry.website ?? "",
    type: entry.ssid === undefined ? "login" : "wifi",
    fields,
    subtitle: subtitleOf(fields),
    tags: [],
    history: [],
    reused: 0,
  };
});

export const vaultName = (id: string) => vaults.find((vault) => vault.idText === id)?.name ?? id;
