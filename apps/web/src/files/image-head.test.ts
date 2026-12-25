// An image that says it is small and unpacks to gigabytes (#195, P-29): no place in the file may
// claim another size than the one the limit looks at
import { describe, expect, it } from "vitest";
import { imageHead } from "./image-head.ts";
import {
  bytes,
  gif,
  gifFrame,
  jpeg,
  jpegFrame,
  lossless,
  lossy,
  png,
  pngChunk,
  pngFrame,
  pngHead,
  riff,
  webpCanvas,
  webpChunk,
  webpFrame,
} from "./images.test-kit.ts";

const extended = (w: number, h: number) => riff(webpCanvas(w, h), lossy(w, h));
const simple = (w: number, h: number) => riff(lossless(w, h));
const refused = (cases: Record<string, Uint8Array>) => {
  for (const [name, file] of Object.entries(cases)) expect(imageHead(file), name).toBeUndefined();
};

describe("the head of an image", () => {
  it("tells type and size of what the app shows", () => {
    for (const [type, make] of [
      ["image/png", png],
      ["image/gif", gif],
      ["image/webp", extended],
      ["image/webp", simple],
      ["image/webp", (w: number, h: number) => riff(lossy(w, h))],
      ["image/jpeg", jpeg],
    ] as const)
      expect(imageHead(make(1200, 800)), type).toEqual({ type, width: 1200, height: 800 });
  });

  it("is none for anything cut off or unknown, and never throws", () => {
    for (const make of [png, gif, extended, simple]) {
      const whole = make(4, 4);
      for (const length of whole.keys())
        expect(imageHead(whole.subarray(0, length)), `${length}`).toBeUndefined();
    }
    const whole = jpeg(4, 4);
    for (const length of whole.keys())
      expect(() => imageHead(whole.subarray(0, length))).not.toThrow();
    refused({
      sound: bytes("RIFF", [4, 0, 0, 0], "WAVE"),
      "no data": riff(webpChunk("ALPH", [0, 0, 0, 0])),
      "nothing in it": riff(),
      "a jpeg without a frame": bytes([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0x41]),
    });
  });

  it("takes animations whose pictures stay within the image", () => {
    const size = { width: 8, height: 6 };
    expect(imageHead(png(8, 6, pngFrame(8, 6), pngFrame(4, 4, 4, 2)))).toMatchObject(size);
    expect(imageHead(gif(8, 6, gifFrame(8, 6), gifFrame(4, 4, 4, 2)))).toMatchObject(size);
    const frames = [webpFrame(8, 6, lossy(8, 6)), webpFrame(4, 4, lossless(4, 4), 2, 1)];
    expect(imageHead(riff(webpCanvas(8, 6), ...frames))).toMatchObject(size);
  });
});

describe("an image that claims two sizes", () => {
  it("is refused as a JPEG with markers a decoder reads otherwise", () => {
    // Read as if it had a length, TEM jumps over the real frame to a small one far behind
    const jump = bytes(
      [0xff, 0xd8, 0xff, 0x01, 0xff, 0xef, 0, 4, 0, 0],
      jpegFrame(60_000, 60_000),
      Array.from({ length: 0xffef + 4 - 10 - 19 }, () => 0),
      jpegFrame(1, 1),
    );
    refused({ jump });
    // Stuffed, TEM, RSTn, a second SOI, EOI, SOS before any frame, DNL, JPG, reserved
    const odd = [0, 1, 0x02, 0xbf, 0xc8, 0xd0, 0xd7, 0xd8, 0xd9, 0xda, 0xdc, 0xde, 0xf0, 0xfd];
    for (const marker of odd) refused({ [`${marker}`]: jpeg(4, 4, [0xff, marker, 0, 4, 0, 0]) });
    for (const length of [0, 1]) refused({ length: jpeg(4, 4, [0xff, 0xe1, 0, length]) });
    refused({ "bytes between segments": jpeg(4, 4, [0x20]) });
  });

  it("is refused as a GIF with a picture beyond its screen, whichever picture it is", () => {
    refused({
      first: gif(1, 1, gifFrame(60_000, 60_000)),
      second: gif(4, 4, gifFrame(4, 4), gifFrame(60_000, 60_000)),
      wide: gif(4, 4, gifFrame(4, 4, 1, 0)),
      high: gif(4, 4, gifFrame(4, 4, 0, 1)),
      "an unknown block": gif(4, 4, gifFrame(4, 4), [0, 0]),
      "no picture": gif(4, 4, []),
    });
  });

  it("is refused as a PNG with a second head or a picture beyond it", () => {
    refused({
      "second head": png(1, 1, pngHead(60_000, 60_000)),
      "large picture": png(1, 1, pngFrame(60_000, 60_000)),
      wide: png(4, 4, pngFrame(4, 4, 1, 0)),
      high: png(4, 4, pngFrame(4, 4, 0, 1)),
      "a picture without its place": png(4, 4, pngChunk("fcTL", [0, 0, 0, 0])),
      "a head that is not the first": bytes([0x89], "PNG\r\n\x1a\n", pngChunk("tEXt"), [
        ...pngHead(4, 4),
        ...pngChunk("IEND"),
      ]),
    });
  });

  it("is refused as a WebP whose data is not as large as it says", () => {
    const canvas = webpCanvas(4, 4);
    refused({
      lossy: riff(webpCanvas(1, 1), lossy(16_000, 16_000)),
      lossless: riff(webpCanvas(1, 1), lossless(16_000, 16_000)),
      smaller: riff(canvas, lossy(4, 3)),
      unknown: riff(canvas, webpChunk("VP8 ", [0, 0, 0, 0, 0, 0, 4, 0, 4, 0])),
      "second canvas": riff(webpCanvas(1, 1), webpCanvas(16_000, 16_000)),
      "second data": riff(lossy(1, 1), lossless(16_000, 16_000)),
      "large picture": riff(canvas, webpFrame(16_000, 16_000, lossy(16_000, 16_000))),
      "large data in a picture": riff(canvas, webpFrame(4, 4, lossy(16_000, 16_000))),
      wide: riff(canvas, webpFrame(4, 4, lossy(4, 4), 1, 0)),
      high: riff(canvas, webpFrame(4, 4, lossy(4, 4), 0, 1)),
      "more behind its end": bytes([...riff(lossy(1, 1))], lossy(16_000, 16_000)),
    });
  });
});
