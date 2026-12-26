import { describe, expect, it, vi } from "vitest";
import { serverApiFor } from "./server-api.ts";

const SERVER = "https://kennwort.weber-haustechnik.test";
const ok = () => vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({}));

describe("the server's API in the extension", () => {
  it("names the device and signs in at the connected server", async () => {
    const send = ok();
    const api = serverApiFor(
      send,
      "Chrome · Linux · Extension",
    )({
      server: SERVER,
      accountId: new Uint8Array(16),
      secretKey: new Uint8Array(16),
      deviceId: new Uint8Array(16).fill(1),
    });
    // What sign-in signatures name (P-02)
    expect(api.server).toBe(SERVER);
    await api.keys("token-1");
    const [url, init] = send.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${SERVER}/api/account/keys`);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer token-1");
    expect(headers.get("x-kennwort-device")).toBe("AQEBAQEBAQEBAQEBAQEBAQ");
    expect(decodeURIComponent(headers.get("x-kennwort-device-name") ?? "")).toBe(
      "Chrome · Linux · Extension",
    );
  });
});
