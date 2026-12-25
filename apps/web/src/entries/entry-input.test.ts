import type { EntryContent } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { beforeEach, describe, expect, it } from "vitest";
import { contentOf, inputOf, loginInput, newInput, withTag, withType } from "./entry-input.ts";

// K-306 part 2: every type with its fields, and fields of the owner's own
beforeEach(() => setLocale("de", { reload: false }));

const wifi: EntryContent = {
  type: "wifi",
  title: "Büro-WLAN",
  fields: [
    { id: "ssid", name: "Network name", value: "Weber-Buero", kind: "text" },
    { id: "password", name: "Password", value: "Rohr-2026", kind: "secret" },
    { id: "security", name: "Security", value: "WPA3", kind: "text" },
    { id: "c-router", name: "Router", value: "192.168.1.1", kind: "url" },
    // A field another app wrote, with a kind this app shows as it is
    { id: "x-totp", name: "Einmalcode", value: "otpauth://totp/x", kind: "totp" },
  ],
  tags: ["Büro"],
  favorite: true,
  history: [{ fieldId: "password", value: "alt", replacedAt: 5 }],
};

describe("entry input", () => {
  it("starts a new entry with the fields of its type, empty, labelled in the app's language", () => {
    expect(newInput("card")).toEqual({
      type: "card",
      title: "",
      fields: [
        { id: "holder", name: "Karteninhaber", value: "", kind: "text", own: false },
        { id: "number", name: "Kartennummer", value: "", kind: "secret", own: false },
        { id: "expiry", name: "Gültig bis", value: "", kind: "text", own: false },
        { id: "cvc", name: "Prüfnummer", value: "", kind: "secret", own: false },
        { id: "pin", name: "PIN", value: "", kind: "secret", own: false },
        { id: "expires", name: "Läuft ab am", value: "", kind: "text", own: false },
      ],
      tags: [],
    });
    expect(newInput("note").fields).toEqual([
      { id: "note", name: "Notiz", value: "", kind: "note", own: false },
      { id: "expires", name: "Läuft ab am", value: "", kind: "text", own: false },
    ]);
  });

  it("reads a stored entry: the type's fields first, in its order, then the owner's own", () => {
    expect(inputOf(wifi)).toEqual({
      type: "wifi",
      title: "Büro-WLAN",
      fields: [
        { id: "ssid", name: "Netzwerkname", value: "Weber-Buero", kind: "text", own: false },
        { id: "password", name: "Passwort", value: "Rohr-2026", kind: "secret", own: false },
        { id: "security", name: "Sicherheit", value: "WPA3", kind: "text", own: false },
        { id: "expires", name: "Läuft ab am", value: "", kind: "text", own: false },
        { id: "c-router", name: "Router", value: "192.168.1.1", kind: "url", own: true },
        { id: "x-totp", name: "Einmalcode", value: "otpauth://totp/x", kind: "totp", own: true },
      ],
      tags: ["Büro"],
    });
  });

  it("gives a stored entry the type's fields it lacks, empty", () => {
    const bare: EntryContent = { ...wifi, fields: [wifi.fields[1] as never] };
    expect(inputOf(bare).fields.map((f) => [f.id, f.value])).toEqual([
      ["ssid", ""],
      ["password", "Rohr-2026"],
      ["security", ""],
      ["expires", ""],
    ]);
  });

  it("writes the content back under the stored names, trimmed title, URLs and e-mails", () => {
    const input = inputOf(wifi);
    const changed = {
      ...input,
      title: "  Büro-WLAN 2 ",
      fields: input.fields.map((f) =>
        f.id === "c-router" ? { ...f, value: " https://router.lan " } : f,
      ),
    };
    expect(contentOf(changed, wifi, 9)).toEqual({
      ...wifi,
      title: "Büro-WLAN 2",
      fields: [
        { id: "ssid", name: "Network name", value: "Weber-Buero", kind: "text" },
        { id: "password", name: "Password", value: "Rohr-2026", kind: "secret" },
        { id: "security", name: "Security", value: "WPA3", kind: "text" },
        { id: "c-router", name: "Router", value: "https://router.lan", kind: "url" },
        { id: "x-totp", name: "Einmalcode", value: "otpauth://totp/x", kind: "totp" },
      ],
    });
  });

  it("takes nothing the person left alone for a change: a merge would keep it over another's", () => {
    // Spaces another app stored, and only one of the type's fields
    const stored: EntryContent = {
      ...wifi,
      fields: [
        { id: "password", name: "Password", value: "Rohr-2026", kind: "secret" },
        { id: "c-router", name: " Router ", value: " https://router.lan ", kind: "url" },
      ],
    };
    const input = inputOf(stored);
    expect(contentOf(input, stored)).toEqual(stored);
    const typed = input.fields.map((f) => (f.id === "ssid" ? { ...f, value: "Weber" } : f));
    expect(contentOf({ ...input, fields: typed }, stored).fields).toEqual([
      { id: "ssid", name: "Netzwerkname", value: "Weber", kind: "text" },
      ...stored.fields,
    ]);
  });

  it("keeps tags, favorite and history of the stored entry, and starts a new one without", () => {
    const fresh = contentOf({ ...newInput("note"), title: "Alarmcode" });
    expect(fresh).toEqual({
      type: "note",
      title: "Alarmcode",
      fields: [{ id: "note", name: "Notiz", value: "", kind: "note" }],
      tags: [],
      favorite: false,
      history: [],
    });
    expect(contentOf(inputOf(wifi), wifi)).toMatchObject({
      tags: ["Büro"],
      favorite: true,
      history: wifi.history,
    });
  });

  it("drops an own field the owner removed, and one added without a name", () => {
    const input = inputOf(wifi);
    const fields = [
      ...input.fields.filter((f) => f.id !== "c-router"),
      { id: "c-new", name: "  ", value: "x", kind: "text" as const, own: true, added: true },
    ];
    expect(contentOf({ ...input, fields }, wifi).fields.map((f) => f.id)).toEqual([
      "ssid",
      "password",
      "security",
      "x-totp",
    ]);
  });

  it("changes the type of a new entry: the new type's fields, own fields and the title stay", () => {
    const started = {
      ...newInput("login"),
      title: "Router",
      fields: [
        ...newInput("login").fields.map((f) =>
          f.id === "password"
            ? { ...f, value: "pw" }
            : f.id === "website"
              ? { ...f, value: "https://r.lan" }
              : f,
        ),
        { id: "c-1", name: "Seriennummer", value: "123", kind: "text" as const, own: true },
      ],
    };
    expect(withType(started, "wifi")).toEqual({
      type: "wifi",
      title: "Router",
      fields: [
        { id: "ssid", name: "Netzwerkname", value: "", kind: "text", own: false },
        // Same ID in both types: the value goes along
        { id: "password", name: "Passwort", value: "pw", kind: "secret", own: false },
        { id: "security", name: "Sicherheit", value: "", kind: "text", own: false },
        { id: "expires", name: "Läuft ab am", value: "", kind: "text", own: false },
        // A filled field the new type lacks becomes an own one; an empty one (username) goes
        { id: "website", name: "Website", value: "https://r.lan", kind: "url", own: true },
        { id: "c-1", name: "Seriennummer", value: "123", kind: "text", own: true },
      ],
      tags: [],
    });
  });
});

// K-306 part 5: tags edited in the dialog, a replaced secret kept in the history
describe("tags and earlier passwords", () => {
  it("adds a tag trimmed and sorted, once whatever its case, and never an empty one", () => {
    expect(withTag(["Büro"], "  Bank ")).toEqual(["Bank", "Büro"]);
    expect(withTag(["Büro"], "büro")).toEqual(["Büro"]);
    expect(withTag(["Büro"], "   ")).toEqual(["Büro"]);
    const tags = ["Büro"];
    expect(withTag(tags, "Bank")).not.toBe(tags);
    expect(tags).toEqual(["Büro"]);
  });

  it("saves the dialog's tags, cleaned, instead of the stored ones", () => {
    const input = { ...inputOf(wifi), tags: ["Router", " Büro ", "büro", ""] };
    expect(contentOf(input, wifi, 9).tags).toEqual(["Büro", "Router"]);
  });

  it("keeps a replaced password in the history with the time of the change", () => {
    const input = inputOf(wifi);
    const changed = {
      ...input,
      fields: input.fields.map((f) => (f.id === "password" ? { ...f, value: "Neu-2027" } : f)),
    };
    expect(contentOf(changed, wifi, 1_800_000_000).history).toEqual([
      ...wifi.history,
      { fieldId: "password", value: "Rohr-2026", replacedAt: 1_800_000_000 },
    ]);
    // Saved unchanged, nothing is added
    expect(contentOf(input, wifi, 1_800_000_000).history).toEqual(wifi.history);
  });
});

describe("loginInput (K-802)", () => {
  it("starts a new login with what was typed elsewhere, in the login's own fields", () => {
    const input = loginInput({
      title: "com.heizungsapp.monteur",
      username: "max",
      password: "M0nteur-App",
      website: "android://com.heizungsapp.monteur",
    });
    expect(input.title).toBe("com.heizungsapp.monteur");
    expect(input.fields.map((f) => [f.id, f.value, f.kind])).toEqual([
      ["username", "max", "text"],
      ["password", "M0nteur-App", "secret"],
      ["website", "android://com.heizungsapp.monteur", "url"],
      ["totp", "", "totp"],
      ["expires", "", "text"],
    ]);
  });
});

// #193: „Läuft ab am“ is a field every type has, set and cleared like any other
describe("entry input: expiry", () => {
  const TYPES = [
    "login",
    "note",
    "wifi",
    "card",
    "ssh-key",
    "api-key",
    "identity",
    "passkey",
  ] as const;
  const expires = (value: string) => ({ id: "expires", name: "Läuft ab am", value, kind: "text" });

  it("offers the field for every type, after the type's own fields", () => {
    for (const type of TYPES)
      expect(newInput(type).fields.at(-1)).toEqual({ ...expires(""), own: false });
  });

  it("saves the day, keeps it when the type changes, and clears it again", () => {
    const set = (input: ReturnType<typeof newInput>, value: string) => ({
      ...input,
      fields: input.fields.map((f) => (f.id === "expires" ? { ...f, value } : f)),
    });
    const dated = set({ ...newInput("login"), title: "Domain" }, "2027-01-31");
    const saved = contentOf(dated, undefined, 9);
    expect(saved.fields.at(-1)).toEqual(expires("2027-01-31"));
    expect(withType(dated, "note").fields).toEqual([
      { id: "note", name: "Notiz", value: "", kind: "note", own: false },
      { ...expires("2027-01-31"), own: false },
    ]);
    const again = inputOf(saved);
    expect(again.fields.at(-1)).toEqual({ ...expires("2027-01-31"), own: false });
    // Cleared, the field is gone: the entry is stored as one that never had an expiry
    const cleared = contentOf(set(again, ""), saved, 10);
    expect(cleared.fields.map((f) => f.id)).toEqual(["username", "password", "website", "totp"]);
    expect(cleared.fields).toEqual(contentOf({ ...newInput("login"), title: "Domain" }).fields);
    // No secret: clearing it leaves nothing among the earlier passwords
    expect(cleared.history).toEqual([]);
  });

  it("reads the day an import or another device stored, whatever name it gave the field", () => {
    const stored: EntryContent = {
      ...wifi,
      fields: [{ id: "expires", name: "Expires on", value: "2027-03-01", kind: "text" }],
    };
    expect(inputOf(stored).fields.at(-1)).toEqual({ ...expires("2027-03-01"), own: false });
  });
});
