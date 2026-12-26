import {
  createAccount,
  emptyState,
  encodeBytes,
  retiredBoxId,
  sealState,
  toWire,
} from "@kennwort/core";
import { passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it, vi } from "vitest";
import { apiFor, cliDeviceName, withAccount } from "./account.ts";

const noKeeper = { read: () => undefined, keep: () => true };

const device = {
  server: "https://kennwort.weber-haustechnik.test",
  accountId: new Uint8Array(16).fill(7),
  secretKey: new Uint8Array(16).fill(9),
  deviceId: new Uint8Array(16).fill(1),
};

describe("the account of one command", () => {
  it("calls itself CLI in the device list", () => {
    expect(cliDeviceName("linux")).toBe("CLI · Linux");
    expect(cliDeviceName("darwin")).toBe("CLI · macOS");
    expect(cliDeviceName("sunos")).toBe("CLI");
  });

  it("talks only to the device's server and names the device", async () => {
    const send = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({}));
    await apiFor(device, { send, platform: "linux", kept: noKeeper }).keys("token-1");
    const [url, init] = send.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${device.server}/api/account/keys`);
    const headers = new Headers(init?.headers);
    expect(headers.get("x-kennwort-device")).toBe("AQEBAQEBAQEBAQEBAQEBAQ");
    expect(decodeURIComponent(headers.get("x-kennwort-device-name") ?? "")).toBe("CLI · Linux");
  });

  it("is unreachable when the server does not answer", async () => {
    const send = async () => {
      throw new TypeError("offline");
    };
    expect(
      await withAccount(device, "Heizung", { send, platform: "linux", kept: noKeeper }),
    ).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  it("signs the session out when the server signs in but its keys do not open", async () => {
    const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
      passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
    const calls: string[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      calls.push(`${init?.method} ${path}`);
      if (path === "/auth/login-key/challenge")
        return Response.json({
          challengeId: "c-1",
          challenge: encodeBytes(new Uint8Array(32).fill(3)),
          accountSalt: encodeBytes(new Uint8Array(16).fill(4)),
          version: 2,
        });
      if (path === "/auth/login-key/verify") return Response.json({ token: "token-1" });
      if (path === "/api/devices")
        return Response.json({
          devices: [
            { id: "s-1", name: "CLI · Linux", signedInAt: 1, lastSeenAt: 1, current: true },
          ],
        });
      return Response.json({}, { status: 500 });
    };
    const result = await withAccount(device, "Heizung", {
      send,
      platform: "linux",
      kept: noKeeper,
      derive: quick,
    });
    expect(result.ok).toBe(false);
    expect(calls).toContain("DELETE /api/devices/s-1");
  });

  it("opens nothing and signs out when the server plays back a box of AK a new passphrase replaced (issue #185)", async () => {
    const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
      passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
    const made = createAccount("Heizung Wasser Licht Kupfer", emptyState(new Uint8Array(32)), {
      derive: quick,
    });
    const { accountId, accountSalt, keyBlock, state, stateCounter, unlock } = made.upload;
    const calls: string[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      calls.push(`${init?.method} ${path}`);
      if (path === "/auth/login-key/challenge")
        return Response.json({
          challengeId: "c-1",
          challenge: encodeBytes(new Uint8Array(32).fill(3)),
          accountSalt: encodeBytes(accountSalt),
          version: 2,
        });
      // The lying server takes the old passphrase again and serves the box and state of before
      if (path === "/auth/login-key/verify") return Response.json({ token: "token-1" });
      if (path === "/api/account/keys")
        return Response.json({
          ...toWire({ accountId, accountSalt, keyBlock, state }),
          stateCounter,
          unlock: toWire(unlock),
        });
      if (path === "/api/devices")
        return Response.json({
          devices: [
            { id: "s-1", name: "CLI · Linux", signedInAt: 1, lastSeenAt: 1, current: true },
          ],
        });
      return Response.json({}, { status: 500 });
    };
    // What this machine kept after the change: the state that names the box as replaced
    const kept = {
      counter: 1,
      sealed: sealState(made.accountKey, made.accountId, 1, {
        ...made.state,
        retiredUnlock: [retiredBoxId(unlock.passphrase)],
      }),
    };
    const own = { ...device, accountId: made.accountId, secretKey: made.secretKey };
    const result = await withAccount(own, "Heizung Wasser Licht Kupfer", {
      send,
      platform: "linux",
      kept: { read: () => kept, keep: () => true },
      derive: quick,
    });
    expect(result).toEqual({ ok: false, error: "rolled-back" });
    expect(calls).toContain("DELETE /api/devices/s-1");
    // Without the kept state the same answer opens: the check is what refuses it
    const fresh = await withAccount(own, "Heizung Wasser Licht Kupfer", {
      send,
      platform: "linux",
      kept: noKeeper,
      derive: quick,
    });
    expect(fresh.ok || fresh.error).not.toBe("rolled-back");
  });
});
