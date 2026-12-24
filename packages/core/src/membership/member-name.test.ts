import { describe, expect, it } from "vitest";
import {
  cleanMemberName,
  isMemberName,
  MEMBER_NAME_LENGTH,
  sameMemberName,
} from "./member-name.ts";

// #190: the name a certificate signs is one exact text, so nothing invisible can make two of them
describe("cleanMemberName", () => {
  it("normalizes to NFC, trims and joins white space", () => {
    expect(cleanMemberName("  Anna   Weber ")).toBe("Anna Weber");
    expect(cleanMemberName("Jörg")).toBe("Jörg");
    expect(cleanMemberName("Anna Weber")).toBe("Anna Weber");
    expect(cleanMemberName("Anna　Weber")).toBe("Anna Weber");
  });

  it("keeps names in other scripts and with marks", () => {
    for (const name of ["Zoë O’Neil-Müller", "Łukasz", "Αννα", "علي", "田中 太郎", "Nguyễn Thị"])
      expect(cleanMemberName(name)).toBe(name.normalize("NFC"));
  });

  it("refuses an empty name and one that is too long", () => {
    expect(cleanMemberName("")).toBeUndefined();
    expect(cleanMemberName("   ")).toBeUndefined();
    expect(cleanMemberName("a".repeat(MEMBER_NAME_LENGTH))).toBe("a".repeat(MEMBER_NAME_LENGTH));
    expect(cleanMemberName("a".repeat(MEMBER_NAME_LENGTH + 1))).toBeUndefined();
  });

  it.each([
    ["right-to-left override", "Anna‮annA"],
    ["left-to-right embedding", "‪Anna"],
    ["isolate", "Anna⁦Max⁩"],
    ["left-to-right mark", "Anna‎"],
    ["Arabic letter mark", "Anna؜"],
    ["zero-width space", "An​na"],
    ["zero-width joiner", "An‍na"],
    ["zero-width non-joiner", "An‌na"],
    ["word joiner", "An⁠na"],
    ["byte order mark", "﻿Anna"],
    ["soft hyphen", "An­na"],
    ["variation selector", "Anna️"],
    ["combining grapheme joiner", "An͏na"],
    ["Hangul filler", "Annaㅤ"],
    ["braille blank", "Anna⠀"],
    ["tag character", "Anna\u{e0041}"],
    ["line feed", "Anna\nMax"],
    ["tab", "Anna\tWeber"],
    ["NUL", "Anna\u0000"],
    ["line separator", "Anna Max"],
    ["paragraph separator", "Anna Max"],
    ["private use", "Anna"],
    ["lone surrogate", "Anna\ud800"],
    ["noncharacter", "Anna Weber\uffff"],
    ["code point without an assignment", "Anna\u0378"],
  ])("refuses a %s", (_what, name) => {
    expect(cleanMemberName(name)).toBeUndefined();
    expect(isMemberName(name)).toBe(false);
  });
});

describe("isMemberName", () => {
  it("takes only a name that is clean already", () => {
    expect(isMemberName("Anna Weber")).toBe(true);
    expect(isMemberName("Anna  Weber")).toBe(false);
    expect(isMemberName(" Anna")).toBe(false);
    expect(isMemberName("Jörg")).toBe(false);
    expect(isMemberName("")).toBe(false);
  });
});

describe("sameMemberName", () => {
  it("tells names that read the same, whatever their case or composition", () => {
    expect(sameMemberName("Jörg", "JÖRG")).toBe(true);
    expect(sameMemberName("Anna Weber", "anna  weber")).toBe(true);
    expect(sameMemberName("ﬁona", "Fiona")).toBe(true);
    expect(sameMemberName("Anna", "Anne")).toBe(false);
    // Two surnames, though both are WEISS in capitals
    expect(sameMemberName("Max Weiß", "Max Weiss")).toBe(false);
  });
});
