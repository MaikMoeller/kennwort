/** Vaults on the server (K-305, P-05, P-06): it keeps log, wrapped keys and names; vaults.ts checks */
import {
  encodeBytes,
  VaultKeysWire as Keys,
  VaultListWire as Listed,
  VaultLogWire as Log,
  type LogAppend,
  type LogEntry,
  VaultRequestsWire as Requests,
  toWire,
  type VaultIdWire,
  type WrappedKey,
} from "@kennwort/core";
import type { Call, EmptyBody } from "./api.ts";

type Schema<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false } };
export type ListedVault = ReturnType<typeof Listed.parse>["vaults"][number];
/** "left": the person to add is not in the company any more */
export type Appended = "ok" | "stale" | "left" | "refused" | "unreachable";

/** The server's answer when the person a member or a share is made for left the company */
export const saysLeft = ({ status, json }: { status: number; json: unknown }) =>
  status === 400 && (json as { error?: unknown } | undefined)?.error === "left";

/** The server's answer at a limit: { error: "limit", limit: … } */
const isLimit = (json: unknown) =>
  typeof json === "object" && json !== null && "error" in json && json.error === "limit";

const parsed = <T>(schema: Schema<T>, answer: { status: number; json: unknown }) => {
  const result = schema.safeParse(answer.json);
  return answer.status === 200 && result.success ? result.data : undefined;
};

export const vaultCalls = (call: Call) => ({
  vaults: async (token: string) =>
    parsed(Listed, await call("GET", "/api/vaults", undefined, token))?.vaults,
  vaultLog: async (token: string, vaultId: Uint8Array) =>
    parsed(Log, await call("GET", `/api/vaults/${encodeBytes(vaultId)}/log`, undefined, token))
      ?.entries,
  vaultKeys: async (token: string, vaultId: Uint8Array) =>
    parsed(Keys, await call("GET", `/api/vaults/${encodeBytes(vaultId)}/keys`, undefined, token))
      ?.keys,
  /**
   * The vault's ID on the server, before its genesis entry (K-204); "taken" if it is there,
   * "limit" if the company or the account has as many vaults as the server allows (#181)
   */
  newVault: async (
    token: string,
    vaultId: Uint8Array,
  ): Promise<"ok" | "taken" | "limit" | "failed"> => {
    const answer = await call<typeof VaultIdWire>(
      "POST",
      "/api/vaults",
      { id: encodeBytes(vaultId) },
      token,
    );
    if (answer.status === 201) return "ok";
    if (answer.status === 409) return "taken";
    return answer.status === 403 && isLimit(answer.json) ? "limit" : "failed";
  },
  /**
   * The next log entry; a new member's entry carries their wrapped key, a rotation the new key for
   * every member the log names after it (P-11), a rename the sealed name it commits to (P-05)
   */
  appendLog: async (
    token: string,
    entry: LogEntry,
    wrappedKey?: Uint8Array,
    wrappedKeys?: readonly WrappedKey[],
    name?: Uint8Array,
  ): Promise<Appended> => {
    const body = {
      entry: toWire(entry),
      ...(name ? { name: encodeBytes(name) } : {}),
      ...(wrappedKey ? { wrappedKey: encodeBytes(wrappedKey) } : {}),
      ...(wrappedKeys
        ? {
            wrappedKeys: wrappedKeys.map((key) => ({
              accountId: encodeBytes(key.accountId),
              wrapped: encodeBytes(key.wrapped),
            })),
          }
        : {}),
    };
    const answer = await call<typeof LogAppend>(
      "POST",
      `/api/vaults/${encodeBytes(entry.vaultId)}/log`,
      body,
      token,
    );
    if (answer.status === 201) return "ok";
    if (answer.status === 409) return "stale";
    if (saysLeft(answer)) return "left";
    return answer.status === 0 ? "unreachable" : "refused";
  },
});

/** Access requests (K-305 part 4): the server keeps them, only a manager's add gives access */
export const requestCalls = (call: Call) => ({
  requestAccess: async (token: string, vaultId: Uint8Array) =>
    (await call<EmptyBody>("POST", `/api/vaults/${encodeBytes(vaultId)}/requests`, {}, token))
      .status === 201,
  vaultRequests: async (token: string, vaultId: Uint8Array) =>
    parsed(
      Requests,
      await call("GET", `/api/vaults/${encodeBytes(vaultId)}/requests`, undefined, token),
    )?.requests,
  dropRequest: async (token: string, vaultId: Uint8Array, accountId: Uint8Array) =>
    (
      await call(
        "DELETE",
        `/api/vaults/${encodeBytes(vaultId)}/requests/${encodeBytes(accountId)}`,
        undefined,
        token,
      )
    ).status === 200,
});

export type VaultApi = ReturnType<typeof vaultCalls> & ReturnType<typeof requestCalls>;
