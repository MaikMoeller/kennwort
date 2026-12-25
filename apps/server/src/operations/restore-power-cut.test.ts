import { fstatSync, fsyncSync, mkdtempSync, renameSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { migrate, openDatabase } from "../db/database.ts";
import { restoreDatabase } from "./restore.ts";

// #323: a rename can reach the disk before the bytes of the file it names. After a power cut the
// database would be an empty file, and the server would start with that
it("writes the copy to the disk before it becomes the database, and the names after", () => {
  const directory = mkdtempSync(join(tmpdir(), "kennwort-power-cut-"));
  const database = join(directory, "kennwort.db");
  const backup = join(directory, "backup.db");
  for (const path of [database, backup]) {
    const db = openDatabase(path);
    migrate(db);
    // As in operations.test.ts: close() alone leaves the database open
    db.$client.exec("PRAGMA journal_mode = DELETE");
    db.$client.close();
  }
  const steps: (number | string)[] = [];
  const disk = {
    sync: (fd: number) => {
      steps.push(fstatSync(fd).ino);
      fsyncSync(fd);
    },
    rename: (from: string, to: string) => {
      steps.push(to === database ? "in place" : "set aside");
      renameSync(from, to);
    },
  };
  expect(restoreDatabase(backup, database, { now: () => 1, disk })).toMatchObject({ ok: true });
  const names = statSync(directory).ino;
  expect(steps).toEqual([statSync(database).ino, names, "set aside", "in place", names]);
});
