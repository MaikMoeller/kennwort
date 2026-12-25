<div align="center">

<h1>Kennwort: self-hosted, end-to-end encrypted password manager for small teams</h1>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-desktop-dark.webp">
  <img src="docs/assets/screenshots/entry-desktop-light.webp" alt="Kennwort with the test data of Weber Haustechnik: the list of entries and the entry Sparkasse" width="900">
</picture>

**Your team's logins, readable only by you.**

For small businesses: bank, supplier portals, Wi-Fi and customer devices in one place, in the browser, as an extension, on the phone and in the terminal.
Open source, with no cost per user, with post-quantum protection and secure even when the server itself is attacked.

![Status: In development](https://img.shields.io/badge/Status-In%20development-red)
[![CI](https://github.com/Speicherstadt/kennwort/actions/workflows/ci.yml/badge.svg)](https://github.com/Speicherstadt/kennwort/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Speicherstadt/kennwort?logo=github&label=release)](https://github.com/Speicherstadt/kennwort/releases/latest)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/Docs-kennwort.app-4f46e5?logo=zensical&logoColor=white)](https://kennwort.app/)
[![Docker Pulls](https://img.shields.io/docker/pulls/tristanteu/kennwort?logo=docker&logoColor=white)](https://hub.docker.com/r/tristanteu/kennwort)

[Why?](#why-kennwort) •
[Features](#features) •
[Cryptography](#cryptography) •
[Installation](#installation) •
[FAQ](#faq) •
[Documentation](https://kennwort.app/) •
[Development](#development)

🖱️ **[Try the demo](https://kennwort.app/demo/)**: with sample data, in the browser, without installation •
🖼️ **[Tour in pictures](https://kennwort.app/)**

<sub>Deutsch: App und Extension sprechen Deutsch und Englisch, die Dokumentation ist auf Englisch.</sub>

</div>

> [!WARNING]
> **In development: for trying out, not yet externally audited.** The cryptography follows open standards (X-Wing,
> XChaCha20-Poly1305, Argon2id) and uses only the `@noble` libraries, audited except for Argon2 and the post-quantum one;
> 27 attacks based on the ETH study run as tests,
> the crypto building blocks additionally with test vectors and mutation tests
> ([Cryptography](https://kennwort.app/kryptografie.html), [Security design](https://kennwort.app/sicherheitsdesign.html)).
> But an external audit is still missing, and tests do not find every vulnerability. If you already use Kennwort, please
> keep a second copy of your passwords, such as an encrypted export. Please report vulnerabilities confidentially
> ([SECURITY.md](SECURITY.md)). Without warranty, see [License](LICENSE).
>
> **Apps:** The Android app is built in CI but has not been tried on any device yet; the code for iOS is in the repo
> but has never been built. Web app, browser extension and CLI are the proven way. To try it without a server: the
> [demo](https://kennwort.app/demo/) with test data.

## Why Kennwort?

Kennwort is the German word for password.

**Your passwords belong on your server, not in an Excel list.** 🇩🇪 🇪🇺

In many businesses the shared logins sit in a spreadsheet, on slips of paper or in a subscription tool that charges
per head. Kennwort is the open-source alternative that you run on your own server.

**Who is it for?** Trade businesses, medical practices, law firms, agencies and IT service providers with a few to a few
dozen people.

- **Only you can read it**: end-to-end encrypted, with post-quantum protection; the server
  cannot read your entries or secretly give anyone access as long as your device runs genuine Kennwort code,
  see [Cryptography](#cryptography).
- **Unlock with a passkey**: in the web app with a passkey (WebAuthn PRF) instead of the passphrase, which keeps
  working alongside it; the server sees only the account key encrypted with the passkey. Kennwort also stores
  passkeys for websites.
- **Built for teams**: vaults, permissions, time-limited access, approval by managers, audit log.
- **For trades and IT service providers**: QR labels for devices, handover of the logins to the customer, several
  companies in one account.
- **No cost per head**: ten employees cost as much as one; you pay only for the server.

## Features

In brief for each area; the details are on the linked page of the [documentation](https://kennwort.app/).

| Area | What Kennwort can do |
|---|---|
| 🔑 [Account and unlocking](https://kennwort.app/konto.html) | Create a company with a setup code, invite members by invitation link and confirm them, withdraw open invitations, roles (owner, admin, employee), signed company policies; unlock with passphrase and Secret Key or with a passkey, change the passphrase in the settings; recovery kit to print and as a PDF, company recovery through an owner, emergency access with a waiting period, renew all keys if the kit has fallen into the wrong hands; new device by QR code and device code, device list, automatic locking, reading without a connection |
| 🔐 [Vaults](https://kennwort.app/tresore.html) · [Entries](https://kennwort.app/eintraege.html) | Logins, notes, Wi-Fi, cards, SSH and API keys, TOTP, passkeys; encrypted files up to 25 MiB; generator for passwords and passphrases; earlier passwords, expiry date with reminder, favorites, tags and search across everything; trash with restore, moving between vaults; live sync between all devices |
| 👥 [Team](https://kennwort.app/team.html) | Roles, requesting access, time-limited access, renaming and deleting vaults, sharing a single entry, removal from a vault or the company with a key change, “To change” for everything the person could read, and a new company key when an owner or admin leaves |
| 🛠️ [Trades and IT service providers](https://kennwort.app/handwerk.html) | QR labels for devices and installations (the code leads only to the entry, never to a password), several companies in one account, strictly separated; handover of a vault to the customer's company, re-encrypted on the device |
| 🪪 [Single sign-on and deep links](https://kennwort.app/anmeldedienst.html) | Optionally OpenID Connect with Keycloak, Authentik, Entra ID or Kontext; the identity provider never gets a key. Deep links to vault and entry (`web+kennwort:`) |
| 🔗 [One-time links](https://kennwort.app/einmal-links.html) | An entry or free text for outsiders without an account, up to seven days and ten retrievals, with a passphrase if you like, revocable at any time |
| 🧩 [Browser extension](https://kennwort.app/extension.html) | Chrome and Edge, Firefox from 140 (also Android), Safari from 18; popup with matches for the exact host, inline menu that fills in only after a click and never into foreign iframes, the one-time code too; keyboard shortcut for the popup; saving new logins, phishing warning, passkey provider for websites |
| ⌨️ [Command line](https://kennwort.app/cli.html) | `kennwort` for terminal and scripts: search, output a password or one-time code only after confirmation, start programs with secrets in their environment (`kennwort run`); unlocks per command, nothing stays unlocked |
| 📱 [Phone and app](https://kennwort.app/handy.html) | Installable web app (PWA) that accepts only signed updates and unlocks offline; app for Android (built in CI, not yet tried on any device) with your own server, live sync and an autofill service that fills in only after tapping, unlocking and choosing an entry; the code for iOS with AutoFill is ready, it is built on a Mac |
| 🔁 [Import and export](https://kennwort.app/import-export.html) | Import from Bitwarden (also password-protected), LastPass, 1Password, KeePass (KDBX), Team Password Manager, Passbolt, FIDO CXF (also passkeys), the browsers, spreadsheets and authenticator apps, all on the device; export as encrypted JSON, KDBX 4 or CSV, in the audit log |
| 🛡️ [Security overview](https://kennwort.app/sicherheit.html) | Weak, reused and leaked passwords with “Change now”; breach check only on request, by k-anonymity; monthly report for owners and admins |

Also: [notifications](https://kennwort.app/mitteilungen.html) for everything that is waiting for you, and when a
new device signs in to your account, live in the app and, if you like, as a push that says only “New notification in
Kennwort”; [privacy](https://kennwort.app/datenschutz.html): what the server sees, download stored data as JSON,
delete the account with the passphrase; for operators a
[security log](https://kennwort.app/verwaltung.html#sicherheits-log) with failed sign-ins and lockouts,
including an example for fail2ban.

## Screenshots

<table>
  <tr>
    <td width="50%"><a href="docs/assets/screenshots/vaults-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/vaults-desktop-dark.webp"><img src="docs/assets/screenshots/vaults-desktop-light.webp" alt="Vaults of Weber Haustechnik with members and permissions"></picture></a><br><sub><b>Vaults</b>: who may see and change what</sub></td>
    <td width="50%"><a href="docs/assets/screenshots/members-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/members-desktop-dark.webp"><img src="docs/assets/screenshots/members-desktop-light.webp" alt="Members of the company with roles"></picture></a><br><sub><b>Members</b>: invite, confirm by code, roles</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/assets/screenshots/security-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/security-desktop-dark.webp"><img src="docs/assets/screenshots/security-desktop-light.webp" alt="Security overview with weak, duplicate and leaked passwords"></picture></a><br><sub><b>Security overview</b>: what should be changed</sub></td>
    <td width="50%"><a href="docs/assets/screenshots/notifications-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/notifications-desktop-dark.webp"><img src="docs/assets/screenshots/notifications-desktop-light.webp" alt="Notifications with access requests and shared entries"></picture></a><br><sub><b>Notifications</b>: requests and shares, live</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="docs/assets/screenshots/entries-phone-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entries-phone-dark.webp"><img src="docs/assets/screenshots/entries-phone-light.webp" alt="List of entries on the phone" width="220"></picture></a><br><sub><b>On the phone</b>: one screen at a time</sub></td>
    <td width="50%" align="center"><a href="docs/assets/screenshots/popup-extension-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/popup-extension-dark.webp"><img src="docs/assets/screenshots/popup-extension-light.webp" alt="The extension popup with matches for the page" width="220"></picture></a><br><sub><b>Extension</b>: matches only for the exact host</sub></td>
  </tr>
</table>

## Cryptography

**Built for the case that the server itself attacks.** Kennwort encrypts on your device, and your device
checks everything the server sends. The ETH Zurich study of password managers with a malicious server
(USENIX Security 2026) showed that this cannot be taken for granted in widely used products.

- 🛰️ **Post-quantum protection**: vault keys are wrapped with X-Wing, X25519 and ML-KEM-768 (FIPS 203)
  together. Anyone who steals data today to open it with a future quantum computer gains nothing from it.
- 🔒 **XChaCha20-Poly1305 with AAD**: every ciphertext is bound to vault, entry and version; all fields of an
  entry are in one ciphertext. The server cannot swap, move or redirect anything.
- 🧂 **Argon2id plus Secret Key**: 128 random bits that never go to the server, like 1Password's
  Secret Key. A stolen database cannot be guessed even with a weak passphrase; the server cannot
  lower the parameters.
- ✍️ **Signed memberships**: who is in a vault is recorded in a hash chain with Ed25519 signatures;
  public keys come only from the company's certificates. The server cannot slip in a person or a key.
- ⏪ **No rollback**: the device rejects older states of entries, logs and the web app itself.
- 🧪 **[27 attacks as tests](https://kennwort.app/sicherheitsdesign.html#angriffe-als-tests)**, only
  `@noble` libraries (audited except for Argon2 and the post-quantum one) and no primitives of our own, independent test vectors, property tests and
  [mutation tests with a threshold of 100%](https://kennwort.app/kryptografie.html#wenige-geprufte-bausteine-und-strenge-tests).
- 📦 **Signed, reproducible web app**: the service worker accepts an update only with a valid signature and
  matching hashes; anyone can rebuild the build byte for byte.
- 🔑 **Unlocking with a passkey** through the PRF extension of WebAuthn; the server never sees the PRF value.

To be honest: there is no external audit yet, `@noble/post-quantum`, unlike the other
`@noble` libraries, has not been independently audited yet (which is why it is used only together with X25519), and
signatures are not quantum-safe. Everything in detail, with the comparison to Bitwarden, 1Password and Passbolt and all
limits: **[Cryptography](https://kennwort.app/kryptografie.html)**; the formats and protocols in the
[Security design](https://kennwort.app/sicherheitsdesign.html). Please report vulnerabilities privately, see
[SECURITY.md](SECURITY.md).

## Kennwort and the alternatives

| | What it is | Where Kennwort differs |
|---|---|---|
| [Bitwarden](https://bitwarden.com/) | widely used open-source password manager, externally audited | simpler for small teams, post-quantum protection when sharing, built against a malicious server; but still without an audit |
| [1Password](https://1password.com/) | password manager as a cloud service with a Secret Key | open source and self-hosted; both have the Secret Key, in Kennwort's German interface it is called Geräteschlüssel |
| [Passbolt](https://www.passbolt.com/) | team password manager with extension, PHP and OpenPGP | one container with Bun and SQLite, a few modern algorithms instead of OpenPGP, everything without a Pro version |
| [Team Password Manager](https://teampasswordmanager.com/) | team password manager for self-hosting | open source, end-to-end encrypted, with extension and app |

You can move from all four directly on your device; the file is never uploaded, see
[Import and export](https://kennwort.app/import-export.html).

## Installation

One container with Caddy in front for TLS, with Docker Compose or Podman Quadlet. You need a Linux server or
a NAS and a domain that points to it, because passkeys and the extension need HTTPS.

- **Docker Compose:** get `compose.yaml`, `Caddyfile` and `kennwort.env.example` (as `.env`) from `docker/`,
  fill in `KENNWORT_DOMAIN`, `KENNWORT_AUTH_SECRET` and `KENNWORT_SETUP_CODE`, then `docker compose up -d`. The
  commands are under [With Docker Compose](https://kennwort.app/installation.html#mit-docker-compose).
- **Podman Quadlet:** units, settings and start under
  [With Podman Quadlet](https://kennwort.app/installation.html#mit-podman-quadlet).

Then open **https://your-domain**, create your company with the setup code and print the
recovery kit.

The image `ghcr.io/speicherstadt/kennwort` (also on Docker Hub as `tristanteu/kennwort`; amd64, arm64) runs without root and without a shell, writes only to its
volume and carries the same signed web app as the release. More: [Installation](https://kennwort.app/installation.html),
[Administration](https://kennwort.app/verwaltung.html), [Backups](https://kennwort.app/backup.html),
[Updates](https://kennwort.app/updates.html).

> [!IMPORTANT]
> The server makes backups itself while it is running (at fixed intervals with `KENNWORT_BACKUP_DIR` or with
> `kennwort-server backup`); entries and vaults are in them only
> encrypted, the keys to them never in plaintext. Without passphrase and Secret Key, the recovery kit
> or company recovery, nobody can open an account, not even the operator. Keep
> the recovery kits safe.

## FAQ

<details>
<summary><b>What does Kennwort cost?</b></summary>

Nothing per user. Kennwort is open source (AGPL-3.0); you pay only for the server it runs on.
</details>

<details>
<summary><b>What happens if the server is hacked?</b></summary>

The server stores entries and vaults only encrypted; it can read the names of the company and members. Every membership is signed and
every encrypted content is bound to its entry; your device checks both. So even a hacked server can neither
read your entries nor give anyone access, as long as your device runs genuine code. The web app itself comes from the
server, though: a hacked server could deliver a manipulated one. The extension and the command line do not
load their code from it. What else it can do (such as withholding a new entry) is described under
[Limits](https://kennwort.app/kryptografie.html#grenzen).
</details>

<details>
<summary><b>I have forgotten my passphrase.</b></summary>

With the recovery kit you set a new one. If your company has turned on company recovery,
an owner can help too. Otherwise nobody can reset it, not even the operator
([Account and unlocking](https://kennwort.app/konto.html)).
</details>

<details>
<summary><b>Do I need an identity provider like Keycloak?</b></summary>

No. Kennwort has its own accounts with passkey sign-in; OpenID Connect is an add-on for companies that already
have one. Even then you unlock yourself: the identity provider only confirms who you are and never gets a
key ([Single sign-on and deep links](https://kennwort.app/anmeldedienst.html)).
</details>

<details>
<summary><b>Is there an app for the phone?</b></summary>

The web app can already be installed today and also unlocks offline. The app for Android connects to
your server, syncs live and fills in other apps, but is an alpha without a release; the iOS app
is still missing ([Phone and app](https://kennwort.app/handy.html)).
</details>

<details>
<summary><b>Is it secure?</b></summary>

It is built and tested to be, but there is no external audit yet; one is planned before the public release.

- **Checked by tests:** all 27 attacks of the catalog based on the ETH study against a test server that
  deliberately lies; test vectors, property tests and mutation tests with a threshold of 100% for the cryptography.
- **Few dependencies:** every runtime package is on a list with a reason, pinned exactly, without
  install scripts.
- **Open to all:** anyone can read the code and report vulnerabilities, please confidentially as described in
  [SECURITY.md](SECURITY.md).
</details>

<details>
<summary><b>Is Kennwort developed with AI?</b></summary>

Yes, with coding agents, following a fixed build list: every change with tests first, and every change to
security-relevant code only after an independent review by a second agent that reports only what
a failing test proves. This does not replace an external audit.
</details>

More answers in the [FAQ](https://kennwort.app/faq.html).

## Documentation

Everything in detail, with search: **https://kennwort.app/**. For background, the
[load test](https://kennwort.app/lasttest.html) and the [project plan](https://kennwort.app/plan.html).

## Development

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)](https://bun.sh)
[![Solid](https://img.shields.io/badge/Solid-2.0-2c4f7c?logo=solid&logoColor=white)](https://www.solidjs.com)
[![Hono](https://img.shields.io/badge/Hono-e36002?logo=hono&logoColor=white)](https://hono.dev)
[![SQLite](https://img.shields.io/badge/SQLite-Drizzle-003b57?logo=sqlite&logoColor=white)](https://orm.drizzle.team)
[![Tauri](https://img.shields.io/badge/Tauri-3%20alpha-24c8db?logo=tauri&logoColor=white)](https://tauri.app)

Requirements: Bun in the version from `packageManager` in `package.json`, and Git.

```bash
bun install
bun run check     # Types, lint, tests and build
bun run e2e       # Playwright on the computer and on the phone
```

How a contribution comes about is described under [Contributing](https://kennwort.app/mitwirken.html), rules for agents in
[AGENTS.md](AGENTS.md), what gets built next in
[BAULISTE.md](BAULISTE.md).

| Package | Contents |
|---|---|
| `packages/crypto` | Algorithms, formats and key hierarchy, only with `@noble/*`; test vectors |
| `packages/core` | Zod schemas, sync, membership log, import parsers, the malicious test server |
| `packages/client` | Unlocking, entries and autofill matching, shared by web app, extension, app and CLI |
| `packages/ui` | Interface in Solid 2 and Tailwind for web app and extension |
| `apps/server` | Bun, Hono, Drizzle on SQLite, Better Auth; stores entries and vaults only encrypted |
| `apps/web` | Web app and PWA with a signed service worker |
| `apps/extension` | Browser extension (MV3) for Chrome, Edge, Firefox and Safari |
| `apps/mobile` | App with Tauri 3 and the Android autofill service |
| `apps/cli` | Command line `kennwort` |

## Contributing

Bugs and ideas are welcome as issues; please report vulnerabilities confidentially as described in
[SECURITY.md](SECURITY.md). How a pull request comes about and what has to run beforehand is described under
[Contributing](https://kennwort.app/mitwirken.html).

---

<div align="center">

⭐ **Do you like Kennwort?** A [star on GitHub](https://github.com/Speicherstadt/kennwort) helps others find it.

[Report a bug](https://github.com/Speicherstadt/kennwort/issues/new) &nbsp;·&nbsp; [Documentation](https://kennwort.app/)

More open-source apps for your own server, for accounting for example: **[speicherstadt.org](https://speicherstadt.org)**

<sub>License: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel and contributors · Mirror: <a href="https://git.speicherstadt.org/speicherstadt/kennwort">git.speicherstadt.org</a><br>
Modified versions that you pass on or run for others must offer their source code under the AGPL; a commercial license without these obligations is available from <a href="https://teufel-it.de">teufel-it.de</a>.<br>
Bitwarden, 1Password, Passbolt, Team Password Manager and the other products named are trademarks of their owners. Kennwort is not affiliated with these companies.</sub>

</div>
