// Files for the e2e tests (#195), made here byte by byte: Weber Haustechnik's photo and lists
import { deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

const crcTable = Array.from({ length: 256 }, (_, n) =>
  Array.from({ length: 8 }).reduce<number>((c) => (c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1), n),
);
const crc = (bytes: Buffer) =>
  (bytes.reduce((c, byte) => (crcTable[(c ^ byte) & 255] ?? 0) ^ (c >>> 8), 0xffffffff) ^
    0xffffffff) >>>
  0;
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([length, body, sum]);
};

/** A plain image in one colour */
export const png = (width: number, height: number, [r, g, b]: [number, number, number]) => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3)]);
  for (let x = 0; x < width; x++) line.set([r, g, b], 1 + x * 3);
  const pixels = Buffer.concat(Array.from({ length: height }, () => line));
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

export type TestFile = { name: string; mimeType: string; buffer: Buffer };
export const textFile = (name: string, text: string, mimeType = "text/plain"): TestFile => ({
  name,
  mimeType,
  buffer: Buffer.from(text),
});

export const filesCard = (page: Page) => page.getByRole("region", { name: "Dateien" });

/** Chooses files as a person does, in the browser's own dialog */
export const attach = async (page: Page, files: TestFile[]) => {
  const choosing = page.waitForEvent("filechooser");
  await filesCard(page).getByRole("button", { name: "Datei hinzufügen" }).click();
  await (await choosing).setFiles(files);
};
