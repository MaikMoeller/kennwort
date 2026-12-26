// Review of #196: the notification of a new device, where a device was turned away before and
// where an account is new
import { describe, expect, it } from "bun:test";
import { encodeBytes, postTo, signInWithPassphrase } from "@kennwort/core";
import { eq } from "drizzle-orm";
import { knownDevices, notifications } from "../db/schema.ts";
import { oidcWeber } from "../testing/oidc-setup.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { SERVER_ORIGIN } from "../testing/sign-in-setup.ts";
import { softPasskey } from "../testing/soft-passkey.ts";
import { DEVICE_HEADER, DEVICE_NAME_HEADER } from "./devices.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const LAPTOP = "AAAAAAAAAAAAAAAAAAAAAA";
const STRANGE_PHONE = "AQEBAQEBAQEBAQEBAQEBAQ";
type Owner = Awaited<ReturnType<typeof ownerWithKeys>>;
type Device = { id: string; name: string | null; current: boolean };

const headersOf = (deviceId: string, name: string) => ({
  [DEVICE_HEADER]: deviceId,
  [DEVICE_NAME_HEADER]: encodeURIComponent(name),
});

const signInFrom = async (owner: Owner, deviceId: string, name: string) => {
  const result = await signInWithPassphrase(
    postTo(SERVER_ORIGIN, async (path, body) => {
      const answer = await owner.setup.request(path, { body, headers: headersOf(deviceId, name) });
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

const devicesOf = async (owner: Owner, token: string) => {
  const listed = await owner.setup.request("/api/devices", { token });
  return ((await listed.json()) as { devices: Device[] }).devices;
};

/** The session token of a passkey sign-in, as the clients read it (passkey-unlock.ts) */
const tokenOf = async (answer: Response) =>
  ((await answer.json()) as { session: { token: string } }).session.token;

const newDeviceNotes = (owner: Owner) =>
  owner.setup.db
    .select()
    .from(notifications)
    .all()
    .filter((row) => row.kind === "new-device");

describe("a device the person signed out (#196)", () => {
  it("attack: is new again when it signs in after another device signed it out", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const laptop = await signInFrom(owner, LAPTOP, "Firefox · Linux");
    // Someone with Jonas's passphrase and Secret Key signs in; Jonas hears of it ...
    const strange = await signInFrom(owner, STRANGE_PHONE, "Chrome · Android");
    expect(newDeviceNotes(owner)).toHaveLength(2);
    // ... and does what the notice says: he signs that device out in the device list
    const listed = await owner.setup.request("/api/devices", { token: laptop });
    const { devices } = (await listed.json()) as { devices: Device[] };
    const phone = devices.find((device) => device.name === "Chrome · Android");
    const removed = await owner.setup.request(`/api/devices/${phone?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    expect(removed.status).toBe(200);
    expect((await owner.setup.request("/api/devices", { token: strange })).status).toBe(401);
    // The device comes back with the same ID: Jonas has to hear of it again
    await signInFrom(owner, STRANGE_PHONE, "Chrome · Android");
    expect(newDeviceNotes(owner)).toHaveLength(3);
    // His own laptop, which signed nobody but the phone out, is still known
    await signInFrom(owner, LAPTOP, "Firefox · Linux");
    expect(newDeviceNotes(owner)).toHaveLength(3);
  });

  it("cannot make another account forget a device", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const laptop = await signInFrom(owner, LAPTOP, "Firefox · Linux");
    const listed = await owner.setup.request("/api/devices", { token: laptop });
    const { devices } = (await listed.json()) as { devices: Device[] };
    const session = devices.find((device) => device.current);
    const anna = await owner.setup.member(encodeBytes(owner.company.companyId), "admin");
    const tried = await owner.setup.request(`/api/devices/${session?.id}`, {
      method: "DELETE",
      token: anna.token,
    });
    expect(tried.status).toBe(404);
    expect(owner.setup.db.select().from(knownDevices).all()).toMatchObject([
      { accountId: encodeBytes(owner.owner.accountId), deviceId: LAPTOP },
    ]);
  });

  it("attack: a device that signed in with a passkey is new again after another device signed it out", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const laptop = await signInFrom(owner, LAPTOP, "Firefox · Linux");
    const passkey = softPasskey(owner.setup, encodeBytes(owner.owner.accountId));
    const before = (await devicesOf(owner, laptop)).map((device) => device.id);
    // A device Jonas does not know signs in with a passkey of the account; he hears of it ...
    const strange = await passkey.signIn(headersOf(STRANGE_PHONE, "Chrome · Android"));
    expect(strange.status).toBe(200);
    const strangeToken = await tokenOf(strange);
    expect(newDeviceNotes(owner)).toHaveLength(2);
    // ... and signs it out in the device list of his laptop
    const other = (await devicesOf(owner, laptop)).filter((d) => !before.includes(d.id));
    expect(other).toHaveLength(1);
    const removed = await owner.setup.request(`/api/devices/${other[0]?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    expect(removed.status).toBe(200);
    expect((await owner.setup.request("/api/devices", { token: strangeToken })).status).toBe(401);
    // The device comes back with the same ID: Jonas has to hear of it again
    expect((await passkey.signIn(headersOf(STRANGE_PHONE, "Chrome · Android"))).status).toBe(200);
    expect(newDeviceNotes(owner)).toHaveLength(3);
  });

  it("a device that signs out an older session of its own stays known", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    // The laptop signed in with the passphrase, later it unlocks with its passkey: two sessions
    await signInFrom(owner, LAPTOP, "Firefox · Linux");
    const passkey = softPasskey(owner.setup, encodeBytes(owner.owner.accountId));
    const unlocked = await passkey.signIn(headersOf(LAPTOP, "Firefox · Linux"));
    expect(unlocked.status).toBe(200);
    const current = await tokenOf(unlocked);
    expect(newDeviceNotes(owner)).toHaveLength(1);
    // From the laptop Jonas signs out the laptop's older session
    const older = (await devicesOf(owner, current)).filter(
      (device) => device.name !== null && !device.current,
    );
    expect(older).toMatchObject([{ name: "Firefox · Linux", current: false }]);
    const removed = await owner.setup.request(`/api/devices/${older[0]?.id}`, {
      method: "DELETE",
      token: current,
      headers: headersOf(LAPTOP, "Firefox · Linux"),
    });
    expect(removed.status).toBe(200);
    // No other device signed the laptop out: it is not a new device at its next sign-in
    await signInFrom(owner, LAPTOP, "Firefox · Linux");
    expect(newDeviceNotes(owner)).toHaveLength(1);
  });

  it("leaves the device known to another account that uses it too", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const anna = await owner.setup.member(encodeBytes(owner.company.companyId), "member");
    // Anna signed in from the same browser once: the phone is known to her account as well
    owner.setup.db
      .insert(knownDevices)
      .values({ accountId: anna.id, deviceId: STRANGE_PHONE, firstSeenAt: 7 })
      .run();
    const laptop = await signInFrom(owner, LAPTOP, "Firefox · Linux");
    await signInFrom(owner, STRANGE_PHONE, "Chrome · Android");
    const phone = (await devicesOf(owner, laptop)).find((d) => d.name === "Chrome · Android");
    const removed = await owner.setup.request(`/api/devices/${phone?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    expect(removed.status).toBe(200);
    const known = owner.setup.db.select().from(knownDevices).all();
    expect(known.map(({ accountId, deviceId }) => ({ accountId, deviceId }))).toEqual(
      expect.arrayContaining([
        { accountId: anna.id, deviceId: STRANGE_PHONE },
        { accountId: encodeBytes(owner.owner.accountId), deviceId: LAPTOP },
      ]),
    );
    expect(known).toHaveLength(2);
  });

  it("an unknown ID, a session without a device and a repeated sign-out forget nothing", async () => {
    const owner = await ownerWithKeys(CODE, PASSPHRASE);
    const laptop = await signInFrom(owner, LAPTOP, "Firefox · Linux");
    await signInFrom(owner, STRANGE_PHONE, "Chrome · Android");
    const before = owner.setup.db.select().from(knownDevices).all();
    expect(before).toHaveLength(2);
    const unknown = await owner.setup.request("/api/devices/no-such-session", {
      method: "DELETE",
      token: laptop,
    });
    expect(unknown.status).toBe(404);
    // The session the setup gave carries no device (ownerWithKeys sends no header)
    const nameless = (await devicesOf(owner, laptop)).find((device) => device.name === null);
    const gone = await owner.setup.request(`/api/devices/${nameless?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    expect(gone.status).toBe(200);
    expect(owner.setup.db.select().from(knownDevices).all()).toEqual(before);
    // Signing the phone out twice: the second finds nothing and changes nothing
    const phone = (await devicesOf(owner, laptop)).find((d) => d.name === "Chrome · Android");
    const first = await owner.setup.request(`/api/devices/${phone?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    const second = await owner.setup.request(`/api/devices/${phone?.id}`, {
      method: "DELETE",
      token: laptop,
    });
    expect([first.status, second.status]).toEqual([200, 404]);
    expect(owner.setup.db.select().from(knownDevices).all()).toMatchObject([{ deviceId: LAPTOP }]);
  });
});

describe("an account's first device (#196)", () => {
  it("is not told to an account that enrols through the identity provider", async () => {
    const s = await oidcWeber();
    await s.openEnrolment();
    const { ticket } = await s.login({ sub: "77c2-sandra", name: "Sandra Weber" });
    const answer = await s.enrol(ticket ?? "");
    expect(answer.status).toBe(201);
    const { accountId } = (await answer.json()) as { accountId: string };
    const told = s.w.o.setup.db
      .select()
      .from(notifications)
      .where(eq(notifications.accountId, accountId))
      .all();
    expect(told).toEqual([]);
  });
});
