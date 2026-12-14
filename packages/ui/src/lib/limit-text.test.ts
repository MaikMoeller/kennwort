import { describe, expect, it } from "vitest";
import { setLocale } from "../paraglide/runtime.js";
import { limitText } from "./limit-text.ts";

// #181: the app says which limit of the server kept something from being saved
describe("limitText", () => {
  it("names each limit in German and English, and nothing for other errors", () => {
    setLocale("de", { reload: false });
    expect(limitText("too-large")).toContain("zu groß");
    expect(limitText("versions")).toContain("Versionen");
    expect(limitText("storage")).toContain("Speicher");
    expect(limitText("not-saved")).toBeUndefined();
    expect(limitText("unreachable")).toBeUndefined();
    setLocale("en", { reload: false });
    expect(limitText("too-large")).toContain("too large");
    expect(limitText("versions")).toContain("versions");
    expect(limitText("storage")).toContain("storage");
    setLocale("de", { reload: false });
  });

  it("gives three different texts", () => {
    const texts = (["too-large", "versions", "storage"] as const).map(limitText);
    expect(new Set(texts).size).toBe(3);
  });
});
