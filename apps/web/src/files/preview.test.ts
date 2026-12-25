// What a hostile colleague could attach to have it shown (#195, P-29): a file that is not what its
// name or type says, a document with a script, an image that unpacks to gigabytes
import { describe, expect, it } from "vitest";
import { bytes, gif, gifFrame, jpeg, png } from "./images.test-kit.ts";
import { mayPreview, previewOf } from "./preview.ts";

describe("what is shown of a file", () => {
  it("goes by the bytes, never by the name", () => {
    expect(previewOf("Schadsoftware.exe", png(10, 10))).toEqual({
      kind: "image",
      type: "image/png",
    });
    for (const page of [
      "<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>",
      "<!doctype html><script>alert(1)</script>",
      "\ufeff\n <?xml version='1.0'?><svg/>",
    ])
      for (const name of ["Foto.png", "Notiz.txt", "Logo.svg", "Seite.html"])
        expect(previewOf(name, new TextEncoder().encode(page)), `${name}: ${page}`).toBeUndefined();
    expect(previewOf("Foto.png", bytes("%PDF-1.7"))).toBeUndefined();
    expect(previewOf("Foto.jpg", bytes("MZ\x90\0"))).toBeUndefined();
    expect(previewOf("Vertrag.pdf", bytes("%PDF-1.7"))).toBeUndefined();
  });

  it("refuses an image that would unpack to gigabytes, and an empty one", () => {
    expect(previewOf("a.png", png(60_000, 60_000))).toBeUndefined();
    expect(previewOf("a.png", png(0xffffffff, 1))).toBeUndefined();
    expect(previewOf("a.gif", gif(1, 1, gifFrame(60_000, 60_000)))).toBeUndefined();
    expect(previewOf("a.gif", gif(0, 5))).toBeUndefined();
    expect(previewOf("a.jpg", jpeg(8000, 6000))).toBeDefined();
  });

  it("shows plain text, and what hides in it", () => {
    const text = (name: string, content: string) =>
      previewOf(name, new TextEncoder().encode(content));
    expect(text("Codes.txt", "ä1\r\n\tb2")).toEqual({ kind: "text", text: "ä1\r\n\tb2" });
    expect(text("Codes.txt", "")).toEqual({ kind: "text", text: "" });
    expect(text("a.sh", "rm \u202etxt.a\u200b")).toEqual({
      kind: "text",
      text: "rm ⟨U+202E⟩txt.a⟨U+200B⟩",
    });
    expect(text("a.txt", "Konto\u3164\u2764\ufe0f")).toEqual({
      kind: "text",
      text: "Konto⟨U+3164⟩\u2764\ufe0f",
    });
    expect(text("a.txt", "x\0y")).toBeUndefined();
    expect(text("a.txt", "x\u001b[2J")).toBeUndefined();
    expect(text("unbekannt.bin", "nur Text")).toBeUndefined();
    expect(previewOf("a.txt", new Uint8Array([0xc3, 0x28]))).toBeUndefined();
    expect(text("a.txt", "x".repeat(256 * 1024 + 1))).toBeUndefined();
  });

  it("is offered only where the name promises an image or text", () => {
    expect(["a.PNG", "b.jpeg", "c.webp", "d.gif", "e.txt", "f.pem"].every(mayPreview)).toBe(true);
    expect(["a.svg", "b.html", "c.pdf", "d.png.exe", "e", "f.xml"].some(mayPreview)).toBe(false);
  });
});
