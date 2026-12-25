/**
 * The Android app's web build (apps/mobile/dist) in a browser, with the Rust commands it needs
 * played here: the app's files in place of the server's, `server_fetch` as a plain request, and a
 * phone whose Keystore seals with AES-256-GCM after a finger (#277). What Kotlin and Android do is
 * not tested by this; docs/handy.md says how a person checks it on a real phone.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { join, normalize } from "node:path";
import type { Page } from "@playwright/test";

const APP = join(import.meta.dirname, "../apps/mobile/dist");

type Request = { account: string; aad: string; data: string };
type Args = { account?: string; request?: Request };
type Answer = { data: string } | { error: string };

export const fakePhone = () => {
  const keys = new Map<string, Buffer>();
  const phone = {
    boot: 3,
    elapsed: 3_600_000,
    /** What the sensor answers instead of a finger it knows */
    refuses: undefined as string | undefined,
    prompts: 0,
    keys,
    restart: () => {
      phone.boot += 1;
      phone.elapsed = 60_000;
    },
  };
  const seal = ({ account, aad, data }: Request): Answer => {
    const [key, nonce] = [randomBytes(32), randomBytes(12)];
    keys.set(account, key);
    if (phone.refuses) return { error: phone.refuses };
    const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(aad, "base64url"));
    const body = [cipher.update(data, "base64url"), cipher.final(), cipher.getAuthTag()];
    return { data: Buffer.concat([nonce, ...body]).toString("base64url") };
  };
  const open = ({ account, aad, data }: Request): Answer => {
    const key = keys.get(account);
    if (!key) return { error: "invalidated" };
    if (phone.refuses) return { error: phone.refuses };
    const sealed = Buffer.from(data, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12))
      .setAAD(Buffer.from(aad, "base64url"))
      .setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([cipher.update(sealed.subarray(12, -16)), cipher.final()]);
    return { data: plain.toString("base64url") };
  };
  const run = (command: string, { account = "", request }: Args) => {
    if (command === "biometric_drop") return void keys.delete(account);
    if (command === "biometric_status") {
      const key = keys.has(account) ? "valid" : "missing";
      return { usable: "ready", key, boot: phone.boot, elapsed: phone.elapsed };
    }
    if (!request) throw new Error("no request");
    phone.prompts += 1;
    return command === "biometric_seal" ? seal(request) : open(request);
  };
  return { phone, run };
};

/** Every page load of `page` is the app from now on, on this phone */
export const inMobileApp = async (page: Page, run: ReturnType<typeof fakePhone>["run"]) => {
  await page.exposeFunction("biometricCommand", run);
  await page.addInitScript(() => {
    type Fetch = { method: string; path: string; headers: [string, string][]; body: string | null };
    const native = globalThis as unknown as {
      biometricCommand: (command: string, args: unknown) => Promise<unknown>;
    };
    const invoke = async (command: string, args: Record<string, unknown> = {}) => {
      if (command === "server_get") return location.origin;
      if (command.startsWith("biometric_")) return native.biometricCommand(command, args);
      // A live stream that stays silent: refused, the app would count as offline
      if (command === "server_stream") return 1;
      if (command !== "server_fetch") throw new Error("unsupported");
      const { path, ...init } = args.request as Fetch;
      const response = await fetch(path, { ...init, cache: "no-store" });
      const contentType = response.headers.get("content-type");
      return { status: response.status, contentType, body: await response.text() };
    };
    Object.assign(globalThis, {
      __TAURI_INTERNALS__: { invoke, transformCallback: () => 1, unregisterCallback: () => {} },
    });
  });
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    if (/^\/(api|auth)\//.test(pathname)) return route.fallback();
    const file = /\.\w+$/.test(pathname) ? normalize(pathname) : "index.html";
    return route.fulfill({ path: join(APP, file) });
  });
};
