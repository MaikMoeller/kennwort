// Dropping a vault's shares (P-06) leaves those of other vaults; the shared contract
// (sync/test/share-contract.ts) covers everything a single vault can show
import { expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import { makeShare, SharesWire, shareToWire } from "../sync/share.ts";
import { certificate, id, jonas, sandra } from "../sync/test/fixtures.ts";
import { standInShares } from "./stand-in-shares.ts";

it("drops the shares of the deleted vault only", async () => {
  const session = (accountId: Uint8Array) => ({
    accountId: encodeBytes(accountId),
    companyId: "weber",
  });
  const sessions = { jonas: session(jonas.id), sandra: session(sandra.id) };
  const record = { entryKey: new Uint8Array(1), content: new Uint8Array(1) } as never;
  const shares = standInShares({ sessions, now: () => 0, newest: () => record });
  const [buero, lager, entryId] = [id(0xb1), id(0xb2), id(0xe1)];
  for (const vaultId of [buero, lager]) {
    const share = makeShare(
      { id: jonas.id, edSecretKey: jonas.ed.secretKey },
      new Uint8Array(32).fill(5),
      certificate(sandra),
      { vaultId, entryId },
      { validUntil: 0, time: 1 },
    );
    const path = `/entries/${encodeBytes(entryId)}/shares`;
    const body = JSON.stringify(shareToWire(share));
    const stored = shares.inVault(
      sessions.jonas,
      encodeBytes(vaultId),
      "manage",
      "PUT",
      path,
      body,
    );
    expect(stored?.status).toBe(200);
  }
  shares.dropVault(encodeBytes(buero));
  const listed = await shares.shared(sessions.sandra, "GET", "/api/shared")?.json();
  expect(SharesWire.parse(listed).shares.map((s) => s.vaultId)).toEqual([lager]);
});
