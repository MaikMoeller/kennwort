import {
  type Device,
  type EntryContent,
  emptyDevice,
  encodeBytes,
  idKey,
  type Known,
} from "@kennwort/core";
import { expect, it } from "vitest";
import type { VaultState } from "./entry-store.ts";
import { type FileCarrier, moveWithFiles } from "./move-files.ts";

// #195: what of the entry arrives beside the files; the move itself is tested with a server and
// real files in apps/web/src/files/attached-move.test.ts
const [entryId, to] = [new Uint8Array(16).fill(1), new Uint8Array(16).fill(2)];
const [from, target] = [3, 4].map((n) => encodeBytes(new Uint8Array(16).fill(n))) as [
  string,
  string,
];
const file = (id: string) =>
  ({ id: `attachment:${id}`, name: `${id}.pdf`, value: "{}", kind: "secret" }) as const;
const password = { id: "password", name: "Passwort", value: "Kupfer-17!", kind: "secret" } as const;
const note = { id: "note", name: "Notiz", value: "Flur", kind: "note" } as const;
const content: EntryContent = {
  type: "login",
  title: "Router Lager",
  fields: [file("alt"), password, note],
  tags: ["Netz"],
  favorite: true,
  history: [
    { fieldId: "password", value: "Alt!", replacedAt: 1 },
    { fieldId: "attachment:weg", value: "{}", replacedAt: 2 },
  ],
  toChange: [
    { account: "MMMM", at: 5, fields: ["attachment:alt", "password"] },
    { account: "SSSS", at: 6, fields: ["attachment:weg"] },
  ],
};

it("brings everything, the marks under the files' new IDs, and no files removed before", async () => {
  const device: Device = {
    known: new Map([[idKey(entryId), { entryId, version: 3, content }]]),
    queue: [],
  };
  const devices = new Map([
    [from, device],
    [target, emptyDevice()],
  ]);
  const stateOf = (vault: string) =>
    ({ vault: { idText: vault }, device: devices.get(vault) }) as unknown as VaultState;
  const files: FileCarrier = {
    carry: async () => ({ ok: true, value: file("neu") }),
    drop: async () => {},
    signal: new AbortController().signal,
  };
  const written: EntryContent[] = [];
  const arrival = await moveWithFiles(
    {
      current: stateOf,
      update: () => {},
      pullNow: async (state) => ({ device: state.device, refused: [] }),
      syncEntries: async (vault, _ids, change) => {
        const { known, queue } = change(stateOf(vault).device);
        written.push(...queue.map((op) => op.content));
        const stored = queue.map(
          (op) =>
            [idKey(op.entryId), { entryId: op.entryId, version: 1, content: op.content }] as const,
        );
        const synced: Device = { known: new Map<string, Known>([...known, ...stored]), queue: [] };
        devices.set(vault, synced);
        return { ok: true, value: { device: synced, unsaved: [], settled: [] } };
      },
      end: async () => "ended",
    },
    files,
    from,
    target,
    { entryId, to, content, version: 3, queued: undefined },
  );
  expect(arrival).toBe("ended");
  expect(written).toEqual([
    {
      ...content,
      fields: [file("neu"), password, note],
      history: [content.history[0]],
      toChange: [{ account: "MMMM", at: 5, fields: ["attachment:neu", "password"] }],
    },
  ]);
});
