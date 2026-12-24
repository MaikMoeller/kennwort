---
title: Load test
description: >-
  How many devices a Kennwort server with live sync can carry: the load test with a hundred devices of
  Weber Haustechnik, its targets, the results and how to run it yourself.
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
