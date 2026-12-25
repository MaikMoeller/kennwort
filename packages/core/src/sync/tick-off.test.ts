import { expect, it } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import type { EntryContent } from "./content.ts";
import { type Device, edit, emptyDevice, pull, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import { moveIn } from "./move.ts";
import { anna, bank, contextFor, id, jonas } from "./test/fixtures.ts";
import { tickOff } from "./tick-off.ts";
import { purge } from "./trash.ts";

const [e1, e2] = [id(0xe1), id(0xe2)];
const [contract, plan] = ["attachment:contract", "attachment:plan"];
const [max, sandra] = ["MMMM", "SSSS"];
const file = (fieldId: string) =>
  ({ id: fieldId, name: "Vertrag.pdf", value: "{}", kind: "secret" }) as const;
const marked: EntryContent = {
  ...bank,
  fields: [...bank.fields, file(contract), file(plan)],
  toChange: [
    { account: max, at: 1, fields: ["password", contract, plan] },
    { account: sandra, at: 2, fields: [contract] },
  ],
};
const ticked = { ...marked, toChange: [{ account: max, at: 1, fields: ["password", plan] }] };
const synced = async (device: Device, server = memoryServer()) =>
  (await sync(device, server, contextFor(jonas))).device;

it("takes this one file out of every mark, and leaves everything else (P-29)", async () => {
  const server = memoryServer();
  const known = await synced(moveIn(moveIn(emptyDevice(), e1, marked), e2, marked), server);
  const change = tickOff(known, e1, contract);
  expect(change.queue).toEqual([
    { entryId: e1, base: { version: 1, content: marked }, content: ticked },
  ]);
  await synced(change, server);
  const laptop = (await pull(emptyDevice(), server, contextFor(anna))).device;
  expect(laptop.known.get(idKey(e1))?.content).toEqual(ticked);
  expect(laptop.known.get(idKey(e2))?.content).toEqual(marked);
});

it("leaves no empty list behind the last mark", async () => {
  const toChange = [{ account: sandra, at: 2, fields: [contract] }];
  const known = await synced(moveIn(emptyDevice(), e1, { ...marked, toChange }));
  expect(tickOff(known, e1, contract).queue[0]?.content).not.toHaveProperty("toChange");
});

it("goes with a change that waits, of this entry only", async () => {
  const known = await synced(moveIn(moveIn(emptyDevice(), e1, marked), e2, marked));
  const waiting = edit(edit(known, e2, marked), e1, { ...marked, title: "Neu" });
  expect(tickOff(waiting, e1, contract).queue.map((op) => op.content)).toEqual([
    marked,
    { ...ticked, title: "Neu" },
  ]);
});

it("ticks off no password, and nothing of an entry that is unknown, gone or about to be", async () => {
  const server = memoryServer();
  const known = await synced(moveIn(emptyDevice(), e1, marked), server);
  expect(tickOff(known, e1, "password")).toBe(known);
  expect(tickOff(known, e2, contract)).toBe(known);
  const ending = purge(known, e1);
  expect(tickOff(ending, e1, contract)).toEqual(ending);
  const gone = await synced(ending, server);
  expect(tickOff(gone, e1, contract)).toEqual(gone);
});
