/** Renewals whose connection breaks, for the tests of the waiting Secret Key (P-12) */
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { flush } from "solid-js";
import { readDevice } from "./device.ts";
import type { Device } from "./renewed.test-kit.ts";
import { derive, PASSPHRASE } from "./session.test-kit.ts";

export const WAITING = "kennwort-device-waiting";
export type Lost = "answer" | "request";

/** A renewal whose connection breaks: on the way there, or only on the way back */
export const breaks = async (d: Device, lost: Lost, session = d.session) => {
  const from = session.opened();
  const secretKey = session.device()?.secretKey;
  if (!from || !secretKey) throw new Error("locked");
  const net = { down: false };
  const server = {
    ...d.base,
    keys: async (token: string) => (net.down ? undefined : d.base.keys(token)),
    auditAction: async () => true,
    rekey: async (...a: Parameters<typeof d.base.rekey>) => {
      if (lost === "answer") await d.base.rekey(...a);
      net.down = true;
      return "unreachable" as const;
    },
  };
  const waits = session.renewal(from.accountId, secretKey, derive);
  const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
  const renewed = await renewKeys(server, from, input);
  session.lock();
  flush();
  return { renewed, old: secretKey };
};
export const unlock = async (d: Device, passphrase = PASSPHRASE, session = d.session) => {
  const result = await session.unlock(passphrase);
  await d.settled();
  return result.ok || result.error;
};
export const keyOf = (d: Device) => readDevice(d.storage)?.secretKey;
export const cut = (d: Device, session = d.session) =>
  session.cutShort.of(d.id, "kit") !== undefined;
