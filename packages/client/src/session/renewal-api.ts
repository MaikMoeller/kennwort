/** The call that renews the account's keys after its recovery kit got into other hands (P-12) */
import { type RekeyBody, type RekeyUpload, rekeyToWire } from "@kennwort/core";
import type { Call } from "./api.ts";

export type RekeyAnswer = "ok" | "stale" | "unreachable" | "refused" | "unconfirmed";

export const renewalCalls = (call: Call) => ({
  /**
   * "stale" when another device wrote the account state meanwhile, "unconfirmed" while nobody has
   * confirmed the account's first keys
   */
  rekey: async (token: string, upload: RekeyUpload): Promise<RekeyAnswer> => {
    const { status, json } = await call<typeof RekeyBody>(
      "PUT",
      "/api/account/rekey",
      rekeyToWire(upload),
      token,
    );
    if (status === 200) return "ok";
    if (status === 409) return "stale";
    const { error } = (json ?? {}) as { error?: unknown };
    if (status === 403 && error === "not-confirmed") return "unconfirmed";
    return status === 0 ? "unreachable" : "refused";
  },
});
