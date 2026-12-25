import { describe, expect, it } from "vitest";
import { isReference, parseReference, referenceTo } from "./reference.ts";

describe("a reference to a field", () => {
  it("names vault, entry and field", () => {
    expect(parseReference("kennwort://Büro/DATEV Unternehmen online/password")).toEqual({
      vault: "Büro",
      entry: "DATEV Unternehmen online",
      field: "password",
    });
  });

  it("takes percent encoding in every part, so a name may hold a slash", () => {
    expect(parseReference("kennwort://B%C3%BCro/WLAN%20EG%2FOG/pass%77ord")).toEqual({
      vault: "Büro",
      entry: "WLAN EG/OG",
      field: "password",
    });
  });

  it.each([
    "kennwort://",
    "kennwort://Büro/DATEV",
    "kennwort://Büro/DATEV/password/x",
    "kennwort://Büro//password",
    "kennwort://Büro/%20/password",
    "kennwort://Büro/100%/password",
    "kennwort://Büro/%ff/password",
  ])("is refused when it is written wrongly: %s", (text) => {
    expect(isReference(text)).toBe(true);
    expect(parseReference(text)).toBeUndefined();
  });

  it.each(["", "x", " kennwort://a/b/c", "https://x/?u=kennwort://a/b/c", "kennwort:a/b/c"])(
    "is only what starts with kennwort://, not %j",
    (text) => {
      expect(isReference(text)).toBe(false);
    },
  );

  it("is written so that it reads back the same, whatever the parts hold", () => {
    const parts = { vault: "a/b", entry: "100 % „x“", field: "x~1?#" };
    expect(parseReference(referenceTo(parts))).toEqual(parts);
    // Half a surrogate pair from another member's client must not end the command with an error
    expect(referenceTo({ ...parts, field: "\ud800" })).toContain("%EF%BF%BD");
  });
});
