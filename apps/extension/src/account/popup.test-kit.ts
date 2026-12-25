/** Fakes for the extension's account tests: the browser's session area and alarms, in memory */
import type { Api } from "@kennwort/client/session/api.ts";
import { createCompany, type Derive, encodeBytes, loginKeyPair, type Stored } from "@kennwort/core";
import { formatSecretKey, passphraseKeysWith } from "@kennwort/crypto";
import { vi } from "vitest";
import { onlyDeviceItem } from "../device-disk.ts";
import type { SessionArea } from "../session-keys.ts";
import type { AlarmsApi } from "./auto-lock.ts";
import { createPopupAccount, type PopupAccountDeps } from "./popup-account.ts";
import type { DeviceRecord } from "./records.ts";

export const fakeAlarms = () => {
  const alarms = new Map<string, number>();
  const api: AlarmsApi = {
    create: (name, info) => void alarms.set(name, info.when),
    get: async (name) => {
      const when = alarms.get(name);
      return when === undefined ? undefined : { scheduledTime: when };
    },
    clear: async (name) => alarms.delete(name),
  };
  return { api, alarms };
};

export const memoryArea = (): SessionArea & { items: Map<string, unknown> } => {
  const items = new Map<string, unknown>();
  return {
    items,
    get: async (key) => (items.has(key) ? { [key]: structuredClone(items.get(key)) } : {}),
    set: async (values) => {
      for (const [key, value] of Object.entries(values)) items.set(key, structuredClone(value));
    },
    remove: async (key) => void items.delete(key),
  };
};

/** A light Argon2id for tests, as the web app's session tests use */
export const derive = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
export const PASSPHRASE = "Pumpe Kessel Rohr Ventil";

/**
 * A company's server in memory for one owner: signs in only with the right sign-in key, hands out
 * the ciphertexts for a token it gave, takes a newer account state, and forgets a token on `expire`
 * (the session ended). After `rollBack` it is malicious: it serves the account state it had at the
 * start again (E-07, E-13).
 */
export const accountServer = () => {
  const company = createCompany(PASSPHRASE, { derive });
  const upload = company.owner.upload;
  const tokens = new Set<string>();
  const served = { latest: upload as Stored, rolledBack: false, issued: 0 };
  const api = {
    signIn: async (
      accountId: Uint8Array,
      passphrase: string,
      secretKey: Uint8Array,
      d?: Derive,
    ) => {
      if (encodeBytes(accountId) !== encodeBytes(upload.accountId))
        return { ok: false as const, error: "denied" };
      const keys = loginKeyPair(passphrase, upload.accountSalt, secretKey, accountId, d);
      if (encodeBytes(keys.publicKey) !== encodeBytes(upload.loginPublicKey))
        return { ok: false as const, error: "denied" };
      served.issued += 1;
      const token = `token-${served.issued}`;
      tokens.add(token);
      return { ok: true as const, token };
    },
    keys: async (token: string): Promise<Stored | undefined> => {
      if (!tokens.has(token)) return undefined;
      return served.rolledBack ? upload : served.latest;
    },
    writeState: async (token: string, state: Uint8Array, stateCounter: number) => {
      if (!tokens.has(token)) return { ok: false as const, stale: false };
      if (stateCounter !== served.latest.stateCounter + 1)
        return { ok: false as const, stale: true };
      served.latest = { ...served.latest, state, stateCounter };
      return { ok: true as const };
    },
  } as unknown as Api;
  return {
    api,
    accountId: encodeBytes(upload.accountId),
    secretKey: formatSecretKey(company.owner.secretKey),
    /** The Secret Key as bytes, for tests that look for it in a store */
    secretKeyBytes: company.owner.secretKey,
    expire: () => tokens.clear(),
    rollBack: () => {
      served.rolledBack = true;
    },
  };
};

export const SERVER = "https://kennwort.weber-haustechnik.test";

/** A popup account over fakes, with the server's owner as the input to connect */
export const popupSetup = (overrides: Partial<PopupAccountDeps> = {}) => {
  const server = accountServer();
  const area = memoryArea();
  const disk = memoryArea();
  const deviceDisk = memoryArea();
  const alarms = fakeAlarms();
  let clock = 1_000_000;
  const apiFor = vi.fn((_device: DeviceRecord) => server.api);
  const deps: PopupAccountDeps = {
    area,
    disk,
    deviceDisk: onlyDeviceItem(deviceDisk),
    alarms: alarms.api,
    apiFor,
    derive,
    now: () => clock,
    schedule: () => 0,
    cancel: () => {},
    ...overrides,
  };
  const input = {
    server: SERVER,
    accountId: server.accountId,
    secretKey: server.secretKey,
    passphrase: PASSPHRASE,
  };
  return {
    server,
    area,
    disk,
    /** What lies behind device-disk.ts: the account remembered over a restart (#269) */
    deviceDisk,
    alarms,
    deps,
    input,
    apiFor,
    account: createPopupAccount(deps),
    /** The popup closes and opens again: a new account object over the same session area */
    reopen: () => createPopupAccount(deps),
    /** The browser closes and starts again: the session area is empty, the disk is as it was */
    restart: (kept: SessionArea = disk) => {
      const session = memoryArea();
      const account = createPopupAccount({ ...deps, area: session, disk: kept });
      return { account, session };
    },
    advance: (ms: number) => {
      clock += ms;
    },
  };
};

/** Everything an area holds, as text to search for a secret */
export const stored = (area: { items: Map<string, unknown> }) => JSON.stringify([...area.items]);
