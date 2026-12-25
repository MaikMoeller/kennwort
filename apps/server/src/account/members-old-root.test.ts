// #353: a confirmation signed by a root another device just replaced. Taken, it would be valid
// nowhere, and the member could not be confirmed again
import { expect, it } from "bun:test";
import { certify, checkMembers, encodeBytes, toWire } from "@kennwort/core";
import { eq } from "drizzle-orm";
import { accountKeys } from "../db/schema.ts";
import { weberWithAnna } from "../testing/recovery-setup.ts";
import { membersOf, rotationOf, seconds, sendRotation } from "../testing/root-setup.ts";

it("PUT /api/members/:id/certificate takes only the root of now, and then still can", async () => {
  const w = await weberWithAnna();
  w.o.setup.db
    .update(accountKeys)
    .set({ certificate: null })
    .where(eq(accountKeys.accountId, w.annaIdText))
    .run();
  const rotation = await rotationOf(w);
  expect(await sendRotation(w, rotation)).toBe(200);
  const confirm = async (root: Uint8Array, issuedAt: number) => {
    const answer = await w.o.setup.request(`/api/members/${w.annaIdText}/certificate`, {
      method: "PUT",
      token: w.o.token,
      body: toWire(certify(root, { ...w.annaCert, issuedAt })),
    });
    return { status: answer.status, body: await answer.json() };
  };
  expect(await confirm(w.root, seconds() + 1)).toEqual({ status: 400, body: { error: "invalid" } });
  expect((await confirm(rotation.rootSecretKey, seconds() + 2)).status).toBe(200);
  const views = checkMembers(rotation.change.newRootPublicKey, await membersOf(w));
  const anna = views.find((view) => encodeBytes(view.accountId) === w.annaIdText);
  expect(anna?.status).toBe("certified");
});
