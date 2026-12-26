// #247, P-07, P-22: changing the passphrase takes in the account state another device of the account
// wrote, like any other write of the state (state-changes.ts). Jonas's phone saw Anna's name signed
// anew; he changes his passphrase on the laptop, still open, and loses the connection. The member
// list in the laptop's copy must fit the state kept beside it: nobody lied about Anna
import { createApi } from "@kennwort/client/session/api.ts";
import type { StateWrite } from "@kennwort/client/session/members-api.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { trustOf, type VaultDeps } from "@kennwort/client/vaults/vaults.ts";
import { type Certificate, certify, encodeBytes, toWire } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { annaRow, ownerRow, type Row } from "../members/members.test-kit.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { memoryKeyValue } from "./key-value.ts";
import { createLocalCopy } from "./local-copy.ts";

it("still fits the account state after this device changed the passphrase", async () => {
  let own: Certificate | undefined;
  const server = fakeApi({
    uploadKeys: async (_token, _upload, certificate) => {
      own = certificate;
      return true;
    },
  });
  const net = { up: true };
  const listed: { rows: Row[]; root: Uint8Array } = { rows: [], root: new Uint8Array(32) };
  const answers: Record<string, () => unknown> = {
    "/api/company": () => ({
      id: encodeBytes((own as Certificate).companyId),
      rootPublicKey: encodeBytes(listed.root),
      policy: null,
      recoveryPublicKey: null,
      rootChanges: [],
    }),
    "/api/members": () => ({
      members: listed.rows.map((r) => ({
        ...toWire(r),
        certificate: r.certificate && toWire(r.certificate),
      })),
    }),
  };
  const send = (async (input) => {
    if (!net.up) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answers[String(input)]?.()), { status: 200 });
  }) as typeof fetch;
  const device = () => {
    const copy = createLocalCopy(memoryKeyValue());
    const { company, members } = createApi(
      copy.fetch(send),
      "https://kennwort.weber-haustechnik.test",
    );
    // As the real server: the state only on the next counter
    const writeState = async (
      token: string,
      state: Uint8Array,
      stateCounter: number,
    ): Promise<StateWrite> => {
      // The server in memory stores what it is given; only this call takes the state alone
      const values = { state, stateCounter } as unknown as Parameters<typeof server.rekey>[1];
      const answer = await server.rekey(token, values);
      return answer === "ok" ? { ok: true } : { ok: false, stale: answer === "stale" };
    };
    const api = { ...server, company, members, writeState };
    const session = createSession({ api, storage: memory(), derive, copy });
    const people = async () => {
      const opened = session.opened() as Opened;
      const checked = await trustOf(api as unknown as VaultDeps, opened, session.updateState);
      return checked?.people.map((p) => ({ name: p.name, status: p.status }));
    };
    return { api, copy, session, people };
  };

  const laptop = device();
  const made = await laptop.session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok || !own) throw new Error("setup");
  const opened = laptop.session.opened() as Opened;
  const root = opened.state.rootSecretKey as Uint8Array;
  listed.root = ed25519KeyPair(root).publicKey;
  const c = { opened, certificate: own } as Parameters<typeof ownerRow>[0];
  const { row } = annaRow(c);
  const anna = (issuedAt: number, name: string): Row => ({
    ...row,
    invitation: null,
    certificate: certify(root, {
      accountId: row.id,
      xwingPublicKey: row.xwingPublicKey as Uint8Array,
      edPublicKey: row.edPublicKey as Uint8Array,
      companyId: (own as Certificate).companyId,
      role: "member",
      issuedAt,
      name,
    }),
  });
  listed.rows = [ownerRow(c), anna(10, "Anna Kaya")];
  laptop.session.lock();
  expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  const phone = device();
  const id = laptop.session.accountIdText();
  expect(await phone.session.unlock(PASSPHRASE, made.value.secretKey, id)).toMatchObject({
    ok: true,
  });
  expect(await laptop.people()).toContainEqual({ name: "Anna Kaya", status: "certified" });

  // Anna's name is signed anew; the phone loads the members, the laptop stays open
  listed.rows = [ownerRow(c), anna(20, "Anna Weber")];
  expect(await phone.people()).toContainEqual({ name: "Anna Weber", status: "certified" });
  const passphrases = { current: PASSPHRASE, next: "Rohr Zange Ventil Kessel" };
  expect(await changeOwnPassphrase(laptop.api, laptop.session, passphrases, derive)).toEqual({
    ok: true,
  });
  await laptop.copy.settled();
  net.up = false;
  // Under the earlier name or the new one, but never as someone not to trust
  expect((await laptop.people())?.map((p) => p.status)).toEqual(["certified", "certified"]);
});
