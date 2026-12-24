/**
 * The recovery kit as a printable page (P-12): company, server address, account ID, Secret Key and
 * Recovery Key, and a QR code that signs a new device in. The QR code holds address, account ID and Secret
 * Key only, never the Recovery Key, and puts them in the link's fragment, which no server sees.
 */
import { encode } from "uqr";
import { A4, type Mark, pdfDocument } from "./pdf.ts";

export type KitTexts = {
  title: string;
  intro: string;
  company: string;
  server: string;
  account: string;
  accountFor: string;
  secretKey: string;
  secretKeyFor: string;
  recoveryKey: string;
  recoveryKeyFor: string;
  created: string;
  qr: string;
  keep: string;
};

export type KitContent = {
  /** The company's signed name, a neutral text where nobody signed one, no line while unknown */
  company: string | undefined;
  server: string;
  accountId: string;
  secretKey: string;
  recoveryKey: string;
  created: string;
  texts: KitTexts;
};

/** One line of the kit: its name, what it is for where that needs saying, and the value */
export type KitField = { label: string; purpose?: string; value: string };

/** What the kit lists, in the same order in the PDF and on the printed sheet (kit-sheet.tsx) */
export const kitFields = ({ texts, ...kit }: KitContent): KitField[] => [
  ...(kit.company === undefined ? [] : [{ label: texts.company, value: kit.company }]),
  { label: texts.server, value: kit.server },
  { label: texts.account, purpose: texts.accountFor, value: kit.accountId },
  { label: texts.secretKey, purpose: texts.secretKeyFor, value: kit.secretKey },
  { label: texts.recoveryKey, purpose: texts.recoveryKeyFor, value: kit.recoveryKey },
  { label: texts.created, value: kit.created },
];

const MARGIN = 56;
const QR_SIZE = 150;

/** The link the QR code opens: the unlock page of this server, prefilled from the fragment */
export const deviceLink = (server: string, accountId: string, secretKey: string) =>
  `${server.replace(/\/+$/, "")}/unlock#${new URLSearchParams({ account: accountId, secret: secretKey })}`;

/** Breaks text into lines of at most `width` characters at spaces (Helvetica, roughly) */
export const wrap = (text: string, width: number) => {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= width)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
};

const paragraph = (text: string, top: number, size: number): Mark[] =>
  wrap(text, Math.floor((A4.width - 2 * MARGIN) / (size * 0.5))).map((line, index) => ({
    kind: "text",
    x: MARGIN,
    y: top - index * size * 1.4,
    size,
    font: "sans",
    text: line,
  }));

const VALUE_SIZE = 12;
// Every Courier glyph is 600/1000 em wide (Adobe Core 14 metrics), so this is exact
const VALUE_CHARS = Math.floor((A4.width - 2 * MARGIN) / (0.6 * VALUE_SIZE));

/** Cuts a value without spaces (an address, a key) into lines that fit between the margins */
export const chunk = (value: string, width: number) =>
  value.length === 0
    ? [""]
    : Array.from({ length: Math.ceil(value.length / width) }, (_, index) =>
        value.slice(index * width, (index + 1) * width),
      );

const PURPOSE_SIZE = 9;

/**
 * A label, what it is for and its value, each on as many lines as it needs; returns the marks and
 * the next top
 */
const field = (shown: KitField, top: number): { marks: Mark[]; next: number } => {
  const lines = chunk(shown.value, VALUE_CHARS);
  const purpose = shown.purpose ? paragraph(shown.purpose, top - 13, PURPOSE_SIZE) : [];
  const valueTop = (purpose.at(-1)?.y ?? top) - 17;
  return {
    marks: [
      { kind: "text", x: MARGIN, y: top, size: 9, font: "sans-bold", text: shown.label },
      ...purpose,
      ...lines.map(
        (line, index): Mark => ({
          kind: "text",
          x: MARGIN,
          y: valueTop - index * 15,
          size: VALUE_SIZE,
          font: "mono",
          text: line,
        }),
      ),
    ],
    next: valueTop - (lines.length - 1) * 15 - 27,
  };
};

/** Dark modules as one rectangle per run in a row: fewer marks, no seams between neighbours */
export const qrMarks = (text: string, x: number, top: number, size: number): Mark[] => {
  const qr = encode(text, { ecc: "M", border: 2 });
  const module = size / qr.size;
  return qr.data.flatMap((row, r) =>
    runs(row).map(
      ([start, length]): Mark => ({
        kind: "rect",
        x: x + start * module,
        y: top - (r + 1) * module,
        width: length * module,
        height: module,
        gray: 0,
      }),
    ),
  );
};

/** [start, length] of each run of dark modules */
export const runs = (row: readonly boolean[]) => {
  const found: [number, number][] = [];
  row.forEach((dark, index) => {
    if (!dark) return;
    const last = found.at(-1);
    if (last && last[0] + last[1] === index) last[1] += 1;
    else found.push([index, 1]);
  });
  return found;
};

export const kitMarks = (kit: KitContent): Mark[] => {
  const { texts } = kit;
  const top = A4.height - MARGIN;
  const intro = paragraph(texts.intro, top - 34, 10);
  const fields = kitFields(kit).reduce(
    (placed, shown) => {
      const { marks, next } = field(shown, placed.next);
      return { marks: [...placed.marks, ...marks], next };
    },
    { marks: [] as Mark[], next: (intro.at(-1)?.y ?? top) - 32 },
  );
  const qrTop = fields.next - 4;
  return [
    { kind: "text", x: MARGIN, y: top, size: 22, font: "sans-bold", text: texts.title },
    ...intro,
    ...fields.marks,
    ...qrMarks(deviceLink(kit.server, kit.accountId, kit.secretKey), MARGIN, qrTop, QR_SIZE),
    ...paragraph(texts.qr, qrTop - QR_SIZE - 16, 9),
    ...paragraph(texts.keep, MARGIN + 24, 9),
  ];
};

export const kitPdf = (kit: KitContent) => pdfDocument(kitMarks(kit), kit.texts.title);
