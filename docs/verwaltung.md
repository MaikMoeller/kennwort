---
title: Administration
description: >-
  Kennwort for owners and admins: members, roles, company policies, vaults, audit log,
  security report, the server's limits and how to run it.
---

# Administration { #verwaltung }

This page is the overview for owners and admins: what there is to manage and where to find it.
Every change to memberships is signed by a device; the server only stores it and cannot
give anyone access in secret.

## Members and roles { #mitglieder-und-rollen }

| Task | Who | Where |
| --- | --- | --- |
| Invite and confirm someone | Owner, Admin | [Invite members](konto.md#mitglieder-einladen) |
| Change a role (Owner, Admin, Employee) | Owner | [Roles](konto.md#rollen) |
| Remove someone from the company | Owner, Admin | [Leaving the company](konto.md#austritt-aus-der-firma) |
| Create a new company key | Owner, Admin | [New company key](konto.md#neuer-firmenschlussel) |
| Let new people join through the identity provider | Owner, Admin | [Single sign-on](anmeldedienst.md#neue-personen-aufnehmen) |

## Company policies { #firmen-richtlinien }

Under **Team → Members → Company policies** an owner sets what applies to everyone:
the time until automatic locking ([Lock automatically](konto.md#automatisch-sperren)) and
company recovery ([Company recovery](konto.md#firmen-recovery)). The
policies are signed with the company key; the server cannot change them.

## Vaults { #tresore }

Vaults organize the logins. Whoever manages a vault gives people access directly – also
several at once or for a limited time –, answers access requests and takes people out again;
after that, Kennwort changes the vault key and puts everything the person could read under
“To change”. More under [Vaults](tresore.md) and [Team](team.md).

## Tracing and checking { #nachvollziehen-und-prufen }

- **Audit log**: who did what and when, as a hash chain that cannot be changed in places, to be
  read under [Audit log](#protokoll);
  exports, one-time links and recoveries are in it, as is the lock of an origin after
  a series of wrong sign-ins (`sign-in-locked`, at most one entry per account in 15 minutes).
- **New device**: When a device signs in that an account did not know yet, the person gets
  a [notification](mitteilungen.md) with a link to their device list.
- **Security overview and monthly report**: weak, reused and leaked
  passwords, for owners and admins every month as a report ([Security overview](sicherheit.md)).
- **Export**: Owners and admins export vaults encrypted, as a KeePass file or CSV
  ([Import and export](import-export.md)).

## Audit log { #protokoll }

**Settings → Company → Audit log** shows owners and admins the company's audit log: time,
person, action and what it was about, the newest first. Members do not see the item, and the
server does not hand the log out to them either. Who opened a single entry is not
in it.

- **Filter**: period (whole days by your device's clock), person (who did something or whom
  it concerns), action and vault (including exports that contained all vaults). Your device filters
  itself: the server does not learn what you are looking for, and cannot use the filter to justify what it
  leaves out.
- **Page by page**: Kennwort first loads the newest 500 events, and older ones only when the filter,
  “Show more”, an export or “Check the whole log” needs them.
- **Names**: A name without an addition is signed with the company key. If nobody has signed
  it, “(name unconfirmed)” is next to it. Accounts and vaults your device does not know
  are shown with the beginning of their ID.

### What your device checks { #was-dein-gerat-pruft }

Your device recomputes the hash chain over everything loaded itself, also from one page to the next,
and says under **Check** how far it got: “All … events checked” only once the first
event is included, otherwise the numbers from and to. If a line is missing, was changed or a
signature does not match, it says **“The log is wrong.”** there in red, with the number. In addition, your
account remembers how long the log was and what it ended with. If it is shorter or different
the next time, the page reports that too, in addition to everything it finds in the chain.

### Accept the new state { #neuen-stand-annehmen }

If the server was restored from a [backup](backup.md#wiederherstellen), the log is
shorter than or different from what your account knows. The message stays until you choose **Accept the new state**.

1. Ask whoever runs the server whether a backup was restored, and when.
2. If so: **Accept the new state**, read the dialog and confirm. It says how many events
   your account had seen and how many the server still shows, or from where on they may have been replaced.
3. If not: cancel. Then someone cut or rewrote the log, and once you have
   accepted, your account no longer reports it.

The button exists only if the chain itself is right back to the first event. It applies to your account on
all devices; other owners and admins decide for themselves. If the log gets shorter again after that,
the page reports it anew.

### What the check does not prove { #was-die-prufung-nicht-beweist }

Even if everything is green, you do not know

- whether something is missing at the end that this device does not know of yet: the server can
  hold back the newest events;
- whether the server wrote everything down and made nothing up: it writes most lines itself.
  Only exports, recoveries, renewed keys and opened emergency access were signed by a
  device;
- whether the times are right: they are the server's clock.

**“Signature cannot be checked”** means: your device does not know the key the line
is signed with, or it is signed with an older key of the account and comes after such a line, so nobody can tell
whether that key still counted. That happens when an account or its new keys are not
confirmed yet or someone renewed them twice before they were confirmed. It can also be a forgery; ask the person whether
it was them. Under **Check** it says how many there are, and then it does not turn green. If the key
at this point can only have been a different one, the page reports the line as wrong.

### Exporting the audit log { #protokoll-exportieren }

**As CSV** and **As JSON** write exactly the events of the filtered view to a file, including
those not shown yet, the oldest first. Before that, your device loads and checks the whole log. The
export itself is in the log, with the format and number of lines and signed by your device;
without this entry there is no file.

- **CSV** is for the spreadsheet. Cells that would be a formula there start with an
  apostrophe, so that a name like `=…` executes nothing.
- **JSON** also contains the filter, the result of the check and every event as it is in the
  chain. Unfiltered, the chain can be recomputed from it without Kennwort
  ([P-20](sicherheitsdesign.md#p-20-audit-log)).

If the log is wrong or a signature cannot be checked, the export is still available; the
JSON states both. In the CSV, the column `signature_check` says for each line `checked`, `unchecked`
(cannot be checked), `wrong`, `unknown` (the check did not get that far) or `none` (written by the
server, without a signature). Whether the chain is right is only in the JSON. If you lock Kennwort while the export is running, no file is created.

## Limits { #grenzen }

The server does not accept and store unlimited amounts. This way a single account, or whoever stole a
session, can fill neither the memory nor the disk for all companies on the server.

These are fixed:

- **Requests**: at most 2 MiB per request, on every route and also without signing in. The
  server rejects more with `413`; with `docker/Caddyfile`, Caddy already does not pass more on.
- **Entries**: at most 1 MiB per version of an entry, measured by the request as it is
  transmitted; the encrypted content itself may thus have around 780 KB. Attached files do not count
  here, they have limits of their own.
- **Uploads of files**: at most 20 per account that no entry names yet; whatever no entry names within
  24 hours of its announcement is deleted.
- **Audit events** that an account signs itself (export, recovery, key change,
  emergency access): at most 1,000 per account in 24 hours.
- **Renewing keys**: Whoever renews their account keys ([Renew keys](konto.md#schlussel-erneuern)) sends
  all their vault keys in one request, one per vault and key change. Around
  1,200 of them fit in 2 MiB.
- **Reading the audit log**: `GET /api/audit` answers in pages of at most 500 events;
  `next` gives the sequence number for `?from=`, `null` after the last page. To go backwards from the newest,
  use `?before=end`, then `?before=` and the number from `previous`.
- **Signing in**: The server deletes expired sign-in requests, and failed attempts that no longer count toward the
  lock, when it starts and every hour after that.

Adjustable per server, as an environment variable ([Installation](installation.md#einstellungen)):

| Limit | Setting | Default |
| --- | --- | --- |
| Vaults per company | `KENNWORT_LIMIT_VAULTS` | 1,000 |
| Vaults created by one account | `KENNWORT_LIMIT_VAULTS_PER_ACCOUNT` | 200 |
| Versions per entry | `KENNWORT_LIMIT_VERSIONS` | 1,000 |
| Storage for entries per company, in MiB | `KENNWORT_LIMIT_STORAGE_MB` | 1,024 |
| Size of one attached file, in MiB | `KENNWORT_LIMIT_ATTACHMENT_MB` | 25 |
| Storage for attached files per company, in MiB | `KENNWORT_LIMIT_ATTACHMENT_STORAGE_MB` | 1,024 |

Every limit is a whole number from 1 up. Storage counts the encrypted data and signatures of all
versions of all entries of the company. The personal vault of each member counts toward the vaults.

[Files attached to entries](eintraege.md#dateien) count apart from the
entries, with their padded length (at most 6.25 % more than the file, at least 4 KiB), from the moment an upload is announced.
Uploads that no entry names yet can reserve at most a quarter of this storage per account, but always one
file of the largest size, and at most 20 at a time; a cancelled upload gives its room back at once, one that broke off after 24 hours.
A file removed from an entry counts until the server deletes it 30 days later. If someone saves the entry in the meantime with an
older app that does not know files yet, the file stays until an up-to-date app saves the entry again, and then for another 30 days. Deleting the entry permanently
deletes its files at once. The apps attach at most 25 MiB, even if you set the limit higher.

The database file does not shrink when files or entries are deleted: SQLite uses the free space again for new
data. A backup does not contain the free space. Plan the disk for it: the limit times the number of
companies, the same again for each backup kept, and beside the database for up to three copies from
[updates](updates.md).

When a limit is reached, the server refuses, and the app says which one it is: when saving
an entry (too large, too many versions, storage full) and when creating a vault. A refused change is not saved, and nothing
goes out later by itself: save it again once there is room. The server never deletes a version on its own: room
is only made when entries are deleted permanently (then earlier versions are dropped, even above
a full limit) or when you raise the limit and restart the server. An entry that has reached its
maximum number of versions can no longer be changed; create it anew then.

The key change is an exception: when someone leaves a vault, Kennwort rewrites every
entry under the new key ([Team](team.md)). The server accepts this one new version per entry
even above the version and storage limits and counts it, until the company takes up
twice its storage limit. Security comes first here: no entry stays readable with the old key because of a
full limit. The ceiling is needed because a key can be changed any number of
times; above it the app says “Your company's storage on the server is full.”, and the entry stays readable with the
old key until you raise the limit.

Storage applies to the company as a whole: a single member with write permission, or whoever
stole their session, can use it up. After that, nobody in the company can save any more until
entries are deleted permanently or you raise the limit.

## Running the server { #den-server-betreiben }

[Installation](installation.md), [Backups](backup.md) and [Updates](updates.md) describe how to
run it. When a new release is out, owners and admins get a notification in the app.
If you have to hand out or delete data about a person, see
[Privacy](datenschutz.md).

The server runs as **one process with one database**: the devices' live connections and the
counters of the sign-in limits are in its memory. Two servers on the same database or
several instances behind a load balancer are not intended. On `docker stop`, `systemctl
stop` and Ctrl+C (SIGTERM, SIGINT) it exits at once and cleanly: it closes the open
connections and writes everything back to the database file.

### The operator status { #betreiber-auskunft }

`/health` only says whether the server answers. Whoever runs it can learn more: version, state of the
schema, size of the database, free space next to it, time of the last
[backup](backup.md) and the number of companies. For this, you set a token of its own made of at least
32 random characters (not the session secret), for example with `openssl rand -base64 48`, and
restart:

```sh
KENNWORT_OPERATOR_TOKEN=…
```

Then on the server:

```sh
docker compose exec kennwort /app/kennwort-server status    # Podman: podman exec kennwort …
```

```json
{
  "version": "1.2.3",
  "startedAt": "2026-12-11T08:00:00.000Z",
  "schema": { "applied": 33, "known": 33 },
  "database": { "bytes": 1437696, "freeBytes": 62741278720 },
  "lastBackupAt": "2026-12-10T03:00:00.000Z",
  "companies": 2,
  "attachments": { "bytes": 268435456 }
}
```

If `schema.applied` differs from `known`, the database does not match the server's version
([Updates](updates.md)); `lastBackupAt` is `null` as long as no backup has ever run. `attachments.bytes`
is what the attached files of all companies take, with padding and removed ones. The command asks
`GET /operator/status` on the server itself with the token as `Authorization: Bearer …`;
monitoring in the same container network can do the same.

- **No status without a token.** Without the setting the path does not exist (404); with a wrong
  or missing token it answers 401. Where a request claims to come from does not count: neither
  the peer's address nor `Host` or a `Forwarded` header.
- **Not from outside.** The Caddyfile that comes with Kennwort does not pass `/operator` on, and the server
  answers no request that a proxy has forwarded (`Forwarded`, `X-Forwarded-*`,
  `X-Real-IP`, `Via`), not even with the token. `kennwort-server status` follows no redirect and
  does not even ask if a proxy is configured for the container (`HTTP_PROXY`,
  `ALL_PROXY`) that does not exempt `127.0.0.1` through `NO_PROXY` (if `NO_PROXY` and `no_proxy`
  are both set, in both). This way the token does not leave the server.
- **No secrets, no names.** The answer contains only the fields above; the token is
  in no log.

### Detecting attacks: security log and fail2ban { #sicherheits-log }

For every attempted attack on a sign-in, the server writes a log line of its own (JSON, level
`warn`, `"message":"security"`), separate from the request log:

| `event` | When |
| --- | --- |
| `sign-in-failed` | a sign-in with a wrong passphrase or wrong Recovery Key, also the wrong passphrase when deleting the account |
| `sign-in-locked` | the failed attempt that locks this origin at this account (five in 15 minutes); plus an entry in the audit log, at most one per account in 15 minutes |
| `sign-in-while-locked` | another attempt from a locked origin |
| `sign-in-other-address` | the right key, or a new account, but signed for the address in `signedFor` instead of the server's own in `expected`: either `KENNWORT_PUBLIC_URL` is not the address people open, or someone tried to pass on a sign-in from a foreign server at `signedFor` |
| `rate-limited` | an address has reached the limit of a sign-in route (answer 429), with `path` |

```json
{"time":"2026-12-11T09:14:03.512Z","level":"warn","message":"security","event":"sign-in-failed","address":"203.0.113.7","account":"3q2-7wAAAAAAAAAAAAAAAA"}
```

`address` is the address of the connection; behind a reverse proxy (`KENNWORT_BEHIND_PROXY=true`)
it is the one the proxy itself appended; what a stranger writes in `X-Forwarded-For` never gets
into the log. That holds only as long as nobody except the proxy can reach the server's port – as in
`docker/compose.yaml` and the Quadlet units. `account` is only there if the account exists; the
server does not record what someone types as an account name. Tokens, keys and passphrases
are in no log. With `KENNWORT_LOG_ADDRESSES=false` the server leaves the address out
([Privacy](datenschutz.md#das-log-des-servers)); with `KENNWORT_LOG_LEVEL=error` the
lines are missing altogether.

An example for [fail2ban](https://github.com/fail2ban/fail2ban) that bans an address for one hour after ten
failed attempts in ten minutes. The filter:

```ini
# /etc/fail2ban/filter.d/kennwort.conf
[Definition]
failregex = ^(?:\S+ \S+ )?\{"time":"[^"]*","level":"warn","message":"security","event":"sign-in-failed","address":"<ADDR>"
```

The beginning `^(?:\S+ \S+ )?` is part of it: the filter matches only a line that starts with the
security line (in the journal, host and unit come before it), never the same text
in the middle of another line. It deliberately counts only `sign-in-failed`: `sign-in-locked` always
comes together with such a line, and the others are also caused by uninvolved people, who would be
locked out as well:

- `sign-in-while-locked` is also written by the person themselves on a new device without a session, if
  someone has locked the same address (for example in the same office network or /64).
- `sign-in-other-address` is written by everyone who opens the server under another address.
- `rate-limited` can be triggered by another website: it makes its visitors' browsers send requests
  to your server, and those come from the visitors' addresses. It cannot bring about a failed attempt
  this way; the sign-in accepts only JSON, and a browser does not send that to
  another site without asking first.

And the jail, here for Podman Quadlet or Docker with the log driver `journald`:

```ini
# /etc/fail2ban/jail.d/kennwort.conf
[kennwort]
enabled = true
filter = kennwort
backend = systemd
journalmatch = CONTAINER_NAME=kennwort
port = http,https
maxretry = 10
findtime = 10m
bantime = 1h
```

Adapt it to your installation and check it with `fail2ban-regex` before you rely on it:

- First look in the log to see that `address` shows the client's address and not the proxy's;
  otherwise `KENNWORT_BEHIND_PROXY` is wrong, and fail2ban would ban the proxy.
- Packets to a container do not go through the chain `INPUT`. With Docker the ban belongs in
  `DOCKER-USER` (`chain = DOCKER-USER`), otherwise in the chain for forwarded packets.
- The `compose.yaml` that comes with Kennwort writes the logs with the driver `json-file`, not to the
  journal, and the container has a different name there (`docker ps`). For this, switch the driver of the service
  `kennwort` to `journald`, or let fail2ban read a file to which you write the container's
  log: one line of the server per line, without a prefix before it.
- If several people share an address, such as the office behind one router, their
  failed attempts add up: enter your own address under `ignoreip`.
