import { createEntryStore, httpServerFor } from "@kennwort/client/entries/entry-store.ts";
import { createApi } from "@kennwort/client/session/api.ts";
import { loadVaults } from "@kennwort/client/vaults/vaults.ts";
import {
  attachFile,
  bytes,
  cancelAttachment,
  downloadAttachment,
  isAttachment,
  readAttachment,
  uploadAttachment,
} from "@kennwort/core";
import { openAttachment } from "@kennwort/crypto";
import { expect, it } from "vitest";
import { rememberDevice } from "../session/device.ts";
import { derive, memory } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { demoFetch } from "./demo-fetch.ts";
import { DEMO_SERVER } from "./demo-routes.ts";
import { DEMO_PASSPHRASE, seedDemo } from "./seed.ts";

// #195: the demo's Wi-Fi entry has a file, and a file attached there opens again
it("keeps and gives files like the real server, all in the tab", async () => {
  const seeded = await seedDemo({ derive });
  const api = createApi(demoFetch(seeded.store), DEMO_SERVER);
  const storage = memory();
  rememberDevice(storage, seeded.accountId, seeded.secretKey);
  const session = createSession({ api, storage, derive });
  await session.unlock(DEMO_PASSPHRASE);
  const loaded = await loadVaults(api, session);
  if (!loaded.ok) throw new Error(loaded.error);
  const store = createEntryStore(httpServerFor(api.syncFetch), session);
  await store.load(loaded.value.vaults, loaded.value.trust);
  const connection = { fetch: api.syncFetch, baseUrl: "", token: session.opened()?.token ?? "" };
  const entry = store.entries().find((one) => one.content.title === "WLAN Büro");
  const field = entry?.content.fields.find(isAttachment);
  const read = field && readAttachment(field);
  if (!entry || !read?.ok) throw new Error("no file");
  const place = {
    vaultId: bytes(16).parse(entry.vaultIdText),
    entryId: bytes(16).parse(entry.idText),
  };
  const chunks = await downloadAttachment(connection, place, read.value);
  const opened = openAttachment(read.value, place, chunks ?? []);
  expect(opened.ok && new TextDecoder().decode(opened.value)).toContain("Router");

  const file = attachFile({ name: "a.txt", type: "", bytes: new Uint8Array(5) }, place);
  if (!file.ok) throw new Error("too large");
  expect(await uploadAttachment(connection, place, file.value)).toMatchObject({ ok: true });
  const secret = { id: file.value.id, size: 5 };
  expect(await downloadAttachment(connection, place, secret)).toEqual(file.value.chunks);
  expect(await cancelAttachment(connection, place, file.value.id)).toBe(true);
  expect(await downloadAttachment(connection, place, secret)).toBeUndefined();
  // Without a session nothing of it is there
  await expect(downloadAttachment({ ...connection, token: "" }, place, secret)).rejects.toThrow();
});
