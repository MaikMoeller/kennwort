/**
 * Answers about the account that hold more than this client reads (wire.ts). The server's are typed
 * by them; apart, so the web app starts without them (#275)
 */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";
import { CertificateWire } from "../sync/wire.ts";
import { InvitedWire, SessionWire, StoredWire } from "./wire.ts";

/** GET /api/account/keys in full: the public keys and the certificate too, for other clients */
export const AccountKeysWire = StoredWire.extend({
  xwingPublicKey: bytes(1216),
  edPublicKey: bytes(32),
  certificate: CertificateWire.nullable(),
});

/** The answer to a setup names the new company as well */
export const SetupWire = SessionWire.extend({ companyId: z.string() });

/** The answer to an invitation in full: the ID too, which the creating client picked itself */
export const InvitationCreatedWire = InvitedWire.extend({ id: z.string() });
