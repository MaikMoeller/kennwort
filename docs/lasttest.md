---
title: Load test
description: >-
  How many devices a Kennwort server with live sync can carry, and how the web app feels with 2,000
  entries: both load tests, their targets, the results and how to run them yourself.
---

# Load test { #lasttest }

Every open device keeps a connection to the server open (server-sent events) and hears as soon as
someone changes an entry in a shared vault. The load test checks that this stays fast even with
many devices at once.

## What it does { #was-er-tut }

1. It starts the server in a process of its own on port 28750 with a fresh database and
   Weber Haustechnik's vault “Office” including its signed member log (Jonas manages, Anna
   edits, Max reads).
2. **Connecting:** 100 devices, belonging to Jonas, Anna and Max in turn, each open a live stream on
   “Office” and wait for “ready”.
3. **Writing:** The 67 devices of Jonas and Anna each write their own entry five times,
   each time after a random pause of up to one second, encrypted and signed as in the
   client.
4. **Listening:** Every other device must hear every new version over its stream. What is measured is
   the time from the start of the write to the arrival on each device.
5. **Reconciling:** After that, every device fetches the whole vault, checks every signature with the sync from
   `packages/core` and must read every entry in its latest version.

The test measures the duration of every write and fetch (p50, p95, p99), the arrival time at the
other devices, the memory of the server process (RSS) and every error: a status other than 200 and
409, a stream that does not become ready, a change that does not arrive, and a device that does not
read everything in the end.

The sessions are fixed test tokens instead of a sign-in: what is measured is sync and live stream, not
Argon2id when signing in. Otherwise it is the same app as in production, behind `Bun.serve` as in
`main.ts`.

## Targets { #ziele }

| Measurement | Target |
| --- | --- |
| Write p95 | under 250 ms |
| Arrival at the other devices p95 | under 500 ms |
| Arrival at the other devices p99 | under 1 s |
| Server memory (RSS, peak) | under 256 MiB |
| Errors and lost changes | none |

Why these values: see the [project plan](plan.md) under “Decisions”.

## Results { #ergebnisse }

Run of 23 November 2026 on a Linux machine with four cores, 100 devices, 335 writes,
33,165 expected arrivals:

| Measurement | p50 | p95 | p99 | Maximum |
| --- | --- | --- | --- | --- |
| Write | 4.7 ms | 13.3 ms | 21.5 ms | 27.9 ms |
| Arrival at the other devices | 5.2 ms | 14.1 ms | 21.3 ms | 29.7 ms |

- All 33,165 changes arrived, no errors, every device read all 67 entries in the end.
- 100 streams were ready after 84 ms.
- Server memory: 115 MiB after the start, at most 132 MiB.
- Fetching the whole vault takes around 13 ms on the server. The time the load test reports for
  reconciling (several seconds) mainly measures the test itself: it checks the signatures
  of all hundred devices in one process. That is why no target is set for it.

### Bottleneck found { #gefundener-engpass }

The first run missed the targets: every write read the vault's member log separately for each open
stream and looked up whether the person had left the company. A write
thus cost around 2.7 ms on the server plus 0.13 ms per open stream, 15.6 ms with 100 devices, and
because the server does everything on one thread, the requests piled up (arrival p95 1.2 s with
fast sequences of writes).

Now the server determines once per write who may hear the change (current members
according to the log who have not left the company), and each stream only checks whether it is among them.
A write now costs around 2.5 ms, whether one device is listening or a hundred. Whoever is removed from the
vault or leaves the company still hears nothing more; the existing tests check that.

## Running it yourself { #selbst-laufen-lassen }

In the repository, after `bun install`:

```sh
cd apps/server
bun scripts/load.ts            # 100 devices, 5 writes each
bun scripts/load.ts 300 10     # 300 devices, 10 writes each
KENNWORT_LOAD_PORT=28760 bun scripts/load.ts   # another port
```

The script prints the measurements as JSON and exits with code 1 if a target is missed. On Linux,
memory is read from `/proc`.

On GitHub the test runs every night and by hand under **Actions → Lasttest → Run workflow** (with a
selectable number of devices); the result is attached to the run as a file. In every CI run, a
short run with twelve devices in the server tests checks that every change reaches everyone.

## The interface with 2,000 entries { #oberflaeche }

A second test measures what a person waits for in the web app when the vaults are large. It starts
the real server with the built web app, sets up a made-up account with 2,000 entries in four vaults,
encrypted and signed as in the client, and operates the app in Chromium: once as a phone with the
CPU slowed down four times, once as a computer at full speed.

Every run unlocks, types a word into the search key by key and clears it, scrolls through the list,
opens five entries, and starts and unlocks again without a connection, from the offline copy. The
time counts from the key press or click until the browser has painted the result. The share of
Argon2id in unlocking is listed separately: it is slow on purpose.

### Targets { #ziele-oberflaeche }

The median counts, not the worst value.

| Measurement | Phone | Computer | Why |
| --- | --- | --- | --- |
| Unlock until the list shows, online and offline | 10 s | 2.5 s | After about ten seconds people turn to something else. On a computer it happens several times a day |
| Search: key press until the result | 200 ms | 100 ms | Up to 100 ms feels immediate, up to 200 ms still quick |
| Opening an entry | 200 ms | 100 ms | As for the search |
| Scrolling: longest frame | 100 ms | 50 ms | One longer frame is seen as a jerk |

### Results { #ergebnisse-oberflaeche }

Three runs on 25 December 2026 with Chromium 159 on a Linux machine (Intel Xeon, 2.1 GHz, four
cores), load 2.1 before and 1.1 after. Median, with the worst value in brackets; bold misses its
target:

| Measurement | Phone | Computer |
| --- | --- | --- |
| Unlock until the list shows | 7,014 ms (9,812) | 1,371 ms (1,592) |
| Unlock until every entry is there | 10,469 ms (15,291) | 2,717 ms (2,835) |
| … of it Argon2id | 2,454 ms (3,104) | 507 ms (871) |
| Search: key press until the result | 69 ms (336) | 17 ms (53) |
| Search emptied until the full list | 686 ms (982) | 155 ms (230) |
| Scrolling: longest frame | **233 ms (367)** | 34 ms (50) |
| Opening an entry | **340 ms (853)** | 75 ms (108) |
| Offline: start until the passphrase field | 372 ms (408) | 208 ms (230) |
| Offline: unlock until the list shows | 8,546 ms (11,659) | 1,547 ms (2,004) |
| Offline: unlock until every entry is there | 12,581 ms (15,392) | 2,682 ms (2,754) |
| … of it Argon2id | 3,671 ms (3,996) | 710 ms (810) |

On the computer every target is met. On the phone, scrolling and opening an entry miss theirs, see
below. The first key press of a search is the slowest (worst value), because it changes the most rows.

### Bottlenecks found { #engpaesse-oberflaeche }

CPU profiles showed three causes, which are fixed. The runs before and after had two rounds each on
the same machine, with the profiler on and other work running next to them, so they show the size of
the gain, not exact values:

| Median, phone | Before | After |
| --- | --- | --- |
| Unlock until the list shows | 14.5 s | 9.1 s |
| … of it Argon2id | 4.5 s | 3.2 s |
| Offline: unlock until the list shows | 15.5 s | 8.2 s |
| Search: key press until the result | 168 ms | 70 ms |
| Opening an entry | 720 ms | 351 ms |

- For every entry, the app checked the certificate of its author again. Now it checks each author
  once per fetch; the signature of every entry is still checked.
- Unlocking derived the same keys from the passphrase twice, for the sign-in and for the account key.
- Every key press in the search and every opened entry rebuilt all rows of the list. Now a row
  stays as long as it shows the same.

Still open: all 2,000 rows are in the page, although only about a dozen are visible. A trace of
scrolling shows that the browser spends most of each frame on finding out which rows are visible and
on their layout. Opening an entry on the phone is also mostly work of the browser itself, not of the
app's code; which part has not been traced yet. And the signatures of all entries are checked on
the thread that also draws the page.

### Running it yourself { #oberflaeche-selbst-messen }

In the repository, after `bun install` and `bunx playwright install chromium`:

```sh
bun run load:ui                          # 2,000 entries, 3 runs, about four minutes
bun run load:ui --entries 500 --runs 1   # smaller and faster
bun run load:ui --profile /tmp/profiles  # also writes a CPU profile of every step
```

It prints the tables and writes every single value with machine, load and date to
`test-results/ui-load.json`. A missed target does not make it fail, and it does not run in CI: the
times depend on the machine and on what else is running there.
