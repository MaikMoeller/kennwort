/** The call that swaps the account's passphrase (issue #185, P-03) */
import { type PassphraseChange, type PassphraseUpload, passphraseToWire } from "@kennwort/core";
import type { Call } from "./api.ts";

export type PassphraseAnswer = "ok" | "stale" | "unreachable" | "refused";

export const passphraseCalls = (call: Call) => ({
  /** "stale" when another device wrote the account state meanwhile */
  changePassphrase: async (token: string, upload: PassphraseUpload): Promise<PassphraseAnswer> => {
    const { status } = await call<typeof PassphraseChange>(
      "PUT",
      "/api/account/passphrase",
      passphraseToWire(upload),
      token,
    );
    if (status === 200) return "ok";
    if (status === 409) return "stale";
    return status === 0 ? "unreachable" : "refused";
  },
});
