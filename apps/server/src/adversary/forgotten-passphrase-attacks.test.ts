// Issue #248 on the wire: the real server behind a fetch that lies. Jonas forgot his passphrase and
// set a new one with the Recovery Key (P-12); the server plays the box of AK it replaced back, so
// that the forgotten passphrase, which someone else may know, would open the account again. The
// checks of packages/core that every client runs on the answer must notice it (E-07), as after a
// change in the settings (passphrase-attacks.test.ts).
import { afterAll, describe, expect, it } from "bun:test";
import {
  encodeBytes,
  isRetiredBox,
  mergeStates,
  type Stored,
  StoredWire,
  signInWithPassphrase,
  unlockWithPassphrase,
} from "@kennwort/core";
import { lyingFetch, type Rewrite } from "@kennwort/core/adversary";
import { putRenewal, renewalOf } from "../testing/forgotten-passphrase.ts";
import { quick } from "../testing/owner-with-keys.ts";
import { NEW, OLD, owner, storedOf } from "../testing/passphrase-setup.ts";

const o = await owner();
const { accountId, secretKey, accountKey } = o.owner;
/** What the server held before: a malicious one keeps it */
const old = await storedOf(o, o.token);
const made = await renewalOf(o);
expect((await putRenewal(o, made)).status).toBe(200);

const server = Bun.serve({
  port: 0,
  fetch: (request) => o.setup.app.fetch(request, { address: "192.0.2.1" }),
});
afterAll(() => server.stop(true));
type Wire = Record<string, unknown>;
/** The account's ciphertexts as a device gets them from the lying server */
const keys = async (rewrite: Rewrite): Promise<Stored> =>
  StoredWire.parse(
    await (
      await lyingFetch(fetch, rewrite)(`http://localhost:${server.port}/api/account/keys`, {
        headers: { authorization: `Bearer ${o.token}` },
      })
    ).json(),
  );
/** The forgotten passphrase's box and salt in an otherwise current answer */
const oldBox = (body: unknown) => ({
  ...(body as Wire),
  accountSalt: encodeBytes(old.accountSalt),
  unlock: {
    ...((body as Wire).unlock as Wire),
    passphrase: encodeBytes(old.unlock.passphrase),
  },
});

describe("the replaced box of AK played back after the passphrase was forgotten", () => {
  it("the honest server denies the old passphrase and serves the new box", async () => {
    expect(await signInWithPassphrase(o.post, accountId, OLD, secretKey, quick)).toEqual({
      ok: false,
      error: "denied",
    });
    const served = await keys((_url, _method, body) => body);
    const unlocked = unlockWithPassphrase(served, NEW, secretKey, quick);
    expect(unlocked.ok && unlocked.value.accountKey).toEqual(accountKey);
  });

  it("old box and old salt under the current account state: rolled back on every device, a new one too", async () => {
    const lied = await keys((_url, _method, body) => oldBox(body));
    const unlocked = unlockWithPassphrase(lied, OLD, secretKey, quick);
    expect(unlocked.ok ? "opened" : unlocked.error).toBe("rolled-back");
  });

  it("the whole old answer, state and counter too: the state a device kept still names the box", async () => {
    const lied = await keys((_url, _method, body) => ({
      ...oldBox(body),
      state: encodeBytes(old.state),
      stateCounter: old.stateCounter,
    }));
    const unlocked = unlockWithPassphrase(lied, OLD, secretKey, quick);
    if (!unlocked.ok) throw new Error(unlocked.error);
    // Every device merges the state it kept into the served one (P-03)
    const merged = mergeStates(made.state, unlocked.value.state);
    expect(merged.ok && isRetiredBox(merged.value, lied.unlock.passphrase)).toBe(true);
  });
});
