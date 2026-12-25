/** Changes to a member and to the policy on the wire (K-304) */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";
import { CertificateWire } from "../sync/wire.ts";
import { RECOVERY_GRANT_LENGTH } from "./recovery-key.ts";
import { ROOT_GRANT_LENGTH } from "./root-grant.ts";

/** PUT /api/members/:id/role */
export const RoleChange = z.object({
  certificate: CertificateWire,
  rootGrant: bytes(ROOT_GRANT_LENGTH).optional(),
  /** The company recovery key for a new owner, while the company has one (K-307 part c) */
  recoveryGrant: bytes(RECOVERY_GRANT_LENGTH).optional(),
});
/** The answer: the member's role now */
export const RoleChangedWire = z.object({ role: CertificateWire.shape.role });

/** The answer to a new policy or recovery key: the version of the policy in force */
export const PolicySavedWire = z.object({ version: z.number().int().positive() });
