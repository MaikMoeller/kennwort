/**
 * A new passphrase for the open account (issue #185, docs/sicherheitsdesign.md P-03), shared by
 * whoever offers it: on top of the account as the server holds it now, the current passphrase
 * checked and AK sealed under the new one (changePassphrase, packages/core), and the server's
 * answer. Another device that wrote the account state first makes the server answer stale: then
 * once more from the top. The account stays open with the same AK and session; its state now names
 * the replaced box.
 */
import { changePassphrase, type Derive, encodeBytes, type Stored } from "@kennwort/core";
import type { Api } from "../session/api.ts";
import type { Opened } from "../session/open-account.ts";
import type { PassphraseAnswer } from "../session/passphrase-api.ts";

export type PassphraseApi = Pick<Api, "keys" | "changePassphrase">;
export type PassphraseError =
  | "wrong-passphrase"
  | "rolled-back"
  | "unreachable"
  /** The change was sent and no answer came: the server may hold the new passphrase or not */
  | "unconfirmed"
  | "damaged"
  | "refused"
  | "conflict";

export type PassphraseInput = {
  current: string;
  next: string;
  /** The Secret Key this device unlocks with; it stays */
  secretKey: Uint8Array;
  derive?: Derive | undefined;
};

export type PassphraseDone = {
  /** The open account with the state as written */
  opened: Opened;
  /** The account's ciphertexts as the server now holds them, for the offline copy */
  stored: Stored;
};

const ATTEMPTS = 2;
const ERRORS = {
  "wrong-key": "wrong-passphrase",
  damaged: "damaged",
  "rolled-back": "rolled-back",
} as const;

type Outcome = { ok: true; value: PassphraseDone } | { ok: false; error: PassphraseError };

/**
 * No answer to a change that was sent, here or with the Recovery Key (P-12, #322): the server may
 * have swapped everything and only its answer got lost. What it serves now decides: the new box
 * means the change counts, another one that nothing arrived so far; when it does not answer again, nobody can tell.
 */
export const sentWithoutAnswer = async (
  api: Pick<Api, "keys">,
  token: string,
  sentBox: Uint8Array,
) => {
  const held = await api.keys(token);
  if (!held) return "unconfirmed" as const;
  const swapped = encodeBytes(held.unlock.passphrase) === encodeBytes(sentBox);
  return swapped ? ("ok" as const) : ("unreachable" as const);
};

/**
 * What became of the change. A refusal does not settle it: a browser sends a request again by itself
 * when the connection broke, and when the first one counted, the server refuses the second (#322).
 */
const settled = async (
  api: PassphraseApi,
  token: string,
  sentBox: Uint8Array,
  sent: PassphraseAnswer,
) => {
  if (sent === "ok") return sent;
  const found = await sentWithoutAnswer(api, token, sentBox);
  return found === "unreachable" ? sent : found;
};

/** One attempt on top of the state the server holds now, and the next one when it was stale */
const attempt = async (
  api: PassphraseApi,
  opened: Opened,
  input: PassphraseInput,
  left: number,
): Promise<Outcome> => {
  if (left === 0) return { ok: false, error: "conflict" };
  const stored = await api.keys(opened.token);
  if (!stored) return { ok: false, error: "unreachable" };
  const made = changePassphrase(
    opened,
    stored,
    input,
    input.secretKey,
    input.derive ? { derive: input.derive } : {},
  );
  if (!made.ok) return { ok: false, error: ERRORS[made.error] };
  const { upload, state } = made.value;
  const sent = await api.changePassphrase(opened.token, upload);
  const answer = await settled(api, opened.token, upload.unlockPassphrase, sent);
  if (answer === "stale") return attempt(api, opened, input, left - 1);
  if (answer !== "ok") return { ok: false, error: answer };
  return {
    ok: true,
    value: {
      opened: { ...opened, state },
      stored: {
        ...stored,
        accountSalt: upload.accountSalt,
        state: upload.state,
        stateCounter: upload.stateCounter,
        unlock: { ...stored.unlock, passphrase: upload.unlockPassphrase },
      },
    },
  };
};

export const changeAccountPassphrase = (
  api: PassphraseApi,
  opened: Opened,
  input: PassphraseInput,
): Promise<Outcome> => attempt(api, opened, input, ATTEMPTS);
