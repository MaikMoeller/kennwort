// P-01, P-12: a renewal signed for another server, or an account the server knows under other public
// keys, fails without costing the Secret Key that waits on this device
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { renewalCalls } from "@kennwort/client/session/renewal-api.ts";
import { bytes, checkAnswer } from "@kennwort/core";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { device } from "./renewed.test-kit.ts";
import { derive, PASSPHRASE } from "./session.test-kit.ts";
import { breaks, keyOf, unlock, WAITING } from "./waiting-key.test-kit.ts";
import { UNDER_WAY_MS, waitingFor } from "./waiting-key.ts";

it.each(["edPublicKey", "xwingPublicKey"] as const)(
  "attack: an account served under another %s opens with no key and loses none",
  async (name) => {
    const d = await device();
    const { old } = await breaks(d, "answer");
    const waiting = waitingFor(d.storage, d.id);
    d.clock.now += UNDER_WAY_MS;
    const { keys } = d.base;
    d.base.keys = async (token) => {
      const stored = await keys(token);
      return stored && { ...stored, [name]: new Uint8Array(stored[name]?.length ?? 0).fill(1) };
    };
    expect(await unlock(d)).toBe("unexpected");
    expect(d.session.opened()).toBeUndefined();
    expect(keyOf(d)).toEqual(old);
    expect(waitingFor(d.storage, d.id)).toEqual(waiting);
    d.base.keys = keys;
    expect(await unlock(d)).toBe(true);
    expect(keyOf(d)).toEqual(waiting[0]?.secretKey);
    expect(d.storage.getItem(WAITING)).toBeNull();
  },
);

it("a renewal is signed for the connected server; refused elsewhere, both Secret Keys stay", async () => {
  const d = await device();
  const from = d.session.opened();
  const secretKey = d.session.device()?.secretKey;
  if (!from || !secretKey) throw new Error("locked");
  const connected = "https://kennwort.example";
  const checked: string[] = [];
  const { rekey } = renewalCalls(async (_method, _path, body) => {
    const sent = body as Record<string, unknown>;
    const at = (own: string) =>
      checkAnswer(bytes(32).parse(sent.edPublicKey), own, {
        way: "keys",
        signature: bytes(65).parse(sent.signature),
        signedFor: String(sent.server),
        accountId: d.id,
        challenge: bytes(32).parse(sent.loginPublicKey),
      });
    checked.push(at(connected), at("https://other.example"));
    return { status: 409, json: { error: "other-address" } };
  }, connected);
  const waits = d.session.renewal(from.accountId, secretKey, derive);
  const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
  const server = { ...d.base, rekey, auditAction: async () => true };
  expect(await renewKeys(server, from, input)).toEqual({ ok: false, error: "refused" });
  expect(checked).toEqual(["ok", "other-address"]);
  expect(keyOf(d)).toEqual(secretKey);
  expect(waitingFor(d.storage, d.id)).toHaveLength(1);
  d.session.lock();
  flush();
  // The next unlock shows that the old one counts
  expect(await unlock(d)).toBe(true);
  expect(keyOf(d)).toEqual(secretKey);
});
