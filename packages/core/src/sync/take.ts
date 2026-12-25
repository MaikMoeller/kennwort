/** Taking one record of the server into what the device knows, after the checks of P-09 */
import { idKey } from "../membership/verify-log.ts";
import type { Known, Refused, SyncContext } from "./device.ts";
import { type EntryRecord, recordOpener } from "./record.ts";

/** The key a record of this epoch was sealed under, if the device holds it; else the current one */
export const ringOf = (ctx: SyncContext, epoch: number) =>
  ctx.older?.find((ring) => ring.epoch === epoch) ?? ctx.ring;

/** Checks one pulled record against what the device knows by then: into `known`, or into `refused` */
export const taking = (ctx: SyncContext, known: Map<string, Known>, refused: Refused[]) => {
  const open = recordOpener(ctx.log, ctx.trust);
  return (record: EntryRecord) => {
    const { entryId, version, epoch } = record;
    const refuse = (error: Refused["error"]) => void refused.push({ entryId, version, error });
    const mine = known.get(idKey(entryId));
    const knownVersion = mine?.version ?? 0;
    if (epoch > ctx.log.epoch) return refuse("newer-epoch");
    const opened = open(record, ringOf(ctx, epoch), knownVersion);
    if (!opened.ok) {
      if (opened.error !== "stale") return refuse(opened.error);
      // The version the device already has is no news; an older one is a rollback (E-13)
      return version < knownVersion ? refuse("rollback") : undefined;
    }
    // An entry's epoch never goes back: every honest writer seals the next version under the key
    // of the newest epoch it opened the entry in, and the server takes versions only in the current
    // epoch (P-11). A newer version of an older epoch comes from a writer kept from the rotation.
    if (epoch < (mine?.key?.epoch ?? 0)) return refuse("older-epoch");
    // Only another tombstone follows a tombstone: no server and no editor brings an entry back
    if (mine?.gone && !opened.value.gone) return refuse("deleted");
    known.set(idKey(entryId), {
      entryId,
      version,
      content: opened.value.content,
      key: { entryKey: opened.value.entryKey, epoch },
      ...(opened.value.gone && { gone: true as const }),
    });
  };
};
