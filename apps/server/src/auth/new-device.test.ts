// Issue #196: the first sign-in of a device the account has not seen writes exactly one
// notification "new-device" for the person; a device it knows writes none, however it signs in
import { describe, expect, it } from "bun:test";
import { encodeBytes, Notification, postTo, signInWithPassphrase } from "@kennwort/core";
import { eq } from "drizzle-orm";
import { knownDevices, notifications } from "../db/schema.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { invitationBody, madeUpEnrolment, SERVER_ORIGIN } from "../testing/sign-in-setup.ts";
import { softPasskey } from "../testing/soft-passkey.ts";
import { DEVICE_HEADER, DEVICE_NAME_HEADER } from "./devices.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const LAPTOP = "AAAAAAAAAAAAAAAAAAAAAA";
const PHONE = "AQEBAQEBAQEBAQEBAQEBAQ";
type Owner = Awaited<ReturnType<typeof ownerWithKeys>>;

const deviceHeaders = (deviceId?: string, name = "Firefox · Linux"): Record<string, string> =>
  deviceId ? { [DEVICE_HEADER]: deviceId, [DEVICE_NAME_HEADER]: encodeURIComponent(name) } : {};

/** Signs in the notweg way from a device that names itself (or not), as the clients do */
const signInFrom = async (owner: Owner, deviceId?: string) => {
  const post = postTo(SERVER_ORIGIN, async (path: string, body: unknown) => {
    const answer = await owner.setup.request(path, { body, headers: deviceHeaders(deviceId) });
    return { status: answer.status, json: await answer.json() };
  });
  const result = await signInWithPassphrase(
    post,
    owner.owner.accountId,
    PASSPHRASE,
    owner.owner.secretKey,
    quick,
  );
  if (!result.ok) throw new Error(result.error);
  return result.token;
};

const newDeviceNotes = (owner: Owner, accountId = encodeBytes(owner.owner.accountId)) =>
  owner.setup.db
    .select()
    .from(notifications)
    .where(eq(notifications.accountId, accountId))
    .all()
    .filter((row) => row.kind === "new-device");

describe("the notification of a new device (#196)", () => {
  it("is written exactly once, at the first sign-in of a device the account has not seen", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    await signInFrom(owner, LAPTOP);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    await signInFrom(owner, LAPTOP);
    await signInFrom(owner, LAPTOP);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    await signInFrom(owner, PHONE);
    expect(newDeviceNotes(owner)).toHaveLength(2);
    await signInFrom(owner, PHONE);
    expect(newDeviceNotes(owner)).toHaveLength(2);
  });

  it("goes to the person alone, with IDs only: no device name, address or token", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const jonas = encodeBytes(owner.owner.accountId);
    const token = await signInFrom(owner, PHONE);
    const rows = owner.setup.db.select().from(notifications).all();
    expect(
      rows.map(({ accountId, kind, subject, actor }) => ({ accountId, kind, subject, actor })),
    ).toEqual([{ accountId: jonas, kind: "new-device", subject: null, actor: null }]);
    expect(Notification.safeParse({ ...rows[0], read: false }).success).toBe(true);
    const listed = await owner.setup.request("/api/notifications", { token });
    const text = JSON.stringify(await listed.json());
    expect(text).toContain("new-device");
    for (const secret of [token, owner.token, PHONE, "Firefox", "192.0.2.1"])
      expect(text).not.toContain(secret);
  });

  it("is not written for the device a known one signed out and that signs in again", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const token = await signInFrom(owner, PHONE);
    const { devices } = (await (await owner.setup.request("/api/devices", { token })).json()) as {
      devices: { id: string; current: boolean }[];
    };
    const current = devices.find((device) => device.current);
    await owner.setup.request(`/api/devices/${current?.id}`, { method: "DELETE", token });
    expect((await owner.setup.request("/api/devices", { token })).status).toBe(401);
    await signInFrom(owner, PHONE);
    expect(newDeviceNotes(owner)).toHaveLength(1);
  });

  it("is not written for the device that sets up the company or accepts an invitation", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    expect(owner.setup.db.select().from(notifications).all()).toEqual([]);
    const invite = (await (
      await owner.setup.request("/api/invitations", {
        method: "POST",
        token: owner.token,
        body: invitationBody("Anna"),
      })
    ).json()) as { id: string; token: string };
    const anna = encodeBytes(new Uint8Array(16).fill(0x20));
    const accepted = await owner.setup.request(`/auth/invitations/${invite.id}/accept`, {
      headers: deviceHeaders(LAPTOP),
      body: {
        token: invite.token,
        ...madeUpEnrolment(0x20),
      },
    });
    expect(accepted.status).toBe(201);
    expect(newDeviceNotes(owner, anna)).toEqual([]);
    expect(
      owner.setup.db.select().from(knownDevices).where(eq(knownDevices.accountId, anna)).all(),
    ).toMatchObject([{ deviceId: LAPTOP }]);
  });

  it("attack: a sign-in that names no device, or a malformed one, is new every time", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    await signInFrom(owner);
    await signInFrom(owner);
    expect(newDeviceNotes(owner)).toHaveLength(2);
    await signInFrom(owner, "not a device id");
    expect(newDeviceNotes(owner)).toHaveLength(3);
    expect(owner.setup.db.select().from(knownDevices).all()).toEqual([]);
  });

  it("attack: a device another account knows is still new to this one", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    owner.setup.db
      .insert(knownDevices)
      .values({ accountId: "someone-else", deviceId: PHONE, firstSeenAt: 1 })
      .run();
    await signInFrom(owner, PHONE);
    expect(newDeviceNotes(owner)).toHaveLength(1);
  });

  it("is written for a sign-in with a passkey from a new device, and once only", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const passkey = softPasskey(owner.setup, encodeBytes(owner.owner.accountId));
    const first = await passkey.signIn(deviceHeaders(PHONE));
    expect(first.status).toBe(200);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    expect((await passkey.signIn(deviceHeaders(PHONE))).status).toBe(200);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    // The same device signs in with the passphrase: known already
    await signInFrom(owner, PHONE);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    expect((await passkey.signIn()).status).toBe(200);
    expect(newDeviceNotes(owner)).toHaveLength(2);
  });

  it("names the devices the account is known by in its data export, by the SHA-256 of their IDs", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const token = await signInFrom(owner, PHONE);
    const exported = (await (
      await owner.setup.request("/api/account/export", { token })
    ).json()) as { knownDevices: unknown[] };
    // printf '%s' AQEBAQEBAQEBAQEBAQEBAQ | sha256sum
    expect(exported.knownDevices).toEqual([
      {
        deviceIdSha256: "a229eba904bf04d350edb0de3d78df13ddc61b4d65b774f3fb82e03fe928405a",
        firstSeenAt: expect.any(Number),
      },
    ]);
  });
});
