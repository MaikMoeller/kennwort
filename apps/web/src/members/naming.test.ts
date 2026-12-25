// #190: the name of a member is signed with its keys. Jonas, the owner, invites Anna under the name
// he typed, signs the name of a member who has none yet, and changes one; the server's label is
// never what gets signed.
import { type Certificate, encodeBytes, isCertified, type MemberView } from "@kennwort/core";
import { bundleFingerprint, comparisonCode } from "@kennwort/crypto";
import { m } from "@kennwort/ui";
import { describe, expect, it } from "vitest";
import { annaRow, jonasCompany, ownerRow, type Row, server } from "./members.test-kit.ts";
import { confirm, invite, loadMembers } from "./members.ts";
import { isOwn, mayName, nameCode, ownNameCode, signName } from "./naming.ts";
import { hasSignedName, isMarkedUnconfirmed, personLabel } from "./person-name.ts";

type Company = Awaited<ReturnType<typeof jonasCompany>>;

const listed = async (c: Company, api: ReturnType<typeof server>["api"]) => {
  const opened = c.session.opened();
  if (!opened) throw new Error("open");
  const loaded = await loadMembers(api, opened, c.session.updateState);
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.value;
};
const viewOf = (views: MemberView[], row: Row) =>
  views.find((v) => encodeBytes(v.accountId) === encodeBytes(row.id)) as MemberView;

describe("an invitation's name (#190)", () => {
  it("is remembered in the account state, cleaned, before the server hears of the invitation", async () => {
    const c = await jonasCompany();
    const s = server(c, []);
    const sent: { id: string; label: string; remembered: string | undefined }[] = [];
    const api = {
      ...s.api,
      invite: async (_t: string, invitation: { id: Uint8Array }, label: string) => {
        const id = encodeBytes(invitation.id);
        sent.push({ id, label, remembered: c.session.opened()?.state.invitationNames[id] });
        return { token: "einmal", expiresAt: 1 };
      },
    };
    expect(await invite(api, c.session, "  Anna   Weber ", "https://x.test")).toBeDefined();
    expect(sent).toEqual([{ id: sent[0]?.id, label: "Anna Weber", remembered: "Anna Weber" }]);
  });

  it("makes no invitation under a name that cannot be signed", async () => {
    const c = await jonasCompany();
    const s = server(c, []);
    for (const name of ["", "   ", "Anna‮", "An​na"])
      expect(await invite(s.api, c.session, name, "https://x.test")).toBeUndefined();
    expect(c.session.opened()?.state.invitationNames).toEqual({});
  });

  it("is what the certificate signs when Jonas confirms, whatever the server lists", async () => {
    const c = await jonasCompany();
    const anna = annaRow(c);
    // The server lists Anna under another name than the one Jonas typed
    const rows = [ownerRow(c), { ...anna.row, name: "Max Kaya" }];
    const s = server(c, rows);
    await c.session.updateState(s.api, (state) => ({
      ...state,
      invitationNames: { [encodeBytes(anna.invitation.id)]: "Anna Weber" },
    }));
    const { views, me } = await listed(c, s.api);
    const pending = viewOf(views, anna.row);
    expect(pending).toMatchObject({ name: null, unconfirmedName: "Max Kaya", status: "pending" });
    expect(await confirm(s.api, c.session, pending, me)).toEqual({ ok: true });
    expect(s.certified[0]?.name).toBe("Anna Weber");
    expect(isCertified(c.rootPublicKey, s.certified[0] as Certificate)).toBe(true);
  });

  it("is missing for an invitation from before: the member is confirmed without a name", async () => {
    const c = await jonasCompany();
    const anna = annaRow(c);
    const s = server(c, [ownerRow(c), anna.row]);
    const { views, me } = await listed(c, s.api);
    expect(await confirm(s.api, c.session, viewOf(views, anna.row), me)).toEqual({ ok: true });
    expect(s.certified[0] && "name" in s.certified[0]).toBe(false);
  });
});

/** Jonas and Anna, both confirmed by certificates from before names were signed */
const oldCompany = async () => {
  const c = await jonasCompany();
  const anna = annaRow(c);
  const rows = [ownerRow(c), anna.row];
  const s = server(c, rows);
  const first = await listed(c, s.api);
  expect(await confirm(s.api, c.session, viewOf(first.views, anna.row), first.me)).toEqual({
    ok: true,
  });
  rows[1] = { ...anna.row, invitation: null, certificate: s.certified[0] as Certificate };
  s.calls.length = 0;
  return { c, s, rows, anna };
};

describe("signing a member's name (#190)", () => {
  it("shows a member from before as unconfirmed, and signed once Jonas signed the name", async () => {
    const { c, s, rows, anna } = await oldCompany();
    const before = await listed(c, s.api);
    const view = viewOf(before.views, anna.row);
    expect(view).toMatchObject({ name: null, unconfirmedName: "Anna", status: "certified" });
    expect(hasSignedName(view)).toBe(false);
    expect(personLabel(view)).toBe(m.name_unconfirmed({ name: "Anna" }));
    expect(mayName(c.opened, before.me, view)).toBe(true);

    s.calls.length = 0; // the load before remembered the certificates (#247)
    expect(await signName(s.api, c.session, before.views, view, " Anna  Weber ")).toEqual({
      ok: true,
    });
    // Uploaded first, remembered after: a lost upload leaves nothing this account takes for newer
    expect(s.calls).toEqual(["name", "state"]);
    const signed = rows[1]?.certificate as Certificate;
    expect(signed).toMatchObject({ name: "Anna Weber", role: "member" });
    expect(isCertified(c.rootPublicKey, signed)).toBe(true);
    expect(c.session.opened()?.state.certificates[encodeBytes(anna.row.id)]).toBe(signed.issuedAt);

    // The server still lists the old label, or another: the signed name shows
    rows[1] = { ...(rows[1] as Row), name: "Max Kaya" };
    const after = viewOf((await listed(c, s.api)).views, anna.row);
    expect(after).toMatchObject({ name: "Anna Weber", unconfirmedName: null, status: "certified" });
    expect(hasSignedName(after)).toBe(true);
    expect(personLabel(after)).toBe("Anna Weber");
  });

  it("changes a signed name with a later certificate, and Jonas names himself", async () => {
    const { c, s, rows, anna } = await oldCompany();
    const first = await listed(c, s.api);
    await signName(s.api, c.session, first.views, viewOf(first.views, anna.row), "Anna Weber");
    const one = rows[1]?.certificate as Certificate;
    const second = await listed(c, s.api);
    expect(
      await signName(s.api, c.session, second.views, viewOf(second.views, anna.row), "Anna Kaya"),
    ).toEqual({ ok: true });
    const two = rows[1]?.certificate as Certificate;
    expect(two.name).toBe("Anna Kaya");
    expect(two.issuedAt).toBeGreaterThan(one.issuedAt);
    const third = await listed(c, s.api);
    expect(third.me && mayName(c.opened, third.me, third.me)).toBe(true);
    expect(
      await signName(s.api, c.session, third.views, third.me as MemberView, "Jonas Weber"),
    ).toEqual({ ok: true });
    expect((await listed(c, s.api)).me?.name).toBe("Jonas Weber");
  });

  it("signs no name that cannot be one, and none another member has", async () => {
    const { c, s, anna } = await oldCompany();
    const first = await listed(c, s.api);
    const view = viewOf(first.views, anna.row);
    for (const name of ["", "  ", "Anna‮", "An‍na", "a".repeat(65)])
      expect(await signName(s.api, c.session, first.views, view, name)).toEqual({
        ok: false,
        error: "bad-name",
      });
    await signName(s.api, c.session, first.views, first.me as MemberView, "Jonas Weber");
    const second = await listed(c, s.api);
    expect(
      await signName(s.api, c.session, second.views, viewOf(second.views, anna.row), "jonas WEBER"),
    ).toEqual({ ok: false, error: "taken" });
    expect(s.calls.filter((call) => call === "name")).toHaveLength(1);
  });

  it("remembers nothing when the server does not take the name", async () => {
    const { c, s, anna } = await oldCompany();
    const { views } = await listed(c, s.api);
    const api = { ...s.api, nameMember: async () => false };
    const seen = c.session.opened()?.state.certificates;
    expect(await signName(api, c.session, views, viewOf(views, anna.row), "Anna Weber")).toEqual({
      ok: false,
      error: "failed",
    });
    expect(c.session.opened()?.state.certificates).toEqual(seen);
  });

  it("is for owners and admins with the root key, and only for confirmed members still in", async () => {
    const { c, s, anna } = await oldCompany();
    const { views, me } = await listed(c, s.api);
    const view = viewOf(views, anna.row);
    expect(mayName(c.opened, me, view)).toBe(true);
    expect(mayName(c.opened, { ...(me as MemberView), role: "member" }, view)).toBe(false);
    expect(mayName(c.opened, undefined, view)).toBe(false);
    expect(mayName(c.opened, me, { ...view, status: "waiting" })).toBe(false);
    expect(mayName(c.opened, me, { ...view, leftAt: 1 })).toBe(false);
    const { rootSecretKey: _, ...state } = c.opened.state;
    expect(mayName({ ...c.opened, state }, me, view)).toBe(false);
  });
});

// Found in the self-check: naming a member must not sign the server's word for who the account is
describe("whose account it is (#190)", () => {
  it("gives the code of the keys the name gets signed with, to compare with the person", async () => {
    const { c, s, anna } = await oldCompany();
    const { views } = await listed(c, s.api);
    const view = viewOf(views, anna.row);
    expect(nameCode(view)).toBe(
      comparisonCode(
        bundleFingerprint(anna.account.upload.xwingPublicKey, anna.account.upload.edPublicKey),
      ),
    );
    // Anna reads the same code off her own device
    expect(nameCode(view)).not.toBe(ownNameCode(c.opened));
    const { certificate: _, ...bare } = view;
    expect(nameCode(bare)).toBeUndefined();
  });

  it("signs the own name only onto the keys this device holds", async () => {
    const { c, s, rows, anna } = await oldCompany();
    const { views, me } = await listed(c, s.api);
    expect(nameCode(me as MemberView)).toBe(ownNameCode(c.opened));
    expect(isOwn(c.opened, me as MemberView)).toBe(true);
    expect(isOwn(c.opened, viewOf(views, anna.row))).toBe(false);
    expect(isOwn(undefined, me as MemberView)).toBe(false);
    // A view under Jonas's ID with Anna's certified keys: not his keys, nothing is signed
    const forged = { ...viewOf(views, anna.row), accountId: c.opened.accountId };
    expect(await signName(s.api, c.session, views, forged, "Jonas Weber")).toEqual({
      ok: false,
      error: "failed",
    });
    expect(s.calls).not.toContain("name");
    expect(rows[1]?.certificate && "name" in rows[1].certificate).toBe(false);
  });

  it("leaves an invitation's name out when another member has it signed meanwhile", async () => {
    const c = await jonasCompany();
    const anna = annaRow(c);
    const s = server(c, [ownerRow(c), anna.row]);
    await c.session.updateState(s.api, (state) => ({
      ...state,
      invitationNames: { [encodeBytes(anna.invitation.id)]: "Jonas Weber" },
    }));
    const first = await listed(c, s.api);
    await signName(s.api, c.session, first.views, first.me as MemberView, "Jonas Weber");
    const { views, me } = await listed(c, s.api);
    expect(await confirm(s.api, c.session, viewOf(views, anna.row), me, views)).toEqual({
      ok: true,
    });
    expect(s.certified[0] && "name" in s.certified[0]).toBe(false);
  });
});

describe("personLabel", () => {
  it("marks what only the server says, and gives nothing where nobody says anything", () => {
    expect(personLabel({ name: "Anna Weber", unconfirmedName: null })).toBe("Anna Weber");
    const marked = personLabel({ name: null, unconfirmedName: "Anna" });
    expect(marked).toBe(m.name_unconfirmed({ name: "Anna" }));
    expect(isMarkedUnconfirmed(marked as string)).toBe(true);
    expect(isMarkedUnconfirmed("Anna Weber")).toBe(false);
    expect(personLabel({ name: null, unconfirmedName: null })).toBeUndefined();
    expect(personLabel({ name: null })).toBeUndefined();
    expect(personLabel(undefined)).toBeUndefined();
    expect(hasSignedName(undefined)).toBe(false);
  });
});
