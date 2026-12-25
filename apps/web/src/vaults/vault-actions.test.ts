import { afterEach, describe, expect, it, vi } from "vitest";
import type { Outcome } from "./dialog-state.ts";
import { createVaultActions } from "./vault-actions.ts";
import * as members from "./vault-members.ts";

afterEach(() => vi.restoreAllMocks());

const id = (n: number) => new Uint8Array(16).fill(n);
const person = (n: number, over: { leftAt?: number; issuedAt?: number } = {}) => ({
  accountId: id(n),
  status: "certified",
  name: `P${n}`,
  leftAt: over.leftAt ?? null,
  certificate: { accountId: id(n), issuedAt: over.issuedAt ?? 1 },
});

/** Adds two people; after each step the vaults load anew, with the second person as `then` */
const addTwo = async (then: ReturnType<typeof person>) => {
  const add = vi.spyOn(members, "addToVault").mockResolvedValue({ ok: true });
  const vault = { idText: "v", log: { members: new Map() } };
  const now = { people: [person(1), person(2)] };
  const outcomes: Outcome[] = [];
  const actions = createVaultActions({
    ready: () => ({ vaults: [vault], people: now.people }),
    run: async (change: () => Promise<Outcome>) => {
      const done = await change();
      outcomes.push(done);
      now.people = [person(1), then];
      return done.ok ? undefined : done.error;
    },
    flashKeys: () => {},
    showToast: () => {},
    closeDialogs: () => {},
  } as never);
  const chosen = now.people.map((p) => ({ ...p, key: `${p.accountId[0]}` }));
  const added = await actions.add(vault as never, chosen as never, "read", 0);
  return {
    added,
    outcomes,
    certificates: add.mock.calls.map(([, , , certificate]) => certificate),
  };
};

describe("adding several people to a vault", () => {
  it("does not add who left while the others were added, and says so", async () => {
    const { added, outcomes, certificates } = await addTwo(person(2, { leftAt: 5 }));
    expect(certificates.map((c) => c.accountId[0])).toEqual([1]);
    expect(added).toEqual(["1"]);
    expect(outcomes.at(-1)).toEqual({ ok: false, error: "left" });
  });

  it("adds each with the certificate they have by then", async () => {
    const { added, certificates } = await addTwo(person(2, { issuedAt: 999 }));
    expect(certificates.map((c) => c.issuedAt)).toEqual([1, 999]);
    expect(added).toEqual(["1", "2"]);
  });
});
