---
title: Overview for auditors
description: >-
  Kennwort in 15 minutes for an external security audit: what is where, who is trusted, keys, the main
  claims with code and attack tests, known limits, a suggested scope by risk, and how to build and test.
---

# Overview for auditors { #pruefung }

!!! warning "No external audit yet"
    Nobody outside the project has audited Kennwort. The
    [security design](sicherheitsdesign.md) is the specification: code that deviates from it is a bug.

## What it is and what is where { #was-wo-liegt }

A self-hosted, end-to-end encrypted password manager for teams in small businesses. All encryption,
signing and checking happens in the clients.

| Part | What it holds |
| --- | --- |
| Server (Bun, Hono, SQLite) | ciphertexts, signed logs, public keys and certificates; in plaintext, among other things, names of company and members, who is in which vault, times, sizes, IP addresses ([full list](sicherheitsdesign.md#p-15-was-der-server-sieht)) |
| Web app (PWA) | unlocked keys only in memory; on disk the Secret Key (`localStorage`) and an [offline copy](sicherheitsdesign.md#p-22-offline-kopie): entries, vault names and keys encrypted, names of company and members readable |
| Browser extension (MV3) | unlocked keys only in `chrome.storage.session`; on disk server, account ID, Secret Key and device ID in plaintext (IndexedDB) and the sealed account state |
| Command line | the Secret Key and the sealed account state on disk; [unlocks per command](cli.md#sicherheit) |
| Phone app (Tauri 3) | early: Android has no release, iOS has never been compiled |

## Who is trusted { #wem-vertraut-wird }

- **Not trusted:** the server and its operator, the network, the identity provider, websites, and former
  members for anything new. The [attacker table](sicherheitsdesign.md#wer-angreift) says what each can and cannot do.
- **Trusted:** the unlocked device with its browser and operating system, and the code that runs there.
- **Trusted within the company:** owners and admins hold the company root key, which certifies members' keys;
  managers of a vault decide who is in it. If company recovery is switched on (it is off at first), owners
  can open every account that has deposited its key ([P-13](sicherheitsdesign.md#p-13-firmen-recovery)).
- **Trusted once:** the root key at first contact, where no invitation link carries its fingerprint.

## Keys and algorithms { #schluessel }

| Key | Protected by |
| --- | --- |
| Account Key (AK), random, 256 bits | Argon2id (64 MiB, 3 passes) over the passphrase, combined with the 128-bit Secret Key; or a passkey (PRF), the recovery kit, company recovery |
| Each account's X-Wing and Ed25519 private keys | XChaCha20-Poly1305 under AK |
| Vault key, new after every removal | X-Wing (X25519 and ML-KEM-768) to each member |
| Entry key, one per entry | XChaCha20-Poly1305 under the vault key |
| Company root key (Ed25519), signs certificates and policies | X-Wing to each owner and admin |
| Release key (Ed25519), signs the web app | outside the system; today a public test key, see [limits](#grenzen) |

More: [key hierarchy](sicherheitsdesign.md#schlusselhierarchie), [building blocks](sicherheitsdesign.md#bausteine),
[formats](sicherheitsdesign.md#formate), and the reasons in [Cryptography](kryptografie.md).

## Main claims { #zusagen }

Each claim holds only with the residual risks of its section. The
[catalog of 27 attacks](sicherheitsdesign.md#angriffe-als-tests) names all tests; here is one entry point each.

| Claim | Design | Code | Attack test |
| --- | --- | --- | --- |
| As long as the device runs genuine code ([P-16](sicherheitsdesign.md#p-16-ausgelieferter-code)), the server cannot read an entry or change it unnoticed; all fields are in one signed ciphertext. | [P-09](sicherheitsdesign.md#p-09-eintrage-speichern-und-lesen) | [`record.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/sync/record.ts) | [`catalog.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/catalog.test.ts) |
| A client rejects an entry that was moved or is older than the version it remembers. | [P-09](sicherheitsdesign.md#p-09-eintrage-speichern-und-lesen) | [`device.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/sync/device.ts) | [`eth.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/eth.test.ts) |
| A stolen database does not allow guessing the passphrase without the Secret Key, and the server cannot lower the Argon2id parameters. | [F-05](sicherheitsdesign.md#f-05-ableitung-aus-der-passphrase-v1) | [`passphrase.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/crypto/src/passphrase.ts) | [`catalog.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/catalog.test.ts) |
| The server cannot add a member to a vault; every change is signed by a manager, except that members sign the renewal of their own keys themselves. | [P-06](sicherheitsdesign.md#p-06-mitgliedschafts-log) | [`verify-log.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/membership/verify-log.ts) | [`eth.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/eth.test.ts) |
| Clients share only to keys certified by the company root key. | [P-07](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate) | [`members.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/membership/members.ts) | [`name-swap.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/name-swap.test.ts) |
| After a removal and the key change, the person who left cannot read new entries. | [P-11](sicherheitsdesign.md#p-11-austritt-und-schlusselwechsel) | [`rotation.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/membership/rotation.ts) | [`exit.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/exit.test.ts) |
| A device hands the account to a new one only after its device code and the passphrase were entered. | [P-04](sicherheitsdesign.md#p-04-neues-gerat) | [`consent.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/web/src/pairing/consent.ts) | [`pairing.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/web/src/pairing/pairing.test.ts) |
| The identity provider gets no key and gives no access to a vault. | [P-25](sicherheitsdesign.md#p-25-anmeldung-uber-openid-connect) | [`callback.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/server/src/oidc/callback.ts) | [`oidc-attacks.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/server/src/adversary/oidc-attacks.test.ts) |
| The extension fills in only after a click or Enter, on the exact host, never in a frame of another origin. | [P-17](sicherheitsdesign.md#p-17-ausfullen) | [`broker.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/extension/src/fill/broker.ts) | [`extension-fill.spec.ts`](https://github.com/Speicherstadt/kennwort/blob/main/e2e/extension-fill.spec.ts) |
| The server never gets the key of a one-time link. | [P-18](sicherheitsdesign.md#p-18-einmal-links) | [`link.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/links/link.ts) | [`link-attacks.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/server/src/adversary/link-attacks.test.ts) |
| An installed service worker accepts only a signed, newer release of the web app. | [P-16](sicherheitsdesign.md#p-16-ausgelieferter-code) | [`worker.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/web/src/sw/worker.ts) | [`worker.test.ts`](https://github.com/Speicherstadt/kennwort/blob/main/apps/web/src/sw/worker.test.ts) |

## Known limits { #grenzen }

The most important ones; every protocol lists its own under “Residual risk”.

- **The web app comes from the server.** The first visit is unchecked, and a malicious server can replace the
  service worker itself, and with it the check. Nothing in the extension checks the web app yet
  ([P-16](sicherheitsdesign.md#signierte-releases-der-pwa)).
- **Releases are signed with a test key** whose seed is public in the repository. Until the real key exists,
  the signature proves nothing about who made a release.
- **An admin together with a malicious server** can sign a policy that names their own recovery key and so
  collect the Account Keys of all members ([P-13](sicherheitsdesign.md#p-13-firmen-recovery)).
- **Withholding:** the server can conceal what a device has never seen. Members who are shown different
  logs notice only when they see something of each other again. Extension and CLI forget on closing
  which entry versions they saw ([P-09](sicherheitsdesign.md#p-09-eintrage-speichern-und-lesen)).
- **Comparison codes** protect only if people compare them, at first contact, for new members and after a
  change of the root key ([P-07](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate)).
- **Against a malicious server, nothing enforces** expiry and number of fetches of
  [one-time links](sicherheitsdesign.md#p-18-einmal-links), sign-in lockouts or real deletion. The waiting time of
  [emergency access](sicherheitsdesign.md#p-14-notfallzugriff) is then checked only by the trusted person's own
  client, which that person can bypass.
- **A lost device:** the Secret Key is on it in plaintext, so whoever can read its disk needs only the
  passphrase ([P-03](sicherheitsdesign.md#p-03-entsperren)).
- **No taking back:** whoever left keeps what they read. A changed passphrase does not change AK: the old
  passphrase, the Secret Key and an old ciphertext still open it
  ([P-03](sicherheitsdesign.md#p-03-entsperren)).
- **Audit log:** the server writes the unsigned lines itself and can omit or invent them
  ([P-20](sicherheitsdesign.md#p-20-audit-log)).
- **Primitives:** Ed25519 is not quantum-safe; `@noble/post-quantum` has not been independently audited, and Argon2
  was outside the audit of `@noble/hashes`.
- **Outside the model:** malware on the unlocked device, someone holding it, a compromised browser or
  operating system.

## Suggested scope by risk { #pruefumfang }

Sizes are lines of source with comments, without tests and generated files, rounded, as of 24 December 2026.

| Priority | Paths | Lines | Main question |
| --- | --- | --- | --- |
| 1 | [`packages/crypto/src`](https://github.com/Speicherstadt/kennwort/tree/main/packages/crypto/src) | 2,200 | Are formats, context binding and key derivation right? |
| 1 | `membership`, `sync`, `account`, `auth` in [`packages/core/src`](https://github.com/Speicherstadt/kennwort/tree/main/packages/core/src) | 6,800 | Does a lying server get past a check? |
| 1 | [`packages/client/src`](https://github.com/Speicherstadt/kennwort/tree/main/packages/client/src) | 5,500 | Is every answer of the server checked before use? |
| 2 | [`apps/extension/src`](https://github.com/Speicherstadt/kennwort/tree/main/apps/extension/src) | 7,500 | Can a website obtain a login, or a click? |
| 2 | `session`, `offline`, `pairing`, `recovery`, `sw` in [`apps/web/src`](https://github.com/Speicherstadt/kennwort/tree/main/apps/web/src) | 3,400 | Do keys stay in memory, and does the update check hold? |
| 3 | `auth`, `account`, `sync`, `tenancy`, `oidc`, `audit` in [`apps/server/src`](https://github.com/Speicherstadt/kennwort/tree/main/apps/server/src) | 6,800 | Sign-in, roles, separation of companies |
| 3 | `audit`, `links`, `webauthn`, `totp`, `leaks`, `headers` in [`packages/core/src`](https://github.com/Speicherstadt/kennwort/tree/main/packages/core/src) | 1,800 | Is a forged audit log noticed? Do link secrets stay off the server? |
| 4 | `import`, `export` in [`packages/core/src`](https://github.com/Speicherstadt/kennwort/tree/main/packages/core/src) | 5,100 | Parsers for foreign files |
| 4 | [`apps/cli`](https://github.com/Speicherstadt/kennwort/tree/main/apps/cli) | 1,700 | Handling of secrets in the terminal, in files and in the environment of started programs |
| 4 | [`apps/mobile`](https://github.com/Speicherstadt/kennwort/tree/main/apps/mobile) | 3,400 | Autofill and the bridge to the web view; better after a first release |

Priority 1 alone is about 14,500 lines. The table leaves out the interface and the smaller parts of
the server, such as notifications and backups.

## Build and test { #bauen-und-testen }

You need Git and Bun in the version that `packageManager` in `package.json` names.

```sh
git clone https://github.com/Speicherstadt/kennwort && cd kennwort
bun install --frozen-lockfile
bunx vitest run packages/crypto packages/core/src/adversary   # crypto and attacks on the core
bun run --cwd apps/server test src/adversary                  # attacks through the real server
bun run check                                                 # types, lint, all unit tests, build
bunx playwright install chromium && bun run e2e               # in the browser, with the extension
```

A new attack is easiest to write with the lying server in [`lying-server.ts`](https://github.com/Speicherstadt/kennwort/blob/main/packages/core/src/adversary/lying-server.ts). To run a server, see
[Installation](installation.md); to compare a release with its source,
[Rebuilding and comparing](sicherheitsdesign.md#nachbauen-und-vergleichen-k-408).

## What has been checked so far { #bisher-geprueft }

- **By the project itself:** Kennwort is built with coding agents. Security-relevant changes get a review by a
  second agent that reports only what a failing test proves ([Contributing](mitwirken.md#review)). This is
  not an independent audit.
- **By tests:** the 27 attacks, test vectors from independent implementations, property tests, browser tests.
- **Mutation tests** for `packages/crypto` and `packages/core` must reach 100%. As of 24 December 2026,
  no [nightly run](https://github.com/Speicherstadt/kennwort/actions/workflows/mutation.yml) on `main` had passed;
  a full run on a development branch passed that day.
- **Open:** the attack catalog follows the published summaries of the ETH study, not
  [the paper itself](sicherheitsdesign.md#angriffe-als-tests).

Please report vulnerabilities privately, as described in
[SECURITY.md](https://github.com/Speicherstadt/kennwort/blob/main/SECURITY.md).
