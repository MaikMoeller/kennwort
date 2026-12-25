/**
 * How much the server takes and keeps (#181, docs/verwaltung.md, "Limits"): the size of a request,
 * and per company and account what one member, or whoever stole a session, can store. Without
 * them one account could fill the disk for every company on the server.
 */
import type { LimitWire, WireInput } from "@kennwort/core";
import {
  ATTACHMENT_CHUNK_LENGTH,
  ATTACHMENT_CHUNK_OVERHEAD,
  attachmentLength,
} from "@kennwort/crypto";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { refuse } from "../web/reply.ts";

/** No request body is larger; Caddy (docker/Caddyfile) and Bun.serve refuse the same before */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** One record holds one entry; 1 MiB leaves room for attachments' keys, their files go apart */
export const MAX_RECORD_BYTES = 1024 * 1024;

export type Limits = {
  /** Vaults of one company */
  companyVaults: number;
  /** Vaults one account created */
  accountVaults: number;
  /** Versions the server keeps of one entry */
  entryVersions: number;
  /** Bytes of entry records of one company: ciphertexts and signatures */
  companyBytes: number;
  /** Bytes of one attached file, before it is padded (#195) */
  attachmentBytes: number;
  /** Bytes of the attached files of one company, padded; apart from its entries */
  companyAttachmentBytes: number;
};

export const DEFAULT_LIMITS: Limits = {
  companyVaults: 1000,
  accountVaults: 200,
  entryVersions: 1000,
  companyBytes: 1024 * 1024 * 1024,
  attachmentBytes: 25 * 1024 * 1024,
  companyAttachmentBytes: 1024 * 1024 * 1024,
};

/**
 * The rewrite after a key change (P-11) is taken beyond the storage limit, until the company holds
 * this many times the limit: a manager can change a key as often as they like, so without a
 * ceiling the exception would be a way around the limit
 */
export const REWRITE_STORAGE_FACTOR = 2;

/** Audit events one account signs itself within 24 hours; fixed, like the size of a request */
export const AUDIT_EVENTS_PER_DAY = 1000;

/**
 * Uploads one account may have open, announced and not yet named by an entry (#195). They reserve
 * room, so without this ceiling one account could hold all of the company's without sending a byte
 */
export const OPEN_ATTACHMENTS = 20;

/**
 * The bytes these uploads may reserve together: a quarter of the company's room, so that two
 * accounts cannot keep everyone else out, but always one file of the largest size
 */
export const openAttachmentBytes = (
  limits: Pick<Limits, "attachmentBytes" | "companyAttachmentBytes">,
) => Math.max(limits.companyAttachmentBytes / 4, attachmentLength(limits.attachmentBytes));

/** Which limit kept a request out; the clients name it to the person */
export type LimitName = WireInput<typeof LimitWire>["limit"];
export const limitReached = (limit: LimitName) => ({ error: "limit", limit }) as const;

const tooLarge = (maxSize: number): MiddlewareHandler =>
  bodyLimit({ maxSize, onError: (c) => refuse(c, "too-large", 413) });

/** Before every route: a declared length over the limit is refused unread, a stream cut off */
export const limitBody = tooLarge(MAX_BODY_BYTES);
export const limitRecord = tooLarge(MAX_RECORD_BYTES);
/** One sealed chunk of an attached file (F-16) */
export const limitChunk = tooLarge(ATTACHMENT_CHUNK_LENGTH + ATTACHMENT_CHUNK_OVERHEAD);

/** How long a measured sum is trusted before it is measured anew; deletions are rare (K-607) */
export const USAGE_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * The stored bytes per company, measured in the database once and counted on from there: summing
 * a company's records on every write would cost more with every record it has (K-702). One server
 * process writes the database, so the count is exact between two measurements.
 */
export const usageMeter = (measure: (companyId: string) => number, now: () => number) => {
  const known = new Map<string, { bytes: number; at: number }>();
  const usage = (companyId: string) => {
    const kept = known.get(companyId);
    if (kept && now() - kept.at < USAGE_MAX_AGE_MS) return kept;
    const fresh = { bytes: measure(companyId), at: now() };
    known.set(companyId, fresh);
    return fresh;
  };
  return {
    bytes: (companyId: string) => usage(companyId).bytes,
    add: (companyId: string, bytes: number) => {
      const kept = known.get(companyId);
      if (kept && now() - kept.at < USAGE_MAX_AGE_MS)
        known.set(companyId, { ...kept, bytes: kept.bytes + bytes });
      else known.delete(companyId);
    },
  };
};

export type UsageMeter = ReturnType<typeof usageMeter>;
