// Review of #196, round 3: the notice of a new device against a device that makes more such
// notices. Within the hold only a device the account knew before its OLDEST held notice takes any
// of them away, and that oldest one outlives every bound (held.ts, notify.ts).
import { describe, expect, it } from "bun:test";
import { encodeBytes } from "@kennwort/core";
import { eq } from "drizzle-orm";
import { deviceSessions, notifications } from "../db/schema.ts";
import {
  clearAll,
  DAY,
  jonas,
  MINUTE,
  notesOf,
  type Owner,
  remove,
  STRANGE_PHONE,
  STRANGE_TABLET,
  signInFrom,
  strangePhone,
  strangeTablet,
  unreadNewDevices,
} from "../testing/new-device-setup.ts";
import { NEW_DEVICE_HOLD_MS } from "./held.ts";
import { MAX_NOTIFICATIONS } from "./notify.ts";
import { LISTED } from "./routes.ts";

/** Sign-ins that name no device, each a notice of its own: `perMinute` for `minutes` */
const flood = async (owner: Owner, minutes: number, perMinute: number) => {
  for (let minute = 0; minute < minutes; minute++) {
    owner.setup.clock.advance(MINUTE);
    for (let n = 0; n < perMinute; n++) {
      // A millisecond apart, as on a real clock: pruning goes by the time of a notice
      owner.setup.clock.advance(1);
      await signInFrom(owner);
    }
  }
  owner.setup.clock.advance(MINUTE);
};

const newDeviceRows = (owner: Owner) =>
  owner.setup.db
    .select()
    .from(notifications)
    .all()
    .filter((row) => row.kind === "new-device");

describe("the first notice of a new device against more of them (#196)", () => {
  it("attack: the new device signs in two hundred times more and clears those notices; the first is still there", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    const [first] = unreadNewDevices(await notesOf(owner, strange));
    // Twenty sign-ins a minute is what the limit of the sign-in allows one address
    await flood(owner, 10, 20);
    await clearAll(owner, strange);
    const mine = await notesOf(owner, laptop);
    expect(unreadNewDevices(mine).length).toBeGreaterThanOrEqual(1);
    // The notice about the phone itself, and on the list although a hundred are newer
    expect(mine.notifications.map((note) => note.id)).toContain(first?.id ?? "");
    // The table stays bounded
    expect(newDeviceRows(owner).length).toBeLessThanOrEqual(MAX_NOTIFICATIONS);
  }, 60_000);

  it("attack: the new device takes no later notice away either, whoever that one warns of", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    await strangeTablet(owner);
    owner.setup.clock.advance(MINUTE);
    await signInFrom(owner);
    owner.setup.clock.advance(MINUTE);
    for (const note of unreadNewDevices(await notesOf(owner, strange)))
      expect((await remove(owner, note.id, strange)).status).toBe(403);
    await clearAll(owner, strange);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(3);
  });

  it("attack: two strange devices take turns, sign each other out and in again; nothing goes", async () => {
    const { owner, laptop } = await jonas();
    let phone = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    let tablet = await strangeTablet(owner);
    owner.setup.clock.advance(MINUTE);
    const [aboutPhone] = unreadNewDevices(await notesOf(owner, laptop)).slice(-1);
    // The device list goes by the real clock; the session of a device, straight from the table
    const sessionOf = (deviceId: string) =>
      owner.setup.db
        .select()
        .from(deviceSessions)
        .where(eq(deviceSessions.deviceId, deviceId))
        .all()
        .at(-1)?.sessionId ?? "";
    const signOut = async (deviceId: string, token: string) =>
      expect(
        (
          await owner.setup.request(`/api/devices/${sessionOf(deviceId)}`, {
            method: "DELETE",
            token,
          })
        ).status,
      ).toBe(200);
    for (let round = 0; round < 3; round++) {
      await clearAll(owner, phone, 1);
      await clearAll(owner, tablet, 1);
      // Each signs the other out, which forgets it, and both come back
      await signOut(STRANGE_TABLET, phone);
      owner.setup.clock.advance(MINUTE);
      tablet = await strangeTablet(owner);
      await signOut(STRANGE_PHONE, tablet);
      owner.setup.clock.advance(MINUTE);
      phone = await strangePhone(owner);
      owner.setup.clock.advance(MINUTE);
    }
    await clearAll(owner, phone);
    await clearAll(owner, tablet);
    const mine = await notesOf(owner, laptop);
    // The two first notices and one for each time a device came back
    expect(unreadNewDevices(mine)).toHaveLength(8);
    expect(mine.notifications.map((note) => note.id)).toContain(aboutPhone?.id ?? "");
  });

  it("attack: spread over the end of the hold: nothing goes before the first notice is seven days old", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    // Day 6: more sign-ins, to have younger notices when the first one's hold ends
    owner.setup.clock.advance(6 * DAY);
    await flood(owner, 1, 20);
    await clearAll(owner, strange);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(21);
    // One millisecond before the first notice is seven days old
    owner.setup.clock.advance(NEW_DEVICE_HOLD_MS - 6 * DAY - 2 * MINUTE - 20 - 1);
    await clearAll(owner, strange);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(21);
    // Seven days: the person had the week the hold gives. The phone now counts as a device the
    // account has known for seven days, like any other, and may clear the list
    owner.setup.clock.advance(1);
    await clearAll(owner, strange);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(0);
  });

  it("lets the laptop clear everything at once, however many there are", async () => {
    const { owner, laptop } = await jonas();
    await strangePhone(owner);
    await flood(owner, 2, 20);
    expect((await notesOf(owner, laptop)).unread).toBe(41);
    await clearAll(owner, laptop, 1);
    expect((await notesOf(owner, laptop)).notifications).toHaveLength(0);
  });

  it("takes the laptop's deleting the notice about the phone as its word that the phone is known", async () => {
    const { owner, laptop } = await jonas();
    const phone = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    const [aboutPhone] = unreadNewDevices(await notesOf(owner, laptop));
    // Marking it read is not enough: the notice is still there, and still held
    await owner.setup.request(`/api/notifications/${aboutPhone?.id}/read`, {
      method: "POST",
      token: laptop,
    });
    await strangeTablet(owner);
    owner.setup.clock.advance(MINUTE);
    await clearAll(owner, phone);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(1);
    // Deleted from the laptop: no held notice is as old as the phone any more
    expect((await remove(owner, aboutPhone?.id ?? "", laptop)).status).toBe(200);
    await clearAll(owner, phone);
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(0);
  });

  it("always lists the oldest held notice, with a hundred and more newer ones of its kind", async () => {
    const { owner, laptop } = await jonas();
    await strangePhone(owner);
    const [first] = unreadNewDevices(await notesOf(owner, laptop));
    owner.setup.clock.advance(MINUTE);
    owner.setup.db
      .insert(notifications)
      .values(
        Array.from({ length: LISTED + 20 }, (_, index) => ({
          id: `later-device-${index}`,
          companyId: encodeBytes(owner.company.companyId),
          accountId: encodeBytes(owner.owner.accountId),
          kind: "new-device" as const,
          subject: null,
          actor: null,
          createdAt: owner.setup.clock.now() + index,
        })),
      )
      .run();
    owner.setup.clock.advance(MINUTE);
    const mine = await notesOf(owner, laptop);
    expect(mine.notifications.map((note) => note.id)).toContain(first?.id ?? "");
    // The oldest and the newest of them, up to the list's limit
    const heldOnList = mine.notifications.filter(
      (note) => note.kind === "new-device" && !note.read,
    );
    expect(heldOnList).toHaveLength(LISTED);
    expect(heldOnList.at(-1)?.id).toBe(first?.id ?? "");
  });
});
