/** The sign-in on the wire (docs/sicherheitsdesign.md, P-02): the challenge and the token (requests.ts has the rest) */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";

/** The challenge, for a sign-in and for confirming a deletion (P-28) */
export const ChallengeWire = z.object({
  challengeId: z.string(),
  challenge: bytes(32),
  accountSalt: bytes(16),
});

/** The session of a sign-in */
export const TokenWire = z.object({ token: z.string().min(1) });
