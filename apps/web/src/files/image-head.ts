/**
 * What an image file is, read off its bytes and never off its name or the type someone gave it
 * (#195, P-29), and how many pixels it claims: an image of a few bytes can unpack to gigabytes, so
 * the size is looked at before anything decodes it. A file may claim one size here and another
 * there, and decoders differ in whom they believe. So all claims must fit the first one, and what
 * leaves room for two readings is no image here; it can still be saved. PNG (W3C PNG, 5 and 11),
 * GIF (GIF89a, 17 to 27), WebP (RFC 9649) and JPEG (ITU T.81, B.1 and B.2).
 */
type Size = { width: number; height: number };
type Place = { left: number; top: number };
export type ImageHead = Size & { type: string };

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const same = (a: Size | undefined, b: Size) => a?.width === b.width && a.height === b.height;
const fits = (part: Size & Place, whole: Size) =>
  part.left + part.width <= whole.width && part.top + part.height <= whole.height;

/** The chunks of a PNG up to IEND, with where their data starts; throws when one is cut off */
function* pngChunks(bytes: Uint8Array) {
  const at = view(bytes);
  const found = { offset: 8, name: "" };
  while (found.name !== "IEND") {
    const length = at.getUint32(found.offset);
    found.name = ascii(bytes, found.offset + 4, 4);
    yield { name: found.name, length, data: found.offset + 8 };
    found.offset += 12 + length;
    // The checksum, so the whole chunk, is there
    at.getUint8(found.offset - 1);
  }
}
const png = (bytes: Uint8Array): ImageHead | undefined => {
  if (ascii(bytes, 0, 8) !== "\x89PNG\r\n\x1a\n") return undefined;
  const at = view(bytes);
  const [head, ...rest] = [...pngChunks(bytes)];
  if (head?.name !== "IHDR" || head.length !== 13) return undefined;
  const size = { width: at.getUint32(16), height: at.getUint32(20) };
  // The pictures of an animated one (APNG) stay within it, and it has one head only
  const inside = rest.every(({ name, length, data }) => {
    if (name !== "fcTL") return name !== "IHDR";
    const picture = { width: at.getUint32(data + 4), height: at.getUint32(data + 8) };
    const place = { left: at.getUint32(data + 12), top: at.getUint32(data + 16) };
    return length === 26 && fits({ ...picture, ...place }, size);
  });
  return inside ? { type: "image/png", ...size } : undefined;
};

/** How many bytes a GIF's colour table takes, by the byte that announces it */
const colours = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
/** Every picture of a GIF up to its end; undefined for a block it does not have */
function* gifPictures(bytes: Uint8Array): Generator<(Size & Place) | undefined> {
  const at = view(bytes);
  const found = { offset: 13 + colours(at.getUint8(10)) };
  const skipData = () => {
    while (at.getUint8(found.offset) !== 0) found.offset += 1 + at.getUint8(found.offset);
    found.offset += 1;
  };
  while (at.getUint8(found.offset) !== 0x3b) {
    const block = at.getUint8(found.offset);
    if (block === 0x2c) {
      const [left = 0, top = 0, width = 0, height = 0] = [1, 3, 5, 7].map((n) =>
        at.getUint16(found.offset + n, true),
      );
      yield { left, top, width, height };
      found.offset += 11 + colours(at.getUint8(found.offset + 9));
    } else if (block === 0x21) found.offset += 2;
    else return yield undefined;
    skipData();
  }
}
const gif = (bytes: Uint8Array): ImageHead | undefined => {
  if (!["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6))) return undefined;
  const size = { width: view(bytes).getUint16(6, true), height: view(bytes).getUint16(8, true) };
  const pictures = [...gifPictures(bytes)];
  const inside = pictures.every((picture) => picture && fits(picture, size));
  return inside && pictures.length > 0 ? { type: "image/gif", ...size } : undefined;
};

const uint24 = (at: DataView, offset: number) =>
  at.getUint16(offset, true) + at.getUint8(offset + 2) * 65536;
type Chunk = { name: string; data: Uint8Array };
/** The chunks of a WebP or of one of its pictures, padded to an even length; throws when one is cut off */
const riffChunks = (bytes: Uint8Array): Chunk[] => {
  const chunks: Chunk[] = [];
  const found = { offset: 0 };
  while (found.offset < bytes.length) {
    const start = found.offset;
    const length = view(bytes).getUint32(start + 4, true);
    found.offset = start + 8 + length + (length % 2);
    if (found.offset > bytes.length) throw new RangeError("cut off");
    const data = bytes.subarray(start + 8, start + 8 + length);
    chunks.push({ name: ascii(bytes, start, 4), data });
  }
  return chunks;
};
/** The size the image data itself has, lossless or lossy; undefined for data that has none */
const webpData = ({ name, data }: Chunk): Size | undefined => {
  const at = view(data);
  if (name === "VP8L" && at.getUint8(0) === 0x2f) {
    const bits = at.getUint32(1, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (name === "VP8 " && ascii(data, 3, 3) === "\x9d\x01\x2a")
    return { width: at.getUint16(6, true) & 0x3fff, height: at.getUint16(8, true) & 0x3fff };
  return undefined;
};
const isData = (chunk: Chunk) => chunk.name === "VP8L" || chunk.name === "VP8 ";
/** A picture of an animation: within the whole, and its data as large as it says */
const isInside = ({ data }: Chunk, whole: Size) => {
  const at = view(data);
  const picture = { width: uint24(at, 6) + 1, height: uint24(at, 9) + 1 };
  const place = { left: 2 * uint24(at, 0), top: 2 * uint24(at, 3) };
  const inner = riffChunks(data.subarray(16)).filter(isData);
  return (
    fits({ ...picture, ...place }, whole) && inner.every((one) => same(webpData(one), picture))
  );
};
const webp = (bytes: Uint8Array): ImageHead | undefined => {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return undefined;
  if (view(bytes).getUint32(4, true) + 8 !== bytes.length) return undefined;
  const [head, ...rest] = riffChunks(bytes.subarray(12));
  if (!head) return undefined;
  const at = view(head.data);
  const size =
    head.name === "VP8X" ? { width: uint24(at, 4) + 1, height: uint24(at, 7) + 1 } : webpData(head);
  if (!size) return undefined;
  const inside = rest.every((chunk) => {
    if (chunk.name === "ANMF") return isInside(chunk, size);
    return isData(chunk) ? same(webpData(chunk), size) : chunk.name !== "VP8X";
  });
  return inside ? { type: "image/webp", ...size } : undefined;
};

/** The markers that start a frame and name its size: all SOFn but DHT, JPG and DAC between them */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
/**
 * What may stand before the frame, each with its length: DHT, DAC, DQT, DRI, APPn and COM. Others
 * have no length (TEM, RSTn, SOI, EOI) or no meaning; a decoder goes on after them where it likes
 */
const mayPrecede = (marker: number) =>
  [0xc4, 0xcc, 0xdb, 0xdd, 0xfe].includes(marker) || (marker >= 0xe0 && marker <= 0xef);
/** From one segment of a JPEG to the next, until the one that names the size */
const jpegSize = (bytes: Uint8Array): Size | undefined => {
  const at = view(bytes);
  const found = { offset: 2 };
  while (at.getUint8(found.offset) === 0xff) {
    const marker = at.getUint8(found.offset + 1);
    if (isFrame(marker))
      return { width: at.getUint16(found.offset + 7), height: at.getUint16(found.offset + 5) };
    if (marker !== 0xff && !mayPrecede(marker)) return undefined;
    // Any number of 0xff may fill up before a marker; a length counts its own two bytes
    const length = marker === 0xff ? -1 : at.getUint16(found.offset + 2);
    if (length === 0 || length === 1) return undefined;
    found.offset += 2 + length;
  }
  return undefined;
};
const jpeg = (bytes: Uint8Array): ImageHead | undefined => {
  if (ascii(bytes, 0, 3) !== "\xff\xd8\xff") return undefined;
  const size = jpegSize(bytes);
  return size && { type: "image/jpeg", ...size };
};

/** Type and size of a PNG, JPEG, WebP or GIF; undefined for anything else, also for a cut one */
export const imageHead = (bytes: Uint8Array): ImageHead | undefined => {
  try {
    return png(bytes) ?? gif(bytes) ?? webp(bytes) ?? jpeg(bytes);
  } catch (error) {
    // Reading past the end: cut off
    if (error instanceof RangeError) return undefined;
    throw error;
  }
};
