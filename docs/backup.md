---
title: Backups
description: >-
  Back up and restore Kennwort: automatic backups with retention, storing them elsewhere, the
  notification about an old or failed backup, checking with verify and a rehearsal of the
  restore.
---

# Backups { #backups }

Everything the server knows, attached files included, is in one SQLite file (`/data/kennwort.db` in the image). A backup
is a copy of this file; the server makes it itself while it is running: at fixed intervals
or on command.

## Setting up automatic backups { #automatische-backups-einrichten }

With a directory for backups, the server backs up by itself, without cron:

```sh
KENNWORT_BACKUP_DIR=/backups
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `KENNWORT_BACKUP_DIR` | – | directory for the backups, as an absolute path; without it the server does not back up by itself |
| `KENNWORT_BACKUP_INTERVAL_HOURS` | `24` | interval between two backups in hours |
| `KENNWORT_BACKUP_KEEP` | `7` | this many backups are kept; the server deletes older ones |
| `KENNWORT_BACKUP_MAX_AGE_HOURS` | three intervals | from this age of the last backup on, owners and admins get a [notification](#die-mitteilung); never less than the interval |

The first backup is made one minute after the start, then one per interval, counted from the last
backup, also across a restart. The files are called `kennwort-<YYYYMMDD>T<hhmmss>Z.db`
(time in UTC) and are built and checked like those of [`backup`](#backup-von-hand). The server
deletes only files with exactly this name, and its own unfinished ones, directly in the directory;
everything else there is left alone.
If the server's clock was ahead for a while, the next backup comes as soon as it is right again. The
backup just written always stays; those dated in the future are older than they say and go first.
The server makes them in a process of its own and keeps answering meanwhile; only one runs at a
time. If the server stops during a backup, the unfinished file goes before the next one.

Every backup is a full copy, attached files included: with 1 GiB of files and seven backups kept, the
directory needs over 7 GiB, and room for one more while the next is made. On a busy test machine a backup of 5 GiB
took 12 to 37 seconds. With much more, keep fewer backups there and let a deduplicating tool such as restic keep the history.

The directory belongs on a **different disk** from the database; a backup in the same
volume survives an error in the database, but not the loss of the volume. The server must
be allowed to write to it (user 65532 in the image):

```yaml
# Docker Compose: compose.override.yaml next to compose.yaml
services:
  kennwort:
    environment:
      KENNWORT_BACKUP_DIR: /backups
    volumes:
      - /mnt/backup/kennwort:/backups   # chown 65532:65532, chmod 700
```

```ini
# Podman Quadlet: in [Container] of kennwort.container, KENNWORT_BACKUP_DIR=/backups in kennwort.env
Volume=/mnt/backup/kennwort:/backups:Z
```

## Storing the backups elsewhere { #die-backups-auslagern }

A second disk in the same machine burns along with it. Fetch the files from the server regularly;
entries and vaults are in them only encrypted ([What a backup contains](#was-ein-backup-enthalt)),
but they still belong only in hands you would give the database to.

```sh
# rsync to another machine; --ignore-existing never touches existing copies
rsync -a --ignore-existing --exclude '*.partial-*' /mnt/backup/kennwort/ backup@nas.example.de:kennwort/

# restic: encrypted, deduplicated, with its own retention
restic -r sftp:backup@nas.example.de:/srv/restic/kennwort backup --exclude '*.partial-*' /mnt/backup/kennwort
restic -r sftp:backup@nas.example.de:/srv/restic/kennwort forget --keep-daily 14 --keep-monthly 12 --prune
```

Both run on the host, for example as a systemd timer once a day; the time of the backup drifts
(after a restart, a failure or a backup by hand), and nothing has to be
adjusted to it. A finished file never changes again: the server first writes every backup as
`….partial-…`, hence the exclusion, and renames it only once it has been checked.

## The notification { #die-mitteilung }

Owners and admins of every company on the server get a [notification](mitteilungen.md), in the
bell and, where switched on, as a push, when

- an automatic backup **fails** (directory missing, no space, no write permission); the
  server then tries again every hour, or
- the last backup is **older than the allowed age** (`KENNWORT_BACKUP_MAX_AGE_HOURS`); as long as none
  has ever run, the time since the server's start counts.

Every failure is reported once, and again only if a backup succeeded in between.
Members get nothing. The log gives the reason (`automatic backup failed`), the
[operator status](verwaltung.md#betreiber-auskunft) the time of the last backup.

Without `KENNWORT_BACKUP_DIR`, the notification about the age exists only if you set the allowed age: for
servers that back up with `backup` and cron. If you back up another way, for example with snapshots of the volume,
leave both out; Kennwort does not learn of those.

## Backup by hand { #backup-von-hand }

```sh
# Docker Compose
docker compose exec kennwort /app/kennwort-server backup /data/backups/kennwort-$(date +%F).db
docker compose cp kennwort:/data/backups/kennwort-$(date +%F).db ./

# Podman Quadlet
podman exec kennwort /app/kennwort-server backup /data/backups/kennwort-$(date +%F).db
podman cp kennwort:/data/backups/kennwort-$(date +%F).db ./
```

`backup` uses SQLite's `VACUUM INTO` to read a single moment of the database, even while people are saving
entries; half a transaction never gets in. The copy is first made under a
different name, checked with `PRAGMA integrity_check` and only then renamed: a file under
the backup's name is always whole. `backup` never overwrites an existing file, and only its owner may
read the copy (0600). The command needs only `KENNWORT_DATABASE`, not the
session secret. It records the time in the database; the
[operator status](verwaltung.md#betreiber-auskunft) gives it as `lastBackupAt`.

Simply copying the file while the server is running is not a backup: in WAL mode, part
of the data is in `kennwort.db-wal`, and the copy may fall in the middle of a write.

## Checking a backup { #ein-backup-prufen }

```sh
docker compose exec kennwort /app/kennwort-server verify /backups/kennwort-20261211T030100Z.db
# {"time":"…","level":"info","message":"backup intact","file":"…","migrations":29}
```

`verify` reads the file without changing it or the database, and needs no setting: it
reports `backup intact` (code 0) or `backup not usable` (code 1) with the reason: `no-backup` (no
file), `damaged-backup` (damaged), `not-kennwort` (not a Kennwort database) or
`newer-schema` (from a newer version).

What is checked is the structure of the file with SQLite's `integrity_check` (pages, indexes, references) and the
schema, that is, whether `restore` would accept it. It does not reliably detect a single corrupted byte in the content of an entry.
A checksum helps against errors in transfer: compare `sha256sum` before and
after copying, or use `restic check --read-data`. Corrupted encrypted
content is rejected at the latest by the device that tries to decrypt it.

## What a backup contains { #was-ein-backup-enthalt }

The backup is encrypted in the same way as the database itself; the server never has more:

| In the backup | Not in the backup |
| --- | --- |
| entries, vault keys and account state, encrypted (XChaCha20-Poly1305, bound to entry, vault and version) | a plaintext entry, a password, a vault name |
| attached files, encrypted, also removed ones for 30 days | the content, name or type of a file |
| public keys, certificates with the names of the members, the policy with the company name and the signed member logs | Account Key, Secret Key, passphrase, recovery kit, a private key of an account or of the company |
| the server's sign-in data: verification values for signing in with a passphrase, passkey credentials (public), current sessions (valid for at most 7 days) | the setup code and the session secret (`KENNWORT_AUTH_SECRET`); those are in the settings, not in the database |
| notifications, the company's audit log, one-time links (their content encrypted), the VAPID key for web push, the link to the identity provider | – |

So whoever steals a backup cannot decrypt anything ([Threat model](plan.md#bedrohungsmodell),
“Database stolen”). But they can read the names of the company and its members and can try to
guess passphrases offline: the Secret
Key (128 bits, never on the server) and Argon2id help against that. With the sessions in it and the
session secret, they could pose as a signed-in device for up to seven days, without being able to read
anything. So keep backups the way you keep the database: readable only by operators, and encrypted
if they are stored off-site.

## Restoring { #wiederherstellen }

Only with the server stopped. If you restored into a running server, all its further
writes would be silently lost; `restore` therefore refuses to do it (`"reason":"in-use"`).

```sh
# Docker Compose
docker compose stop kennwort
docker compose cp ./kennwort-2026-11-23.db kennwort:/data/backups/
docker compose run --rm kennwort restore /data/backups/kennwort-2026-11-23.db
docker compose up -d

# Podman Quadlet
systemctl stop kennwort-caddy kennwort
podman run --rm -v kennwort-data:/data -v "$PWD/kennwort-2026-11-23.db:/restore.db:ro,Z" \
  ghcr.io/speicherstadt/kennwort:<version> restore /restore.db   # the version from kennwort.container
systemctl start kennwort-caddy
```

`restore` accepts only an undamaged Kennwort backup that comes from this or an older version;
the server migrates an older one when it starts. The replaced database stays next to it as
`kennwort.db.replaced-<time>` until you delete it. Restoring to a new server
works the same way: create the volume, `restore`, start, with the same
`KENNWORT_AUTH_SECRET` and the same `KENNWORT_PUBLIC_URL` (passkeys are tied to the host).

If a restore is cut off, for example by a power cut, the database can be missing afterwards. The
server then does not start with an empty one, but exits with `a restore was cut off and the database is missing`.
Run `restore` again with the same backup, or with the file the message names under `replaced` to go
back to the database from before. A leftover `kennwort.db.restoring-…` can be deleted once the server runs. To
begin with an empty database on purpose, move the `kennwort.db.replaced-…` and
`kennwort.db.restoring-…` files elsewhere first.

An older version did start with an empty database in this case. The way back is the same: stop
the server and run `restore` with the `kennwort.db.replaced-…` file that holds your data; the empty database is
set aside too.

Whatever was written after the backup is then gone: new entries, changes, members. To
the devices, an older backup looks like a server that rolls back to an old state: a
device that has already checked a newer state of a vault's log or of its account state
accepts no older one and does not show what it concerns, instead of trusting it (E-07, E-13 in the
[security design](sicherheitsdesign.md)). The
[audit log](verwaltung.md#protokoll) too then reports to every account that had seen more of it that its end
is missing or was written anew. So tell the owners and admins when you restored which
backup: only with that can they tell the message from an attack and
[accept the new state](verwaltung.md#neuen-stand-annehmen), each for their own account.

A member whose name, role or keys were signed anew after the backup appears as **Not trustworthy** on
every device that has already seen that
([P-07](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate)), and a vault whose log names
them does not open there. An owner or admin whose account has not seen it yet can confirm the member again
for everyone by signing their name anew. If all of them have seen it, one of them first signs in with a
browser that does not know their account yet: it starts with the account state from the backup. This works
only as long as no other device of that account has written its newer state to the server. Signing the name
confirms the role and the keys from the backup:

- Set the role again afterwards.
- Whoever had renewed their keys signs in with the recovery kit from before that and
  [renews them](konto.md#schlussel-erneuern) again, because the old keys count until then. Without that kit,
  a device that has not been online since the renewal still unlocks with the passphrase; otherwise only
  [company recovery](konto.md#firmen-recovery) helps, if it is on, or a new invitation.

If the [company key](konto.md#neuer-firmenschlussel) was replaced after the backup, as happens whenever an
owner or admin leaves or becomes an employee, devices that know the new one show no members and open no
vault.

To lose as little as possible, always take the most recent backup, and make one before every update and
after changing names, roles or keys, the company key included.

If someone [changed their passphrase](konto.md#passphrase-andern) after the backup, the
server knows only the old one again: it rejects the new one, and the devices that know
of the change no longer accept the old one. The person unlocks with their passkey or through **Forgot your passphrase?**
with the recovery kit and chooses a new passphrase there. If they set a new passphrase through
**Forgot your passphrase?** after the backup, the same applies, but the server then knows only the recovery kit
from before.

## Rehearsing the restore { #die-wiederherstellung-proben }

A backup that has never been restored is a hope. Twice a year, on another
machine and without touching the real server:

1. Fetch a backup stored elsewhere and check it: `kennwort-server verify <file>`.
2. Restore it into an empty directory and start a server on it, with the real
   `KENNWORT_AUTH_SECRET` and reachable only locally. With a different address, signing in works
   with passphrase and Secret Key, not with a passkey:

    ```sh
    docker run --rm -v "$PWD/probe:/data" -v "$PWD/kennwort-20261211T030100Z.db:/restore.db:ro" \
      ghcr.io/speicherstadt/kennwort:<version> restore /restore.db
    docker run --rm -v "$PWD/probe:/data" -p 127.0.0.1:8100:8100 \
      -e KENNWORT_AUTH_SECRET -e KENNWORT_UPDATE_CHECK=false -e KENNWORT_PUSH=false \
      ghcr.io/speicherstadt/kennwort:<version>
    ```

    The directory `probe` and the backup file must belong to user 65532: only its owner may
    read the file (0600), and a file the server cannot read is reported as
    `damaged-backup`.

3. Sign in at `http://localhost:8100`, open a vault, read an entry.
4. Stop the container and delete `probe`. Note how long it took.

Both are tested in CI: one test makes a backup of a running server with Weber Haustechnik,
restores it into a fresh server and opens Jonas's account there the way the command line does, with
every check (`apps/cli/src/backup-restore.integration.test.ts`); the server tests check the
refusals (`apps/server/src/operations`).
