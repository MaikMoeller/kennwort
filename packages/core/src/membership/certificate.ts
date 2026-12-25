/**
 * Certificates of docs/sicherheitsdesign.md (F-06, P-07): the company root key signs an employee's
 * key bundle, so a client takes public keys only from a certificate it has checked, never raw from
 * the server (E-05, E-10).
 *
 *   bundle         = enc("kennwort/bundle/v1", account, xwingPk, edPk)
 *   certificate v1 = enc(bundle, company, role, issuedAt) ‖ F-03(root, "certificate", …)
 *   certificate v2 = enc("kennwort/certificate/v2", bundle, company, role, issuedAt, name)
 *                    ‖ F-03(root, "certificate", …)
 *
 * v2 (#190) signs the member's name with the bundle, so the server cannot give a name to another
 * key. A certificate with a name is v2, one without is v1: still read, but it confirms no name. The
 * two never sign the same bytes: v1 signs four fields, v2 one that starts with its own label.
 */
import { bundleFingerprint, encode, sign, verify } from "@kennwort/crypto";
import { encodeBytes } from "../sync/bytes.ts";
import { isMemberName } from "./member-name.ts";

export type CompanyRole = "owner" | "admin" | "member";

export type Certificate = {
  accountId: Uint8Array;
  xwingPublicKey: Uint8Array;
  edPublicKey: Uint8Array;
  companyId: Uint8Array;
  role: CompanyRole;
  issuedAt: number;
  /** The member's name in its clean form (member-name.ts); only in v2 */
  name?: string | undefined;
  signature: Uint8Array;
};

export type Unsigned = Omit<Certificate, "signature">;

const bundle = (c: Unsigned) =>
  encode("kennwort/bundle/v1", c.accountId, c.xwingPublicKey, c.edPublicKey);
const fields = (c: Unsigned) =>
  c.name === undefined
    ? [bundle(c), c.companyId, c.role, c.issuedAt]
    : [encode("kennwort/certificate/v2", bundle(c), c.companyId, c.role, c.issuedAt, c.name)];

/** The bytes a v2 certificate signs under F-03, for the test vectors */
export const certificateMessage = (c: Unsigned & { name: string }) => fields(c)[0] as Uint8Array;

const named = (c: Unsigned) => c.name === undefined || isMemberName(c.name);

/** Signs the certificate; a name must be clean already (cleanMemberName), anything else throws */
export const certify = (rootSecretKey: Uint8Array, unsigned: Unsigned): Certificate => {
  if (!named(unsigned)) throw new Error("bad-name");
  return { ...unsigned, signature: sign(rootSecretKey, "certificate", ...fields(unsigned)) };
};

/**
 * enc() writes every string in NFC, so a name in another form would carry the same signature: a
 * name counts only in its one clean form
 */
export const isCertified = (rootPublicKey: Uint8Array, certificate: Certificate): boolean =>
  named(certificate) &&
  verify(rootPublicKey, certificate.signature, "certificate", ...fields(certificate));

/** Everything isCertified reads, as one text: two that differ in a byte never give the same */
const checked = (rootPublicKey: Uint8Array, c: Certificate) =>
  JSON.stringify([
    ...[rootPublicKey, c.signature, c.accountId, c.xwingPublicKey, c.edPublicKey, c.companyId].map(
      encodeBytes,
    ),
    c.role,
    c.issuedAt,
    c.name,
  ]);

const answers = new WeakMap<object, Map<string, boolean>>();

/**
 * isCertified, with each signature checked once per load: every entry of every log asks for the
 * same few certificates (issue #339). `load` is the object one load works with, its Trust; the
 * answers go with it, and another load checks again. They are kept by everything the check reads,
 * never by object or account: a certificate changed in any byte, or another root, is checked anew.
 */
export const isCertifiedIn = (
  load: object,
  rootPublicKey: Uint8Array,
  certificate: Certificate,
): boolean => {
  const known = answers.get(load) ?? new Map<string, boolean>();
  answers.set(load, known);
  const key = checked(rootPublicKey, certificate);
  const answer = known.get(key) ?? isCertified(rootPublicKey, certificate);
  known.set(key, answer);
  return answer;
};

export const certificateFingerprint = (certificate: Certificate) =>
  bundleFingerprint(certificate.xwingPublicKey, certificate.edPublicKey);
