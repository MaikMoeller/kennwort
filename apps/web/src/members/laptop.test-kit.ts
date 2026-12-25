/** A second device of the company's owner, for the tests of roles and roots (#315) */
import { withCertificates } from "@kennwort/client/root/certificates.ts";
import { acceptRootChange, checkMembers, rotateRoot } from "@kennwort/core";
import type { jonasCompany, Row, server } from "./members.test-kit.ts";

/** Jonas's laptop replaces the root, as replaceRoot leaves it in the account state */
export const laptopReplacesRoot = async (
  jonas: Awaited<ReturnType<typeof jonasCompany>>,
  s: Pick<ReturnType<typeof server>, "api" | "state">,
  rows: Row[],
  now: number,
  policy: Parameters<typeof rotateRoot>[0]["policy"],
) => {
  const open = jonas.session.opened();
  if (!open?.state.rootSecretKey) throw new Error("no root key");
  const rotation = rotateRoot({
    rootSecretKey: open.state.rootSecretKey,
    companyId: jonas.certificate.companyId,
    views: checkMembers(jonas.rootPublicKey, rows),
    policy,
    now,
    seen: open.state.certificates,
  });
  await s.api.replaceRoot("t", rotation);
  const accepted = acceptRootChange(open.state, [rotation.change], rotation.rootSecretKey);
  if (!accepted) throw new Error("not accepted");
  s.state.otherDeviceWrites(open.accountKey, {
    ...withCertificates(accepted, rotation.certificates),
    policy: rotation.policy.version,
  });
};
