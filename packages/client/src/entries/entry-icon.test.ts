import { CreditCard, FingerprintPattern, KeyRound, StickyNote, Wifi } from "@kennwort/ui/icons";
import { describe, expect, it } from "vitest";
import { entryMark } from "./entry-icon.ts";

// #271: a login shows the first letter of its title, every other kind its icon
const login = (title: string) => entryMark({ type: "login", title });

describe("the mark of a login", () => {
  it.each([
    ["a letter, in upper case", "sparkasse", "S"],
    ["an umlaut", "österreich", "Ö"],
    ["a digit", "1Password", "1"],
    ["a sign", "@mail", "@"],
    ["Greek and Cyrillic", "ωmega", "Ω"],
    ["Cyrillic", "почта", "П"],
    ["Arabic, which has no upper case", "مصرف", "م"],
    ["Chinese", "東京電力", "東"],
    ["a letter outside the basic plane", "𠮷野家", "𠮷"],
    ["Hangul from single letters", "\u1112\u1161\u11ab글", "\u1112\u1161\u11ab"],
    ["Tamil with its vowel sign", "நிதி", "நி"],
  ])("is %s", (_, title, mark) => {
    expect(login(title)).toBe(mark);
  });

  it.each([
    ["a family", "👨‍👩‍👧‍👦 Familie", "👨‍👩‍👧‍👦"],
    ["a skin tone", "👍🏽 Umfrage", "👍🏽"],
    ["a flag", "🇩🇪🇫🇷 Behörden", "🇩🇪"],
    ["a flag of tags", "🏴󠁧󠁢󠁳󠁣󠁴󠁿 Whisky", "🏴󠁧󠁢󠁳󠁣󠁴󠁿"],
    ["a key cap", "1️⃣ Bank", "1️⃣"],
    ["a letter with a combining accent", "e\u0301clair", "E\u0301"],
  ])("keeps %s whole", (_, title, mark) => {
    expect(login(title)).toBe(mark);
  });

  it.each([
    ["spaces of every kind", " \t\n\u00a0\u3000Bank"],
    ["control characters", "\u0000\u001b\u0085Bank"],
    ["marks of direction", "\u200e\u200f\u061c\u202e\u2066Bank"],
    ["joiners, a byte order mark and a soft hyphen", "\u200b\u200d\u2060\ufeff\u00adBank"],
    ["signs that show nothing", "\u3164\u2800\ufe0fBank"],
    ["an accent without a letter", "\u0301Bank"],
    ["half a surrogate pair", "\ud83dBank"],
  ])("skips %s at the start", (_, title) => {
    expect(login(title)).toBe("B");
  });

  it.each([
    ["German quotes", "„Bank“", "B"],
    ["English quotes", "“bank”", "B"],
    ["French quotes with a space", "« banque »", "B"],
    ["straight quotes", "\"'Bank'\"", "B"],
    ["brackets", "(alt) Bank", "A"],
    ["several, with a mark of direction between", "[\u200e„Bank“]", "B"],
    ["an accent left after a quote", "„\u0301Bank“", "B"],
  ])("skips %s before the first letter", (_, title, mark) => {
    expect(login(title)).toBe(mark);
  });

  it("shows a quote or bracket where nothing else stands", () => {
    expect(login("„“")).toBe("„");
    expect(login(" (")).toBe("(");
    expect(login("\u200e„".repeat(50_000))).toBe("„");
  });

  // Upper case only where Unicode has it as one character and titles use it: ß would be SS, ŉ two
  // letters, the ligature ﬁ FI, and Georgian titles stay in Mkhedruli
  it.each(["ßeta", "ŉ", "ﬁnanz", "ქართული"])("leaves the first letter of %s as it is", (title) => {
    expect(login(title)).toBe([...title][0]);
  });

  it.each(["", "   ", "\u200e\u202e", "\u3164"])(
    "is the key for a title that shows nothing",
    (t) => {
      expect(login(t)).toBe(KeyRound);
    },
  );
});

describe("the mark of every other kind", () => {
  it.each([
    ["note", StickyNote],
    ["wifi", Wifi],
    ["card", CreditCard],
    ["passkey", FingerprintPattern],
  ] as const)("stays its icon: %s", (type, icon) => {
    expect(entryMark({ type, title: "Büro" })).toBe(icon);
  });
});
