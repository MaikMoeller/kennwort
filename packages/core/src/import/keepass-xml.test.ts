import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseKeePassXml } from "./keepass-xml.ts";
import { compact, filesOf, fixture } from "./test/helpers.ts";

describe("KeePass XML (K-502)", () => {
  it("reads a real export: groups, protected values, history, CDATA, the recycle bin", () => {
    expect(compact(parseKeePassXml(fixture("keepass.xml")))).toEqual([
      {
        type: "login",
        title: "Online-Banking Sparkasse",
        fields: [
          ["username", "Username", "jonas.weber", "text"],
          ["password", "Password", "Sp@rkasse<2026>!", "secret"],
          ["website", "Website", "https://banking.sparkasse.example", "url"],
          ["website-2", "Website", "https://app.sparkasse.example", "url"],
          [
            "totp",
            "One-time code",
            "otpauth://totp/Sparkasse:jonas.weber?secret=JBSWY3DPEHPK3PXP",
            "totp",
          ],
          ["field-1", "Kundennummer", "7788-1", "text"],
          ["field-2", "Online-PIN", "90210", "secret"],
          ["note", "Notes", 'TAN per App\nKontakt: Filiale "Mitte" & Online', "note"],
        ],
        tags: ["Bank", "Büro"],
        history: [
          ["password", "Sp@rkasse-2025!", 1762157700],
          ["password", "Sp@rkasse-2024!", 0],
        ],
      },
      {
        type: "login",
        title: "Schlüsseltresor Baustelle",
        fields: [
          ["password", "Password", "4711", "secret"],
          ["totp", "One-time code", "KRSXG5CTMVRXEZLU", "totp"],
          ["note", "Notes", "Code für den <Schlüsselkasten>\nGültig bis Bauende", "note"],
        ],
        tags: ["Baustelle", "Schlüssel"],
        folders: ["Baustellen/Musterstraße 5"],
      },
      {
        type: "login",
        title: "Wärmepumpen-Portal 🔥 ü",
        fields: [["username", "Username", "max@weber-haustechnik.example", "text"]],
        folders: ["Technik"],
      },
    ]);
  });
  it("keeps every group when the file names no recycle bin", () => {
    const xml = `<KeePassFile><Root><Group><Name>R</Name>
      <Entry><String><Key>Title</Key><Value>Oben</Value></String></Entry>
      <Group><Name>Unter</Name><Entry><String><Key>Title</Key><Value>Tief</Value></String></Entry></Group>
    </Group></Root></KeePassFile>`;
    expect(compact(parseKeePassXml(xml))).toEqual([
      { type: "login", title: "Oben", fields: [] },
      { type: "login", title: "Tief", fields: [], folders: ["Unter"] },
    ]);
  });

  it("reads a String without a value and an attribute that says no", () => {
    const xml = `<KeePassFile><Root><Group>
      <Entry><String><Key>Title</Key></String><String><Key>X</Key><Value ProtectInMemory="False">y</Value></String><String><Key>V</Key><Value ProtectInMemory="untrue">v</Value></String><String><Key>W</Key><Value ProtectInMemory="10">w</Value></String></Entry>
      <Entry><String><Key>TOTP Seed</Key><Value>S</Value></String></Entry>
    </Group></Root></KeePassFile>`;
    expect(compact(parseKeePassXml(xml))).toEqual([
      {
        type: "login",
        title: "",
        fields: [
          ["field-1", "X", "y", "text"],
          ["field-2", "V", "v", "text"],
          ["field-3", "W", "w", "text"],
        ],
      },
      { type: "login", title: "", fields: [["totp", "One-time code", "S", "totp"]] },
    ]);
  });

  it("keeps every one-time code of an entry, also behind an empty one (#323)", () => {
    const pair = (key: string, value: string) =>
      `<String><Key>${key}</Key><Value>${value}</Value></String>`;
    const entry = (...pairs: string[]) => `<Entry>${pairs.join("")}</Entry>`;
    const link = "otpauth://totp/A:b?secret=JBSWY3DPEHPK3PXP";
    const xml = `<KeePassFile><Root><Group>${[
      entry(
        pair("otp", link),
        pair("TOTP Seed", "KRSXG5CTMVRXEZLU"),
        pair("TimeOtp-Secret-Base32", "?"),
      ),
      entry(pair("otp", ""), pair("TOTP Seed", "KRSXG5CTMVRXEZLU")),
      entry(pair("TOTP Seed", "KRSXG5CTMVRXEZLU"), pair("otp", "KRSXG5CTMVRXEZLU")),
    ].join("")}</Group></Root></KeePassFile>`;
    const one = ["totp", "One-time code", "KRSXG5CTMVRXEZLU", "totp"];
    expect(compact(parseKeePassXml(xml))).toEqual([
      {
        type: "login",
        title: "",
        fields: [
          ["totp", "One-time code", link, "totp"],
          ["field-1", "TOTP Seed", "KRSXG5CTMVRXEZLU", "totp"],
          ["field-2", "TimeOtp-Secret-Base32", "?", "secret"],
        ],
      },
      { type: "login", title: "", fields: [one] },
      { type: "login", title: "", fields: [one] },
    ]);
  });

  it("leaves history versions without a password out", () => {
    const xml = `<KeePassFile><Root><Group><Entry>
      <String><Key>Password</Key><Value>neu</Value></String>
      <History><Entry><String><Key>UserName</Key><Value>u</Value></String></Entry></History>
    </Entry></Group></Root></KeePassFile>`;
    expect(compact(parseKeePassXml(xml))).toEqual([
      { type: "login", title: "", fields: [["password", "Password", "neu", "secret"]] },
    ]);
  });

  it("reads KDBX 4's times: Base64 of the seconds since 0001-01-01", () => {
    const since1 = (unix: number, length = 8) => {
      const bytes = Buffer.alloc(Math.max(8, length));
      bytes.writeBigUInt64LE(BigInt(unix + 62_135_596_800));
      return bytes.subarray(0, length).toString("base64");
    };
    const times = [
      since1(1_762_157_700),
      since1(1_762_157_701, 12),
      since1(-1),
      since1(1_700_000_000, 6),
      "AQ==",
    ];
    const xml = `<KeePassFile><Root><Group><Entry>
      <String><Key>Password</Key><Value>neu</Value></String><History>${times
        .map(
          (time, i) =>
            `<Entry><Times><LastModificationTime>${time}</LastModificationTime></Times><String><Key>Password</Key><Value>alt${i}</Value></String></Entry>`,
        )
        .join("")}</History>
    </Entry></Group></Root></KeePassFile>`;
    const result = parseKeePassXml(xml);
    expect(result.ok && result.value[0]?.content.history.map((h) => h.replacedAt)).toEqual([
      1_762_157_700,
      1_762_157_701,
      0,
      Number(BigInt(1_700_000_000 + 62_135_596_800) & 0xffffffffffffn) - 62_135_596_800,
      0,
    ]);
  });

  it("refuses XML that is not a KeePass file and text that is no XML", () => {
    expect(parseKeePassXml("<KeePassFile><Root/></KeePassFile>")).toEqual({
      ok: false,
      error: "wrong-format",
    });
    expect(parseKeePassXml("<Andere><Root><Group/></Root></Andere>")).toEqual({
      ok: false,
      error: "wrong-format",
    });
    expect(parseKeePassXml("<KeePassFile>")).toEqual({ ok: false, error: "bad-xml" });
    expect(parseKeePassXml(new Uint8Array([0xfe]))).toEqual({ ok: false, error: "not-text" });
  });

  // #193: KeePass' expiry (Times/Expires and ExpiryTime) fills „Läuft ab am“, as the UTC day
  it("takes an entry's expiry time as its expiry day, only when the entry expires", () => {
    // 2027-06-30T22:00:00Z as KDBX 4 writes it: seconds since 0001-01-01, uint64 LE, Base64
    const kdbx4 = Buffer.alloc(8);
    kdbx4.writeBigUInt64LE(BigInt(1_814_392_800 + 62_135_596_800));
    const entry = (title: string, times: string) =>
      `<Entry><String><Key>Title</Key><Value>${title}</Value></String><Times>${times}</Times></Entry>`;
    const xml = `<KeePassFile><Root><Group>
      ${entry("Zertifikat", "<Expires>True</Expires><ExpiryTime>2027-01-31T23:59:59Z</ExpiryTime>")}
      ${entry("Lizenz", `<ExpiryTime>${kdbx4.toString("base64")}</ExpiryTime><Expires>true</Expires>`)}
      ${entry("Nie", "<Expires>False</Expires><ExpiryTime>2027-01-31T23:59:59Z</ExpiryTime>")}
      ${entry("Ohne", "<ExpiryTime>2027-01-31T23:59:59Z</ExpiryTime>")}
      ${entry("Kaputt", "<Expires>True</Expires><ExpiryTime>bald</ExpiryTime>")}
      ${entry("Leer", "<Expires>True</Expires>")}
    </Group></Root></KeePassFile>`;
    expect(compact(parseKeePassXml(xml))).toEqual([
      {
        type: "login",
        title: "Zertifikat",
        fields: [["expires", "Expires on", "2027-01-31", "text"]],
      },
      { type: "login", title: "Lizenz", fields: [["expires", "Expires on", "2027-06-30", "text"]] },
      { type: "login", title: "Nie", fields: [] },
      { type: "login", title: "Ohne", fields: [] },
      { type: "login", title: "Kaputt", fields: [] },
      { type: "login", title: "Leer", fields: [] },
    ]);
  });
  // Review of #193: a moment the calendar cannot write as YYYY-MM-DD is no expiry day
  it("leaves out an expiry time beyond the year 9999 or beyond what a date can hold", () => {
    const max = Buffer.alloc(8, 0xff).toString("base64");
    // 10000-01-01T00:00:00Z in seconds since 0001-01-01
    const year10000 = Buffer.alloc(8);
    year10000.writeBigUInt64LE(BigInt(253_402_300_800 + 62_135_596_800));
    const entry = (title: string, time: string) =>
      `<Entry><String><Key>Title</Key><Value>${title}</Value></String><Times><Expires>True</Expires><ExpiryTime>${time}</ExpiryTime></Times></Entry>`;
    const xml = `<KeePassFile><Root><Group>
      ${entry("Maximum", max)}
      ${entry("Jahr 10000", year10000.toString("base64"))}
      ${entry("ISO", "+010000-01-01T00:00:00Z")}
      ${entry("Letzter Tag", "9999-12-31T23:59:59Z")}
    </Group></Root></KeePassFile>`;
    expect(compact(parseKeePassXml(xml))).toEqual([
      { type: "login", title: "Maximum", fields: [] },
      { type: "login", title: "Jahr 10000", fields: [] },
      { type: "login", title: "ISO", fields: [] },
      {
        type: "login",
        title: "Letzter Tag",
        fields: [["expires", "Expires on", "9999-12-31", "text"]],
      },
    ]);
  });

  // #195: KeePassXC's KdbxXmlWriter::writeBinaries: Base64 under Meta, packed with gzip or not
  // Review of #195: checking its Base64 overflowed the stack from about 3 MiB on
  it("brings a file as large as the apps attach", async () => {
    const bytes = new Uint8Array(randomBytes(25 * 1024 * 1024));
    const xml = `<KeePassFile><Meta><Binaries><Binary ID="0">${Buffer.from(bytes).toString("base64")}</Binary></Binaries></Meta>
      <Root><Group><Entry><Binary><Key>a</Key><Value Ref="0"/></Binary></Entry></Group></Root></KeePassFile>`;
    const result = parseKeePassXml(xml);
    const file = result.ok ? result.value[0]?.content.fields[0] : undefined;
    if (!result.ok || !file) throw new Error("no file");
    expect(result.files?.find(file)).toEqual({ ok: true, value: bytes.length });
    const read = (await result.files?.read(file)) ?? new Uint8Array();
    expect(Buffer.compare(read, bytes)).toBe(0);
  }, 60_000);

  it("brings the files under Meta/Binaries, packed or not, to the entries that name them", async () => {
    const base64 = (data: string | Uint8Array) => Buffer.from(data).toString("base64");
    const packed = (text: string) => new Uint8Array(gzipSync(text));
    const lying = (size: number) => {
      const bytes = packed("Anna");
      new DataView(bytes.buffer).setUint32(bytes.length - 4, size, true);
      return bytes;
    };
    const file = (ref: string, name: string) =>
      `<Binary><Key>${name}</Key><Value Ref="${ref}"/></Binary>`;
    const xml = `<KeePassFile><Meta><Binaries>
      <Binary ID="0" Compressed="True">${base64(packed("Wartungsvertrag"))}</Binary>
      <Binary ID="1">
        ${base64("Portliste")}
      </Binary>
      <Binary ID="2" Compressed="True">${base64(lying(3))}</Binary>
      <Binary ID="3" Compressed="True">${base64(lying(5))}</Binary>
      <Binary ID="4">kein Base64</Binary>
      <Binary ID="5" Compressed="True">${base64("abc")}</Binary>
      <Binary ID="6" Compressed="True">${base64("abcd")}</Binary>
      <Binary>${base64("ohne ID")}</Binary>
    </Binaries></Meta><Root><Group><Entry>
      <String><Key>Title</Key><Value>Heizung</Value></String>
      ${file("0", "a.pdf")}${file("1", "b.txt")}${file("2", "c")}${file("3", "d")}${file("4", "e")}
      ${file("5", "f")}${file("6", "g")}${file("7", "h")}
      <Binary><Key>i</Key><Value>${base64("inline")}</Value></Binary>
      <Binary><Key>j</Key></Binary>
      <Binary><Key>k</Key><Value Compressed="True">${base64(packed("gepackt"))}</Value></Binary>
      <Binary><Key>l</Key><Value/></Binary>
      <Binary><Key>m</Key><Value Protected="True">${base64("x")}</Value></Binary>
      <Binary><Key>n</Key><Value ProtectInMemory="True">${base64("x")}</Value></Binary>
      <History><Entry>${file("1", "alt.txt")}</Entry></History>
    </Entry></Group></Root></KeePassFile>`;
    const result = parseKeePassXml(xml);
    expect(await filesOf(result)).toEqual([
      ["a.pdf", "Wartungsvertrag"],
      ["b.txt", "Portliste"],
      ["c", undefined],
      ["d", undefined],
      ["e", undefined],
      ["f", undefined],
      ["g", "(too-large)"],
      ["h", "(not-in-export)"],
      ["i", "inline"],
      ["j", "(not-in-export)"],
      ["k", "gepackt"],
      ["l", ""],
      ["m", undefined],
      ["n", undefined],
    ]);
    // Whoever takes a file overwrites it; the next entry with the same file gets it whole
    const ports = result.ok && result.value[0]?.content.fields.find(({ name }) => name === "b.txt");
    if (!result.ok || !ports) throw new Error("no file");
    (await result.files?.read(ports))?.fill(0);
    expect(new TextDecoder().decode(await result.files?.read(ports))).toBe("Portliste");
    expect(result.ok && result.files?.unplaced).toEqual([]);
  });
});
