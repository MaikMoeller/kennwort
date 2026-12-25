/** Deleting one's own account on the wire (K-607, P-28) */
import { z } from "zod";

const vaultIds = z.array(z.string());
const DeletionBar = z.enum(["last-owner", "sole-manager"]);

/** GET /api/account/deletion: what deleting would do now, and what it waits for, if anything */
export const DeletionPlanWire = z.object({
  /** Absent for an account that has left the company already */
  company: z.enum(["erase", "last-owner", "leave"]).optional(),
  vaults: z.object({
    drop: vaultIds,
    leave: vaultIds,
    await: vaultIds,
    "sole-manager": vaultIds,
  }),
  refused: DeletionBar.nullable(),
});

/** The refusal of DELETE /api/account, with the vaults that need another manager first */
export const DeletionRefusedWire = z.object({ error: DeletionBar, vaults: vaultIds });

/** DELETE /api/account: done, and whether the company went with its last account */
export const DeletedWire = z.object({ deleted: z.literal(true), company: z.boolean() });
