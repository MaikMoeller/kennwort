/** What the members tests share: Jonas's company, Anna's answer and a server in memory */
import type { RecoveryApi } from "@kennwort/client/session/recovery-api.ts";
import {
  type AccountUpload,
  type Certificate,
  createAccount,
  emptyState,
  encodeBytes,
  invitationMac,
  type MembersWire,
  newInvitation,
  type OpenInvitation,
  type Policy,
  type RootRotation,
} from "@kennwort/core";
import { ed25519KeyPair, type RootChange } from "@kennwort/crypto";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";
import { loadMembers, type MembersDeps } from "./members.ts";

export type Row = Parameters<typeof MembersWire.parse>[0] extends unknown
  ? ReturnType<typeof MembersWire.parse>["members"][number]
  : never;

export const jonasCompany = async () => {
  let upload: AccountUpload | undefined;
  let certificate: Certificate | undefined;
  const api = fakeApi({
    setup: async (_code, _companyId, u) => {
      upload = u;
      return { ok: true, value: "token-1" };
    },
    uploadKeys: async (_t, _u, c) => {
      certificate = c;
      return true;
    },
  });
  const session = createSession({ api, storage: memory(), derive });
  await session.setUp("richtiger-code", PASSPHRASE);
  const opened = session.opened();
  if (!opened || !upload || !certificate || !opened.state.rootSecretKey) throw new Error("setup");
  const rootPublicKey = ed25519KeyPair(opened.state.rootSecretKey).publicKey;
  return { session, opened, upload, certificate, rootPublicKey };
};

export const ownerRow = (c: Awaited<ReturnType<typeof jonasCompany>>): Row => ({
  id: c.opened.accountId,
  role: "owner",
  name: null,
  xwingPublicKey: c.certificate.xwingPublicKey,
  edPublicKey: c.certificate.edPublicKey,
  certificate: c.certificate,
  invitation: null,
});

/** Anna answered Jonas's invitation; `secret` lets a test make the MAC with another secret */
export const annaRow = (c: Awaited<ReturnType<typeof jonasCompany>>, secret?: Uint8Array) => {
  const invitation = newInvitation(c.opened.accountKey, c.opened.accountId);
  const anna = createAccount(
    "Anna Heizung Bad Fliese",
    emptyState(c.opened.state.rootFingerprint),
    { derive },
  );
  const bundle = {
    accountId: anna.accountId,
    xwingPublicKey: anna.upload.xwingPublicKey,
    edPublicKey: anna.upload.edPublicKey,
  };
  const row: Row = {
    id: anna.accountId,
    role: "member",
    name: "Anna",
    xwingPublicKey: bundle.xwingPublicKey,
    edPublicKey: bundle.edPublicKey,
    certificate: null,
    invitation: {
      id: invitation.id,
      sealedSecret: invitation.sealedSecret,
      mac: invitationMac(secret ?? invitation.secret, invitation.id, bundle),
    },
  };
  return { row, invitation, account: anna };
};

/** The device someone accepted Jonas's invitation on: the open session, its upload and its bundle */
export const invitedDevice = async (c: Awaited<ReturnType<typeof jonasCompany>>) => {
  let upload: AccountUpload | undefined;
  const api = fakeApi({
    accept: async (_id, _token, u) => {
      upload = u;
      return { ok: true, value: "token-2" };
    },
  });
  const session = createSession({ api, storage: memory(), derive });
  await session.accept(
    "BQUFBQUFBQUFBQUFBQUFBQ",
    "einladung",
    c.opened.state.rootFingerprint,
    new Uint8Array(32).fill(8),
    PASSPHRASE,
  );
  const opened = session.opened();
  if (!opened || !upload) throw new Error("accept");
  const bundle = {
    accountId: opened.accountId,
    xwingPublicKey: opened.keyBlock.xwing.publicKey,
    edPublicKey: opened.keyBlock.ed.publicKey,
  };
  return { session, opened, upload, bundle };
};

/** The members as Jonas's session loads them now, with the view of the one in this row */
export const loadListed = async (
  api: MembersDeps,
  c: Awaited<ReturnType<typeof jonasCompany>>,
  row: Row,
) => {
  const opened = c.session.opened();
  if (!opened) throw new Error("locked");
  const loaded = await loadMembers(api, opened, c.session.updateState);
  if (!loaded.ok) throw new Error(loaded.error);
  const { views, me } = loaded.value;
  const listed = views.find((v) => encodeBytes(v.accountId) === encodeBytes(row.id));
  if (!listed) throw new Error("not listed");
  return { views, me, listed };
};

/** A company without company recovery (K-307 part c): no key, no grant, no deposit */
export const noRecovery: RecoveryApi = {
  saveRecoveryKey: async () => false,
  recoveryGrant: async () => undefined,
  heldDeposit: async () => undefined,
  saveDeposit: async () => false,
  memberRecovery: async () => undefined,
  answerRecovery: async () => false,
  auditAction: async () => false,
};

/** As the real server: an invitation stays open until it is accepted, revoked or a week old */
const invitationCalls = (calls: string[], open: OpenInvitation[]) => {
  const invitedAt = Date.UTC(2026, 11, 11, 9);
  return {
    invite: async (_token, invitation, label) => {
      const expiresAt = invitedAt + 7 * 24 * 60 * 60 * 1000;
      open.push({ id: invitation.id, label, createdAt: invitedAt, expiresAt });
      return { token: "einmal", expiresAt };
    },
    openInvitations: async () => [...open],
    revokeInvitation: async (_token, id) => {
      calls.push("revoke");
      const index = open.findIndex((invitation) => encodeBytes(invitation.id) === encodeBytes(id));
      if (index >= 0) open.splice(index, 1);
      return index >= 0;
    },
  } satisfies Partial<MembersDeps>;
};

export const server = (c: Awaited<ReturnType<typeof jonasCompany>>, rows: Row[]) => {
  const state = stateServer(c.upload);
  const calls: string[] = [];
  const left: Uint8Array[] = [];
  const certified: Certificate[] = [];
  const roles: { certificate: Certificate; rootGrant: Uint8Array | undefined }[] = [];
  // As the real server: a new root comes with its change, its policy and its certificates (K-307 f)
  const company = {
    rootPublicKey: c.rootPublicKey as Uint8Array,
    rootChanges: [] as RootChange[],
    policy: null as Policy | null,
  };
  const rotations: Omit<RootRotation, "rootSecretKey">[] = [];
  const open: OpenInvitation[] = [];
  const keyBlocks: Uint8Array[] = [];
  const api: MembersDeps = {
    ...state.deps,
    writeState: async (...args) => {
      calls.push("state");
      return state.deps.writeState(...args);
    },
    company: async () => ({
      id: encodeBytes(c.certificate.companyId),
      rootPublicKey: company.rootPublicKey,
      policy: company.policy,
      recoveryPublicKey: null,
      rootChanges: company.rootChanges,
    }),
    members: async () => rows,
    ...invitationCalls(calls, open),
    certify: async (_token, certificate) => {
      calls.push("certify");
      certified.push(certificate);
      return true;
    },
    // as the real server: the named certificate takes the place of the one before
    nameMember: async (_token, certificate) => {
      calls.push("name");
      const index = rows.findIndex((r) => encodeBytes(r.id) === encodeBytes(certificate.accountId));
      const row = rows[index];
      if (row) rows[index] = { ...row, certificate };
      return row !== undefined;
    },
    rootGrant: async () => undefined,
    savePolicy: async (_token, policy) => {
      company.policy = policy;
      return true;
    },
    replaceRoot: async (_token, rotation) => {
      calls.push("root");
      rotations.push(rotation);
      company.rootPublicKey = rotation.change.newRootPublicKey;
      company.rootChanges.push(rotation.change);
      company.policy = rotation.policy;
      for (const certificate of rotation.certificates) {
        const index = rows.findIndex(
          (r) => encodeBytes(r.id) === encodeBytes(certificate.accountId),
        );
        const row = rows[index];
        if (row)
          rows[index] = { ...row, certificate, previous: row.certificate ? [row.certificate] : [] };
      }
      return true;
    },
    writeKeyBlock: async (_token, sealed) => {
      calls.push("key-block");
      keyBlocks.push(sealed);
      return true;
    },
    ...noRecovery,
    // as the real server: only a later certificate takes the place of the one before (#315)
    changeRole: async (_token, certificate, rootGrant) => {
      calls.push("role");
      const index = rows.findIndex((r) => encodeBytes(r.id) === encodeBytes(certificate.accountId));
      const row = rows[index];
      if (row?.certificate && row.certificate.issuedAt >= certificate.issuedAt) return "stale";
      if (row) rows[index] = { ...row, role: certificate.role, certificate };
      roles.push({ certificate, rootGrant });
      return "ok";
    },
    // as the real server: the account is marked as left and listed with the time
    leave: async (_token, accountId) => {
      calls.push("leave");
      left.push(accountId);
      const index = rows.findIndex((row) => encodeBytes(row.id) === encodeBytes(accountId));
      const row = rows[index];
      if (row) rows[index] = { ...row, leftAt: 1_800_000_000_000 };
      return row !== undefined;
    },
  };
  return { api, calls, certified, roles, state, left, company, rotations, keyBlocks, open };
};
