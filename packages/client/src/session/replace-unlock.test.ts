import { type RenewalUpload, unlockToWire } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { createApi } from "./api.ts";

// P-12 and issue #248: the new unlock ways go out with the account state, and the answer says
// whether another device wrote that state first
const SERVER = "https://kennwort.example";
const upload: RenewalUpload = {
  accountSalt: new Uint8Array(16).fill(1),
  loginPublicKey: new Uint8Array(32).fill(2),
  recoveryLoginPublicKey: new Uint8Array(32).fill(3),
  unlock: { passphrase: new Uint8Array(73).fill(4), recovery: new Uint8Array(73).fill(5) },
  state: new Uint8Array(60).fill(6),
  stateCounter: 7,
  proof: new Uint8Array(65).fill(8),
};

describe("replaceUnlock", () => {
  it("sends every new value and the account state with its counter", async () => {
    const sent: unknown[] = [];
    const send = (async (url: string, init: RequestInit) => {
      sent.push([init.method, url, JSON.parse(String(init.body))]);
      return Response.json({ stored: true });
    }) as unknown as typeof fetch;
    expect(await createApi(send, SERVER).replaceUnlock("t", upload)).toBe("ok");
    expect(sent).toEqual([["PUT", "/api/account/unlock", unlockToWire(upload)]]);
  });

  it("tells a state written meanwhile from any other failure", async () => {
    const answered = (status: number) =>
      createApi((async () => Response.json({}, { status })) as unknown as typeof fetch, SERVER);
    expect(await answered(409).replaceUnlock("t", upload)).toBe("stale");
    for (const status of [400, 403])
      expect(await answered(status).replaceUnlock("t", upload)).toBe("failed");
  });

  it("says when it is open whether the server took them (#322)", async () => {
    const away = createApi(
      (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch,
      SERVER,
    );
    expect(await away.replaceUnlock("t", upload)).toBe("unreachable");
    // A proxy in front of the server answers so when the server's own answer got lost
    for (const status of [500, 502, 504]) {
      const proxy = (async () => new Response("", { status })) as unknown as typeof fetch;
      expect(await createApi(proxy, SERVER).replaceUnlock("t", upload)).toBe("unreachable");
    }
  });
});
