// #195 (P-28): what becomes of attached files when the account that uploaded them is deleted, or the
// whole company, and that the download of what the server keeps lists them
import { describe, expect, it } from "bun:test";
import { encodeBytes } from "@kennwort/core";
import { attachmentChunks, attachments } from "../db/schema.ts";
import { createBuero, type Weber, weber } from "../testing/weber-vaults.ts";
import { eraseAccount, eraseCompany, eraseVault } from "./erase.ts";

/** A file with one chunk, attached by the account */
const attach = (
  w: Weber,
  id: string,
  row: { vaultId: string; createdBy: string; claimedAt?: number },
) => {
  const db = w.o.setup.db;
  db.insert(attachments)
    .values({ id, entryId: "bank", length: 4096, createdAt: 1, ...row })
    .run();
  db.insert(attachmentChunks)
    .values({ attachmentId: id, idx: 0, data: Buffer.alloc(4137) })
    .run();
};
const held = (w: Weber) => [
  w.o.setup.db
    .select()
    .from(attachments)
    .all()
    .map((row) => row.id)
    .sort(),
  w.o.setup.db.select().from(attachmentChunks).all().length,
];

const withFiles = async () => {
  const w = await weber();
  const { vaultId } = await createBuero(w);
  const [anna, jonas] = [encodeBytes(w.annaId), encodeBytes(w.o.owner.accountId)];
  attach(w, "annas", { vaultId, createdBy: anna, claimedAt: 2 });
  attach(w, "annas-open", { vaultId, createdBy: anna });
  attach(w, "jonas", { vaultId, createdBy: jonas, claimedAt: 2 });
  return { w, vaultId, anna };
};

describe("attached files when their owner goes (#195)", () => {
  it("drops an account's open uploads and keeps the files entries of a shared vault name", async () => {
    const { w, anna } = await withFiles();
    w.o.setup.db.transaction((tx) => eraseAccount(tx, anna, true));
    expect(held(w)).toEqual([["annas", "jonas"], 2]);
  });

  it("drops the files with their vault, and with the company", async () => {
    const vault = await withFiles();
    vault.w.o.setup.db.transaction((tx) => eraseVault(tx, vault.vaultId));
    expect(held(vault.w)).toEqual([[], 0]);
    const company = await withFiles();
    company.w.o.setup.db.transaction((tx) =>
      eraseCompany(tx, encodeBytes(company.w.o.company.companyId)),
    );
    expect(held(company.w)).toEqual([[], 0]);
  });

  it("lists in the download of what the server keeps the files the account attached, no others", async () => {
    const { w, vaultId } = await withFiles();
    const answer = await w.o.setup.request("/api/account/export", { token: w.annaToken });
    const row = { vaultId, entryId: "bank", length: 4096, createdAt: 1, releasedAt: null };
    expect(((await answer.json()) as { attachments: unknown }).attachments).toEqual([
      { id: "annas", ...row, claimedAt: 2 },
      { id: "annas-open", ...row, claimedAt: null },
    ]);
  });
});
