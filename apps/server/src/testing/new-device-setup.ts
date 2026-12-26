// An owner with a laptop the account has known for long, and devices it does not know: for the
// tests of who may take a notice of a new device away (issue #196, notifications/held.ts)

import { expect } from "bun:test";
import { postTo, signInWithPassphrase } from "@kennwort/core";
import { DEVICE_HEADER, DEVICE_NAME_HEADER } from "../auth/devices.ts";
import { NEW_DEVICE_HOLD_MS } from "../notifications/held.ts";
import { ownerWithKeys, quick } from "./owner-with-keys.ts";
import { SERVER_ORIGIN } from "./sign-in-setup.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
export const LAPTOP = "AAAAAAAAAAAAAAAAAAAAAA";
export const STRANGE_PHONE = "AQEBAQEBAQEBAQEBAQEBAQ";
export const STRANGE_TABLET = "AgICAgICAgICAgICAgICAg";
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export type Owner = Awaited<ReturnType<typeof ownerWithKeys>>;
type Note = { id: string; kind: string; read: boolean; createdAt: number; held?: boolean };
export type Listed = { notifications: Note[]; unread: number };

/** A sign-in with the passphrase; without a device ID it sends neither header */
export const signInFrom = async (owner: Owner, device?: { id: string; name: string }) => {
  const headers = device
    ? { [DEVICE_HEADER]: device.id, [DEVICE_NAME_HEADER]: encodeURIComponent(device.name) }
    : {};
  const result = await signInWithPassphrase(
    postTo(SERVER_ORIGIN, async (path, body) => {
      const answer = await owner.setup.request(path, { body, headers });
      return { status: answer.status, json: await answer.json() };
    }),
    owner.owner.accountId,
    PASSPHRASE,
    owner.owner.secretKey,
    quick,
  );
  if (!result.ok) throw new Error(result.error);
  return result.token;
};

export const notesOf = async (owner: Owner, token: string) =>
  (await (await owner.setup.request("/api/notifications", { token })).json()) as Listed;
export const unreadNewDevices = (list: Listed) =>
  list.notifications.filter((note) => note.kind === "new-device" && !note.read);
export const post = (owner: Owner, path: string, token: string) =>
  owner.setup.request(path, { method: "POST", token });
export const remove = (owner: Owner, id: string, token: string) =>
  owner.setup.request(`/api/notifications/${id}`, { method: "DELETE", token });

/** Tries every route on every notice the session lists, `rounds` times over */
export const clearAll = async (owner: Owner, token: string, rounds = 3) => {
  for (let round = 0; round < rounds; round++) {
    for (const note of (await notesOf(owner, token)).notifications) {
      await post(owner, `/api/notifications/${note.id}/read`, token);
      await remove(owner, note.id, token);
    }
    await post(owner, "/api/notifications/read", token);
  }
};

/**
 * Jonas with a laptop his account has known for longer than the hold, and nothing unread; all on
 * the test's clock
 */
export const jonas = async () => {
  const owner = await ownerWithKeys(CODE, PASSPHRASE, true, true);
  const laptop = await signInFrom(owner, { id: LAPTOP, name: "Firefox · Linux" });
  owner.setup.clock.advance(NEW_DEVICE_HOLD_MS);
  expect((await post(owner, "/api/notifications/read", laptop)).status).toBe(200);
  expect((await notesOf(owner, laptop)).unread).toBe(0);
  owner.setup.clock.advance(MINUTE);
  return { owner, laptop };
};

export const strangePhone = (owner: Owner) =>
  signInFrom(owner, { id: STRANGE_PHONE, name: "Chrome · Android" });
export const strangeTablet = (owner: Owner) =>
  signInFrom(owner, { id: STRANGE_TABLET, name: "Safari · iPadOS" });
