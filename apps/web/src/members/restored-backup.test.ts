// docs/backup.md: the way back after a member's certificate was made anew after the backup
import { type Certificate, certify, checkMembers, encodeBytes } from "@kennwort/core";
import { expect, it } from "vitest";
import { annaRow, jonasCompany, ownerRow, type Row, server } from "./members.test-kit.ts";
import { loadMembers } from "./members.ts";
import { signName } from "./naming.ts";

const NOW = Math.floor(Date.now() / 1000);

it("signing the name on an account that saw nothing newer makes the member count everywhere", async () => {
  const c = await jonasCompany();
  const { row } = annaRow(c);
  const root = c.opened.state.rootSecretKey as Uint8Array;
  const made = (role: "admin" | "member", issuedAt: number): Certificate =>
    certify(root, {
      accountId: row.id,
      companyId: c.certificate.companyId,
      xwingPublicKey: row.xwingPublicKey as Uint8Array,
      edPublicKey: row.edPublicKey as Uint8Array,
      role,
      issuedAt,
    });
  const old: Row = {
    ...row,
    role: "admin",
    invitation: null,
    certificate: made("admin", NOW - 100),
  };
  const rows: Row[] = [ownerRow(c), old];
  const s = server(c, rows);
  const id = encodeBytes(row.id);
  // What another device had seen before the restore
  const seen = { [id]: NOW - 50 };
  expect(
    checkMembers(c.rootPublicKey, rows, seen, []).find((v) => encodeBytes(v.accountId) === id)
      ?.status,
  ).toBe("invalid");
  const loaded = await loadMembers(s.api, c.session.opened() as never, c.session.updateState);
  if (!loaded.ok) throw new Error(loaded.error);
  const view = loaded.value.views.find((v) => encodeBytes(v.accountId) === id);
  expect(view?.status).toBe("certified");
  expect(await signName(s.api, c.session, loaded.value.views, view as never, "Anna Berg")).toEqual({
    ok: true,
  });
  const after = checkMembers(c.rootPublicKey, rows, seen, []).find(
    (v) => encodeBytes(v.accountId) === id,
  );
  expect([after?.status, after?.role]).toEqual(["certified", "admin"]);
});
