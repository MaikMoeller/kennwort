---
title: FAQ
description: >-
  Frequently asked questions about Kennwort: cost, self-hosting, security when the server is hacked,
  a forgotten passphrase, moving from other password managers and identity providers.
---

# FAQ { #faq }

## What does Kennwort cost? { #was-kostet-kennwort }

Nothing per user. Kennwort is open source (AGPL-3.0); you only pay for the server it
runs on.

## Is Kennwort available as a cloud service? { #gibt-es-kennwort-als-cloud-dienst }

No. You run Kennwort yourself, on a small server, a NAS or a VM, or your
IT service provider does it for you ([Installation](installation.md)).

## What happens if the server is hacked? { #was-passiert-wenn-der-server-gehackt-wird }

The server stores entries and vaults only encrypted; it can read the names of the company and its members
([Privacy](datenschutz.md)). Every membership is
signed and every piece of encrypted content is bound to its entry; your device checks both. So even
a hacked server can neither read your entries nor give anyone access, as long as your device runs genuine
code. The web app itself comes from the server, though: a hacked server could deliver a manipulated one. The
extension and the command line do not load their code from it. All 27 attacks of a catalog based on the
ETH study of password managers with a malicious server run as tests
([Security design](sicherheitsdesign.md), [Limits](kryptografie.md#grenzen)).

## Which encryption does Kennwort use? { #welche-verschlusselung-nutzt-kennwort }

XChaCha20-Poly1305 for the data, X-Wing (X25519 and ML-KEM-768) against future quantum computers,
Ed25519 for signatures and Argon2id with a Secret Key for the passphrase, all from the
`@noble` libraries. What that gives you and where the limits are is described under
[Cryptography](kryptografie.md).

## I forgot my passphrase. { #ich-habe-meine-passphrase-vergessen }

With the recovery kit you set a new one ([Forgotten passphrase](konto.md#passphrase-vergessen)).
If your company has turned on company recovery, an owner can help too
([Company recovery](konto.md#firmen-recovery)). Otherwise nobody can reset it, not even the
operator.

## Can I move from Bitwarden, LastPass or 1Password? { #kann-ich-von-bitwarden-lastpass-oder-1password-umziehen }

Yes, and also from KeePass, Team Password Manager, Passbolt and the browsers. The export is read on your
device and never uploaded ([Import and export](import-export.md)).

## Do I need an identity provider like Keycloak? { #brauche-ich-einen-anmeldedienst-wie-keycloak }

No. OpenID Connect is an extra for companies that already have one; you still unlock with
your passphrase ([Single sign-on](anmeldedienst.md)).

## Does the extension fill in passwords by itself? { #fullt-die-extension-passworter-von-selbst-aus }

No, only after you click, only on the exact host and never into third-party iframes
([Browser extension](extension.md)).

## Is there an app for the phone? { #gibt-es-eine-app-furs-handy }

You can already install the web app today. The Android app connects to your
server, syncs live and fills in logins in other apps, but has not been tried on any device
yet; the code for iOS is ready and is built on a Mac ([Phone and app](handy.md)).

## Can I try Kennwort without installing anything? { #kann-ich-kennwort-ausprobieren-ohne-etwas-zu-installieren }

Yes, in the <a href="/demo/">demo</a> with the test data of “Weber Haustechnik”. It runs only in the
browser; do not enter any real passwords there.
