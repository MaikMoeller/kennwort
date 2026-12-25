import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { attachFile, encodeBytes, uploadAttachment } from "@kennwort/core";
import { expect, it } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { office } from "./files.test-kit.ts";

const fromB64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));

it("names the files of every version to the server, also with an offline copy in between", async () => {
  const o = await office();
  const place = { vaultId: fromB64(o.buero), entryId: fromB64(o.entryId) };
  const file = attachFile({ name: "V.pdf", type: "text/plain", bytes: new Uint8Array([1]) }, place);
  if (!file.ok) throw new Error(file.error);
  await uploadAttachment({ fetch: o.fetch, baseUrl: "", token: "t" }, place, file.value);
  const copy = createLocalCopy(memoryKeyValue());
  await copy.useAccount(encodeBytes(o.session.opened()?.accountId as Uint8Array));
  const named: (string[] | undefined)[] = [];
  let conflict = true;
  const serverFor: ServerFor = (token, id) => {
    const real = o.serverFor(token, id);
    return {
      ...real,
      push: async (record, attachments) => {
        named.push(attachments?.map(encodeBytes));
        if (conflict) {
          conflict = false;
          return { ok: false, current: undefined };
        }
        return real.push(record, attachments);
      },
    };
  };
  const store = createEntryStore(serverFor, o.session, copy);
  await store.load(o.loaded.vaults, o.loaded.trust);
  expect((await store.addFile(o.buero, o.entryId, file.value.field)).ok).toBe(true);
  expect((await store.rotate(o.buero)).ok).toBe(true);
  expect(await store.rekey(o.buero, o.entryId)).toBeTruthy();
  const id = file.value.field.id.replace(/^attachment:/, "");
  expect(named.length).toBeGreaterThanOrEqual(3);
  expect(named).toEqual(named.map(() => [id]));
});
