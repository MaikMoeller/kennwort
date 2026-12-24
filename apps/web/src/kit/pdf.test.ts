import { describe, expect, it } from "vitest";
import { literal, pdfDocument, textString } from "./pdf.ts";

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe("pdfDocument", () => {
  const file = text(
    pdfDocument(
      [
        { kind: "text", x: 56, y: 700.555, size: 12, font: "mono", text: "K1-ABC (Test) \\" },
        { kind: "rect", x: 1, y: 2, width: 3, height: 4, gray: 0 },
      ],
      "Recovery-Kit",
    ),
  );

  it("is a PDF 1.4 file whose cross-reference table points at each object", () => {
    expect(file.startsWith("%PDF-1.4\n")).toBe(true);
    expect(file.endsWith("%%EOF\n")).toBe(true);
    const xref = Number(file.match(/startxref\n(\d+)\n/)?.[1]);
    expect(file.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...file.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(offsets).toHaveLength(8);
    offsets.forEach((offset, index) => {
      expect(file.slice(offset).startsWith(`${index + 1} 0 obj\n`)).toBe(true);
    });
    expect(file).toContain("/Size 9 /Root 1 0 R /Info 5 0 R");
  });

  it("gives the content stream its exact length and draws text and rectangles", () => {
    const length = Number(file.match(/<< \/Length (\d+) >>\nstream\n/)?.[1]);
    const start = file.indexOf("stream\n") + "stream\n".length;
    expect(file.slice(start + length)).toMatch(/^\nendstream/);
    expect(file).toContain("BT /F3 12 Tf 56 700.56 Td (K1-ABC \\(Test\\) \\\\) Tj ET");
    expect(file).toContain("0 g 1 2 3 4 re f");
    expect(file).toContain("/Title <FEFF005200650063006F0076006500720079002D004B00690074>");
    for (const font of ["Helvetica", "Helvetica-Bold", "Courier"])
      expect(file).toContain(`/BaseFont /${font} /Encoding /WinAnsiEncoding`);
  });
});

describe("literal", () => {
  it("escapes what PDF strings need and keeps umlauts as WinAnsi bytes", () => {
    expect(literal("a(b)c\\")).toBe("(a\\(b\\)c\\\\)");
    expect(literal("Schlüssel ä ß")).toBe("(Schl\\374ssel \\344 \\337)");
    expect(literal("tab\there")).toBe("(tab\\011here)");
    expect(literal("€ – „x“ 🔑")).toBe("(\\200 \\226 \\204x\\223 ?)");
    expect(literal("\u0080\u009f")).toBe("(??)");
    expect(literal("~ ")).toBe("(~ )");
  });

  // #178: the kit prints the company's name, which may hold any letter
  it("prints every letter WinAnsi has beyond Latin-1", () => {
    expect(literal("ŠšŽžŒœŸ")).toBe("(\\212\\232\\216\\236\\214\\234\\237)");
  });

  it("falls back to the base letter for the others, and to ? where there is none", () => {
    expect(literal("Şahin Bau")).toBe("(Sahin Bau)");
    // ó is WinAnsi and stays, Ł and ź are not
    expect(literal("Kowalczyk-Łódź")).toBe("(Kowalczyk-L\\363dz)");
    expect(literal("Yıldız İnşaat Đuro đł Ệ")).toBe("(Yildiz Insaat Duro dl E)");
    expect(literal("GROẞMANN")).toBe("(GRO\\337MANN)");
    // The same letters typed as base letter and accent
    expect(literal("Şahin Müller".normalize("NFD"))).toBe("(Sahin M\\374ller)");
    expect(literal("Иван й 建 🔑")).toBe("(???? ? ? ?)");
  });

  it("changes no character of a key or an address", () => {
    const codes = "K1-0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U/abcdefghijklmnopqrstuvwxyz_:.#?&%@+";
    expect(literal(codes)).toBe(`(${codes})`);
  });
});

describe("textString", () => {
  // Review of K-303: WinAnsi in /Title showed the en dash as "OE" (PDFDocEncoding)
  it("writes UTF-16BE with a byte order mark, surrogate pairs included", () => {
    expect(textString("Kennwort – Kit")).toBe(
      "<FEFF004B0065006E006E0077006F00720074002020130020004B00690074>",
    );
    expect(textString("ä🔑")).toBe("<FEFF00E4D83DDD11>");
    expect(textString("")).toBe("<FEFF>");
  });
});
