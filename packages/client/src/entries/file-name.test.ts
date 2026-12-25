// The name of an attached file comes from someone else (#195, P-29): what an attacker would put in it
import { describe, expect, it } from "vitest";
import { safeFileName } from "./file-name.ts";

const safe = (name: string) => safeFileName(name, "Datei");

describe("the name a file is shown and saved under", () => {
  it("keeps an ordinary name as it is", () => {
    for (const name of [
      "Vertrag Weber Haustechnik 2026.pdf",
      "Prüfbericht (Heizung) – Büro.pdf",
      "backup.tar.gz",
      "ohne Endung",
      ".env",
      "証明書.p12",
      "contact.pdf",
      "nulltarif.txt",
      "Com10.txt",
    ])
      expect(safe(name)).toBe(name);
  });

  it("never leaves the folder for downloads", () => {
    expect(safe("../../.ssh/authorized_keys")).toBe("authorized_keys");
    expect(safe("C:\\Windows\\System32\\evil.dll")).toBe("evil.dll");
    expect(safe("/etc/passwd")).toBe("passwd");
    // The separator only appears once what hides it is gone
    expect(safe("a\u0000/\u202eb.txt")).toBe("b.txt");
    for (const name of ["..", ".", "...", "../", "/", "\\", "", "   ", "\u202e", "a/.. "])
      expect(safe(name), JSON.stringify(name)).toBe("Datei");
  });

  it("shows every ending, and in the order it is", () => {
    expect(safe("Rechnung.pdf.exe")).toBe("Rechnung.pdf.exe");
    expect(safe("Rechnung\u202efdp.exe")).toBe("Rechnungfdp.exe");
    expect(safe("Foto\u2066gpj\u2069.scr")).toBe("Fotogpj.scr");
    expect(safe("Rechnung.pdf\u200b\u200b.exe")).toBe("Rechnung.pdf.exe");
    // Letters a device shows nothing for, and the empty Braille pattern
    for (const letter of ["\u3164", "\u115f", "\u1160", "\uffa0", "\ufe0f", "\u034f", "\u{e0100}"])
      expect(safe(`Rechnung.pdf${letter.repeat(60)}.exe`)).toBe("Rechnung.pdf.exe");
    expect(safe(`Rechnung.pdf${"\u2800".repeat(60)}.exe`)).toBe("Rechnung.pdf .exe");
    expect(safe("\u3164\u2800")).toBe("Datei");
    // Pushed out of sight with spaces of any width
    expect(safe(`Rechnung.pdf${" \u00a0\u2003".repeat(60)}.exe`)).toBe("Rechnung.pdf .exe");
    // Windows would drop the dots and spaces, and run it
    expect(safe("setup.exe. . ")).toBe("setup.exe");
  });

  it("has no line break and no control character, so it stays one line", () => {
    expect(safe("a\r\nSet-Cookie: x\u2028y\u0085z.txt")).toBe("aSet-Cookie_ xyz.txt");
    expect(safe("\ud800a.txt")).toBe("a.txt");
  });

  it("is no device and has nothing Windows refuses", () => {
    expect(safe("CON")).toBe("_CON");
    expect(safe("nul.txt")).toBe("_nul.txt");
    expect(safe("aux .pdf")).toBe("_aux .pdf");
    expect(safe("COM1.pdf.exe")).toBe("_COM1.pdf.exe");
    expect(safe("lpt³")).toBe("_lpt³");
    expect(safe('Angebot: "Bad" <2>?*|.pdf')).toBe("Angebot_ _Bad_ _2____.pdf");
    // An alternate data stream of NTFS
    expect(safe("Vertrag.pdf:evil.exe")).toBe("Vertrag.pdf_evil.exe");
  });

  it("shortens a long name in its middle, by its bytes, and keeps the endings", () => {
    const long = safe(`${"ä".repeat(400)}.pdf.exe`);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(200);
    expect(long).toMatch(/^ä+…ä+\.pdf\.exe$/);
    const emoji = safe(`${"🔧".repeat(200)}.pdf`);
    expect(new TextEncoder().encode(emoji).length).toBeLessThanOrEqual(200);
    expect(emoji.isWellFormed()).toBe(true);
    const whole = "a".repeat(196);
    expect(safe(`${whole}.pdf`)).toBe(`${whole}.pdf`);
  });
});
