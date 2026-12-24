// Review of #196, round 3: the device a notice of a new device warns of holds a session of the
// account at once. It must not be able to take that notice away before the person sees it.
import { describe, expect, it } from "bun:test";
import { encodeBytes } from "@kennwort/core";
import { notifications } from "../db/schema.ts";
import {
  jonas,
  LAPTOP,
  MINUTE,
  notesOf,
  post,
  remove,
  STRANGE_PHONE,
  STRANGE_TABLET,
  signInFrom,
  strangePhone,
  unreadNewDevices,
} from "../testing/new-device-setup.ts";
import { NEW_DEVICE_HOLD_MS } from "./held.ts";
import { LISTED } from "./routes.ts";

describe("the notice of a new device and the device it warns of (#196)", () => {
  it("attack: the new device deletes the notice about itself; the person still finds it", async () => {
    const { owner, laptop } = await jonas();
    // Someone with Jonas's passphrase and Secret Key signs in from a phone Jonas does not know ...
    const strange = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    // ... and tries to take the notice away with the session it just got
    const [note] = unreadNewDevices(await notesOf(owner, strange));
    expect((await remove(owner, note?.id ?? "", strange)).status).toBe(403);
    expect((await post(owner, `/api/notifications/${note?.id}/read`, strange)).status).toBe(403);
    // Jonas opens Kennwort on his laptop: the notice is there, unread
    const mine = await notesOf(owner, laptop);
    expect(mine.unread).toBe(1);
    expect(unreadNewDevices(mine).map((n) => n.id)).toEqual([note?.id ?? ""]);
  });

  it("attack: the new device marks everything read; the notice stays unread, the rest is read", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.db
      .insert(notifications)
      .values({
        id: "another-notice",
        companyId: encodeBytes(owner.company.companyId),
        accountId: encodeBytes(owner.owner.accountId),
        kind: "update-available",
        subject: null,
        actor: null,
        createdAt: owner.setup.clock.now(),
      })
      .run();
    owner.setup.clock.advance(MINUTE);
    expect((await post(owner, "/api/notifications/read", strange)).status).toBe(200);
    const mine = await notesOf(owner, laptop);
    expect(mine.notifications.filter((n) => !n.read).map((n) => n.kind)).toEqual(["new-device"]);
    expect(mine.unread).toBe(1);
  });

  it("attack: two strange devices cannot take each other's notices away: the first one's stays", async () => {
    const { owner, laptop } = await jonas();
    const phone = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    const [aboutPhone] = unreadNewDevices(await notesOf(owner, phone));
    const tablet = await signInFrom(owner, { id: STRANGE_TABLET, name: "Safari · iPadOS" });
    owner.setup.clock.advance(MINUTE);
    // Each tries every notice, by every route
    for (const token of [tablet, phone]) {
      for (const note of unreadNewDevices(await notesOf(owner, token))) {
        await post(owner, `/api/notifications/${note.id}/read`, token);
        await remove(owner, note.id, token);
      }
      await post(owner, "/api/notifications/read", token);
    }
    const left = unreadNewDevices(await notesOf(owner, laptop)).map((n) => n.id);
    expect(left).toContain(aboutPhone?.id ?? "");
  });

  it("attack: a session that names no device takes no such notice away", async () => {
    const { owner, laptop } = await jonas();
    await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    const nameless = await signInFrom(owner);
    owner.setup.clock.advance(MINUTE);
    for (const note of unreadNewDevices(await notesOf(owner, nameless))) {
      expect((await remove(owner, note.id, nameless)).status).toBe(403);
      expect((await post(owner, `/api/notifications/${note.id}/read`, nameless)).status).toBe(403);
    }
    await post(owner, "/api/notifications/read", nameless);
    // One about the phone, one about the sign-in that named no device
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(2);
  });

  it("attack: the new device finds no known device's ID in the data export to sign in under", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    // The export is the one answer that told device IDs: under the laptop's, the phone would
    // count as known before its own notice
    const exported = await (
      await owner.setup.request("/api/account/export", { token: strange })
    ).text();
    expect(exported).not.toContain(LAPTOP);
    expect(exported).not.toContain(STRANGE_PHONE);
    const told = JSON.parse(exported) as Record<
      "knownDevices" | "devices",
      { deviceId?: string }[]
    >;
    const copied = [...told.knownDevices, ...told.devices]
      .map((device) => device.deviceId)
      .find((id) => id !== undefined && id !== STRANGE_PHONE);
    // With whatever it found, or its own ID, it signs in again and tries all three routes
    const disguised = await signInFrom(owner, {
      id: copied ?? STRANGE_PHONE,
      name: "Firefox · Linux",
    });
    owner.setup.clock.advance(MINUTE);
    for (const note of unreadNewDevices(await notesOf(owner, disguised))) {
      await post(owner, `/api/notifications/${note.id}/read`, disguised);
      await remove(owner, note.id, disguised);
    }
    await post(owner, "/api/notifications/read", disguised);
    // Jonas's laptop is still signed in, and the notice about the phone is still unread
    expect(unreadNewDevices(await notesOf(owner, laptop))).toHaveLength(1);
  });

  it("attack: the new device buries the notice under two hundred notices of its own; it is still there", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    // Notices it can make itself and clear away again: one-time links of its own, each fetch of
    // one without an account tells the creator. Two links a minute, ten fetches each, ten minutes
    for (let minute = 0; minute < 10; minute++) {
      owner.setup.clock.advance(MINUTE);
      for (let link = 0; link < 2; link++) {
        const made = await owner.setup.request("/api/links", {
          token: strange,
          body: {
            ciphertext: encodeBytes(new Uint8Array(120)),
            expiresInMs: 3_600_000,
            maxFetches: 10,
          },
        });
        const { fetchId } = (await made.json()) as { fetchId: string };
        for (let fetched = 0; fetched < 10; fetched++)
          expect(
            (await owner.setup.request(`/auth/links/${fetchId}/open`, { method: "POST" })).status,
          ).toBe(200);
      }
    }
    owner.setup.clock.advance(MINUTE);
    const clear = async () => {
      for (const note of (await notesOf(owner, strange)).notifications)
        await remove(owner, note.id, strange);
    };
    await clear();
    await post(owner, "/api/notifications/read", strange);
    await clear();
    const mine = await notesOf(owner, laptop);
    expect(unreadNewDevices(mine)).toHaveLength(1);
    expect(mine.unread).toBe(1);
  });

  it("attack: more newer notices than the list shows do not push the notice off the list", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    owner.setup.db
      .insert(notifications)
      .values(
        Array.from({ length: LISTED + 20 }, (_, index) => ({
          id: `newer-${index}`,
          companyId: encodeBytes(owner.company.companyId),
          accountId: encodeBytes(owner.owner.accountId),
          kind: "update-available" as const,
          subject: null,
          actor: null,
          createdAt: owner.setup.clock.now() + index,
        })),
      )
      .run();
    owner.setup.clock.advance(MINUTE);
    await post(owner, "/api/notifications/read", strange);
    const mine = await notesOf(owner, laptop);
    expect(mine.unread).toBe(1);
    expect(unreadNewDevices(mine)).toHaveLength(1);
    // Newest first, as before
    const times = mine.notifications.map((note) => note.createdAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("tells the new device that it holds the notice, and the known one that it does not", async () => {
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    expect(unreadNewDevices(await notesOf(owner, strange)).map((n) => n.held)).toEqual([true]);
    expect(unreadNewDevices(await notesOf(owner, laptop)).map((n) => n.held)).toEqual([false]);
  });

  it("lets a device the account knew before mark the notice read and delete it", async () => {
    const { owner, laptop } = await jonas();
    await strangePhone(owner);
    owner.setup.clock.advance(MINUTE);
    const [note] = unreadNewDevices(await notesOf(owner, laptop));
    expect((await post(owner, `/api/notifications/${note?.id}/read`, laptop)).status).toBe(200);
    expect((await notesOf(owner, laptop)).unread).toBe(0);
    expect((await remove(owner, note?.id ?? "", laptop)).status).toBe(200);
    // And all at once
    await signInFrom(owner, { id: STRANGE_TABLET, name: "Safari · iPadOS" });
    owner.setup.clock.advance(MINUTE);
    expect((await notesOf(owner, laptop)).unread).toBe(1);
    await post(owner, "/api/notifications/read", laptop);
    expect((await notesOf(owner, laptop)).unread).toBe(0);
  });

  it("holds the notice for seven days, then any signed-in device may take it away", async () => {
    expect(NEW_DEVICE_HOLD_MS).toBe(7 * 24 * 60 * 60 * 1000);
    const { owner, laptop } = await jonas();
    const strange = await strangePhone(owner);
    const [note] = unreadNewDevices(await notesOf(owner, strange));
    // One millisecond before the seven days are over
    owner.setup.clock.advance(NEW_DEVICE_HOLD_MS - 1);
    expect((await notesOf(owner, strange)).notifications[0]?.held).toBe(true);
    await post(owner, "/api/notifications/read", strange);
    expect((await remove(owner, note?.id ?? "", strange)).status).toBe(403);
    expect((await notesOf(owner, laptop)).unread).toBe(1);
    // Seven days: someone who has only this device left is not stuck with the notice
    owner.setup.clock.advance(1);
    expect((await notesOf(owner, strange)).notifications[0]?.held).toBe(false);
    expect((await post(owner, `/api/notifications/${note?.id}/read`, strange)).status).toBe(200);
    expect((await remove(owner, note?.id ?? "", strange)).status).toBe(200);
  });

  it("holds no notice of another kind", async () => {
    const { owner } = await jonas();
    const strange = await strangePhone(owner);
    owner.setup.db
      .insert(notifications)
      .values({
        id: "another-notice",
        companyId: encodeBytes(owner.company.companyId),
        accountId: encodeBytes(owner.owner.accountId),
        kind: "update-available",
        subject: null,
        actor: null,
        createdAt: owner.setup.clock.now(),
      })
      .run();
    expect((await remove(owner, "another-notice", strange)).status).toBe(200);
  });
});
