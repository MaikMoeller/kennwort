/**
 * Deletes attached files nobody needs any more (#195, P-29): uploads no version of an entry ever
 * claimed, such as those that broke off, and files the entry's newest version has not named for as
 * long as the trash keeps an entry. The sweep is one statement, and the one server process runs one
 * transaction at a time, so a version claims a file before the sweep or finds it gone.
 */
import { and, isNull, lte, or } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { attachments } from "../db/schema.ts";
import { realTimers, type Timers } from "../updates/update-check.ts";

const HOUR_MS = 60 * 60 * 1000;
export const ATTACHMENT_SWEEP_MS = HOUR_MS;
/** From the announcement on, however far the upload came */
export const UNCLAIMED_MS = 24 * HOUR_MS;
/** As long as an entry lies in the trash */
export const RELEASED_MS = 30 * 24 * HOUR_MS;

/** One sweep; how many files it deleted, their chunks go with them */
export const sweepAttachments = (db: Db, now: number) =>
  db
    .delete(attachments)
    .where(
      or(
        and(isNull(attachments.claimedAt), lte(attachments.createdAt, now - UNCLAIMED_MS)),
        lte(attachments.releasedAt, now - RELEASED_MS),
      ),
    )
    .returning({ id: attachments.id })
    .all().length;

/** Sweeps at the start, for what a stopped server left, and then every hour */
export const startAttachmentSweep = (
  deps: { db: Db; now: () => number },
  timers: Timers = realTimers,
) => {
  const sweep = () => void sweepAttachments(deps.db, deps.now());
  sweep();
  timers.every(ATTACHMENT_SWEEP_MS, sweep);
};
