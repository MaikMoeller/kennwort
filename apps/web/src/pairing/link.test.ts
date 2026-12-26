import { encodeBytes } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { linkRefusal, pairingLink, readPairingLink } from "./link.ts";

const fingerprint = new Uint8Array(32).fill(1);
const secret = new Uint8Array(32).fill(2);
const server = "https://kennwort.weber-haustechnik.de";
const pairing = { id: "AbC_-123", fingerprint, secret, server };

describe("the pairing link", () => {
  it("puts ID, fingerprint and secret in the fragment of the /link page of the server that serves this page", () => {
    const link = pairingLink(pairing, server);
    const url = new URL(link);
    expect(url.origin).toBe(server);
    expect(url.pathname).toBe("/link");
    expect(url.search).toBe("");
    expect(new URLSearchParams(url.hash.slice(1)).get("r")).toBe(encodeBytes(secret));
  });

  // A foreign server the mobile app is connected to must not get the secret from a camera app
  it("attack: names no address to open where another page shows it", () => {
    for (const page of [undefined, "https://tauri.localhost", "tauri://localhost"]) {
      const link = pairingLink({ ...pairing, server: "https://evil.example" }, page);
      expect(link).toMatch(/^kennwort:link#id=/);
      expect(readPairingLink(link)).toEqual({ ...pairing, server: "https://evil.example" });
    }
  });

  it("reads back what it wrote, from the whole link or just the fragment", () => {
    const link = pairingLink(pairing);
    expect(readPairingLink(link)).toEqual(pairing);
    expect(readPairingLink(new URL(link).hash)).toEqual(pairing);
    expect(readPairingLink(pairingLink(pairing, server))).toEqual(pairing);
    expect(readPairingLink(`  ${link}\n`)).toEqual(pairing);
  });

  // Review of K-303 (part 4): the QR parser checks the lengths, so core never throws on a bad code
  it("refuses a link with a part missing or of the wrong length", () => {
    const fp = encodeBytes(fingerprint);
    const r = encodeBytes(secret);
    for (const hash of [
      `#fp=${fp}&r=${r}`,
      `#id=x&r=${r}`,
      `#id=x&fp=${fp}`,
      `#id=x&fp=${encodeBytes(new Uint8Array(31))}&r=${r}`,
      `#id=x&fp=${fp}&r=${encodeBytes(new Uint8Array(33))}`,
      `#id=x&fp=nicht-base64!&r=${r}`,
      `#id=x&fp=${fp}&r=${r}&s=${server}/`,
      `#id=x&fp=${fp}&r=${r}&s=`,
      "irgendwas",
      "",
    ])
      expect(readPairingLink(hash)).toBeUndefined();
  });

  it("is answered only by a device connected to the same server", () => {
    expect(linkRefusal(`${server.toUpperCase()}:443/`, pairing)).toBeUndefined();
    for (const own of ["https://evil.example", server.replace("https", "http"), `${server}:8443`])
      expect(linkRefusal(own, pairing)).toBe("other-server");
    expect(linkRefusal("tauri://localhost", pairing)).toBe("other-server");
    const before = readPairingLink(pairingLink(pairing).replace(/&s=.*/, ""));
    expect(before && linkRefusal(server, before)).toBe("link-outdated");
  });
});
