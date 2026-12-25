// Whole images for the tests (#195), byte by byte, so that each can lie about its size where it likes
export const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...part].map((letter) => letter.charCodeAt(0)) : part,
    ),
  );
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, n >> 8];
const le24 = (n: number) => [...le16(n & 0xffff), n >> 16];
const le32 = (n: number) => be32(n).reverse();

export const pngChunk = (name: string, data: number[] = []) => [
  ...be32(data.length),
  ...bytes(name),
  ...data,
  ...[0, 0, 0, 0],
];
export const pngHead = (w: number, h: number) =>
  pngChunk("IHDR", [...be32(w), ...be32(h), 8, 6, 0, 0, 0]);
/** A picture of an animated PNG */
export const pngFrame = (w: number, h: number, left = 0, top = 0) =>
  pngChunk("fcTL", [...[0, w, h, left, top].flatMap(be32), 0, 1, 0, 10, 0, 0]);
export const png = (w: number, h: number, ...between: number[][]) =>
  bytes(
    [0x89],
    "PNG\r\n\x1a\n",
    pngHead(w, h),
    ...between,
    pngChunk("IDAT", [1]),
    pngChunk("IEND"),
  );

export const gifFrame = (w: number, h: number, left = 0, top = 0) => [
  0x2c,
  ...[left, top, w, h].flatMap(le16),
  // Two colours of its own, then the data in one block
  ...[0x80, 1, 1, 1, 2, 2, 2, 2, 2, 0x44, 1, 0],
];
export const gif = (w: number, h: number, ...pictures: number[][]) =>
  bytes(
    "GIF89a",
    le16(w),
    le16(h),
    [0x80, 0, 0, 0, 0, 0, 255, 255, 255],
    // A comment, as image programs leave one
    [0x21, 0xfe, 2, 0x2c, 0x3b, 0],
    ...(pictures.length > 0 ? pictures : [gifFrame(w, h)]),
    [0x3b],
  );

export const webpChunk = (name: string, data: number[]) => [
  ...bytes(name),
  ...le32(data.length),
  ...data,
  ...(data.length % 2 ? [0] : []),
];
export const riff = (...chunks: number[][]) => {
  const all = chunks.flat();
  return bytes("RIFF", le32(all.length + 4), "WEBP", all);
};
export const webpCanvas = (w: number, h: number) =>
  webpChunk("VP8X", [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);
export const lossless = (w: number, h: number) =>
  webpChunk("VP8L", [0x2f, ...le32(((w - 1) | ((h - 1) << 14)) >>> 0)]);
export const lossy = (w: number, h: number) =>
  webpChunk("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, ...le16(w), ...le16(h)]);
/** A picture of an animated WebP; its place counts in steps of two pixels */
export const webpFrame = (w: number, h: number, data: number[], left = 0, top = 0) =>
  webpChunk("ANMF", [...[left, top, w - 1, h - 1].flatMap(le24), 0, 0, 0, 0, ...data]);

export const jpegFrame = (w: number, h: number) => [
  ...[0xff, 0xc2, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255],
  ...[3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0],
];
/** With an APP0, a DHT after a filled up marker, and what is asked for before the frame */
export const jpeg = (w: number, h: number, ...before: number[][]) =>
  bytes(
    [0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xff, 0xc4, 0, 3, 9],
    ...before,
    jpegFrame(w, h),
  );
