---
title: All features in detail
description: >-
  Kennwort: the self-hosted, end-to-end encrypted password manager for teams in small
  businesses. Web app, browser extension and app, with no cost per user.
---

# Kennwort – all features in detail { #kennwort-alle-funktionen-im-detail }

**Your team's logins – readable only by you, on your own server.**

Kennwort is a self-hosted password manager for small businesses: vaults for the team, a
browser extension that fills in only after a click, and a web app for the phone.
End-to-end encrypted, with post-quantum protection, open source and with no cost per user.

<a href="/demo/" class="md-button md-button--primary">Try the demo</a>
[Install](installation.md){ .md-button }

!!! warning "Beta: for trying out, not yet externally audited"
    Kennwort still lacks an external audit. The Android app is an alpha without a release and has not
    been tried on any device yet; the code for iOS is ready, but there is no iOS app yet. Please do not
    rely on it for real passwords yet; if you already do, keep a second copy. In the demo you only enter test data anyway.

!!! tip "Try it without a server"
    The [demo](https://kennwort.app/demo/) shows the web app with the example company “Weber
    Haustechnik” (Jonas, Anna, Sandra, Max, Tim and Lea). It runs entirely in your browser: a
    stand-in for the server keeps the encrypted data only in the tab's memory, a reload starts
    everything from scratch, and the page may not reach any server (CSP `connect-src 'none'`).
    The encryption is the same as in the real app, including Argon2id with the fixed
    parameters; that is why unlocking takes a second or two. The passphrase is shown at the top of the
    page and is weak on purpose. Only Jonas can unlock; Anna, Sandra, Max and Tim are
    confirmed members, Lea is waiting for confirmation, and nobody knows their passphrases. Do not
    enter any real passwords there.

## What Kennwort can do { #was-kennwort-kann }

- **Vaults for the team**: logins, notes, Wi-Fi, cards, SSH and API keys, one-time codes and
  passkeys in [vaults](tresore.md) with roles and time-limited access.
- **Unlock with a passkey or passphrase**: in the web app with a passkey (WebAuthn PRF) or
  with passphrase and Secret Key, which never leave the device ([Cryptography](kryptografie.md)); plus
  a recovery kit, company recovery and emergency access
  ([Account and unlocking](konto.md)).
- **Browser extension**: matches only for the exact host, filling in only after you click,
  saving new logins, a phishing warning and passkeys ([Browser extension](extension.md)).
- **For trades and IT service providers**: QR labels for devices, handover to the customer, several
  companies in one account ([Trades and IT service providers](handwerk.md)).
- **Secure day to day**: [security overview](sicherheit.md) with weak, reused and
  leaked passwords, [one-time links](einmal-links.md) for outsiders, [notifications](mitteilungen.md)
  and a [command line](cli.md).
- **Migration in minutes**: import from Bitwarden, 1Password, LastPass, KeePass, Team Password Manager,
  Passbolt and the browsers, right on your device ([Import and export](import-export.md)).

## Tour { #rundgang }

On a computer, the web app shows the list and the entry side by side. Choose a vault in the sidebar
(your personal one first, then the shared ones with the number of people in each) or, in narrower windows,
above the list. On a phone you see one screen at a time with the tab bar at the bottom.
The five navigation items are Entries, Generator, One-time links, Team (members and vaults on a page
of their own) and Settings. The bell opens notifications. On a computer, **Lock**
(Ctrl+L) and your account are at the bottom edge, on the phone the lock is at the top right ([Phone and app](handy.md)). The
extension opens a popup with the matches for the page and places a menu under login fields. The
quickest way to see it is in the <a href="/demo/">demo</a>.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/entry-desktop-dark.webp">
  <img src="assets/screenshots/entry-desktop-light.webp" alt="Weber Haustechnik in Kennwort: list of entries, next to it the entry Sparkasse" width="800">
</picture>

The company's vaults, members, security and notifications:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/vaults-desktop-dark.webp">
  <img src="assets/screenshots/vaults-desktop-light.webp" alt="The company's vaults" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/members-desktop-dark.webp">
  <img src="assets/screenshots/members-desktop-light.webp" alt="Members with roles and confirmed keys" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/security-desktop-dark.webp">
  <img src="assets/screenshots/security-desktop-light.webp" alt="Security: weak and reused passwords" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/notifications-desktop-dark.webp">
  <img src="assets/screenshots/notifications-desktop-light.webp" alt="Notifications" width="400">
</picture>

On the phone and in the extension's popup (360 × 600):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/entries-phone-dark.webp">
  <img src="assets/screenshots/entries-phone-light.webp" alt="List of entries on the phone" width="200">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/entry-phone-dark.webp">
  <img src="assets/screenshots/entry-phone-light.webp" alt="An entry on the phone" width="200">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/security-phone-dark.webp">
  <img src="assets/screenshots/security-phone-light.webp" alt="Security on the phone" width="200">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/popup-extension-dark.webp">
  <img src="assets/screenshots/popup-extension-light.webp" alt="The extension's popup with the login for the page" width="200">
</picture>

## What Kennwort promises { #was-kennwort-verspricht }

Kennwort is built for the case that the server itself is attacked. This holds as long as your device
runs genuine Kennwort code; the web app itself comes from the server ([Limits](kryptografie.md#grenzen)):

- **The server cannot read your entries.** Encryption happens on your device, with
  XChaCha20-Poly1305, X25519 and ML-KEM-768 against future quantum computers, Ed25519 and Argon2id.
  The passphrase and keys never leave the device. What the server can read, such as the names of the company and its members, is
  listed under [Privacy](datenschutz.md).
- **Nobody gets access in secret.** Every membership is signed, every piece of encrypted content is bound to
  its entry, vault and version; your device checks both. All 27 attacks of a catalog based on the ETH study of
  password managers with a malicious server run as tests.
- **Updates only when signed.** The installed web app accepts only signed updates. A malicious server
  can still replace the service worker that checks them ([Limits](kryptografie.md#grenzen)).
- **Filling in only after a click**, only on the exact host and never into third-party iframes.
- **Open and verifiable.** Source code under AGPL-3.0, reproducible builds, a handful of
  dependencies in the client.

The details are in the [security design](sicherheitsdesign.md); what the server stores about you is
under [Privacy](datenschutz.md).

## Installation { #installation }

One container with Caddy in front for TLS, with Docker Compose or Podman Quadlet:

```sh
curl -fsSLO https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/Caddyfile
curl -fsSL -o .env https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/kennwort.env.example
# Set KENNWORT_DOMAIN, KENNWORT_AUTH_SECRET and KENNWORT_SETUP_CODE in .env
docker compose up -d
```

After that, you create your company with the setup code. Everything else: [Installation](installation.md),
[Backups](backup.md), [Updates](updates.md) and [Administration](verwaltung.md).

## Questions { #fragen }

Cost, migration, a forgotten passphrase: the answers are in the [FAQ](faq.md).
