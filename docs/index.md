---
title: Kennwort – the password manager for your team
og_title: "Kennwort: Your team's logins. Readable only by you."
description: >-
  Kennwort: the self-hosted, end-to-end encrypted password manager for teams in small
  businesses. Web app, browser extension, app and command line; the server cannot
  read your entries. A tour in pictures.
image: assets/screenshots/entry-desktop-light.webp
hide:
  - navigation
  - toc
---

<!-- The page to send to customers: what Kennwort does, in pictures. The details live in
     ueberblick.md. -->

<div class="showcase-hero" markdown>

<p class="showcase-kicker">Self-hosted password manager for small businesses</p>

# Your team's logins. Readable only by you. { #die-zugange-deines-teams-nur-fur-euch-lesbar }

<p class="showcase-claim">Kennwort is a self-hosted, end-to-end encrypted password manager for small
teams: vaults for the team, a browser extension that fills in only after you click, a web app for the
phone and a command line. Encryption happens on the device – your server cannot read the entries it stores.</p>

[Try the demo](https://kennwort.app/demo/){ .md-button .md-button--primary } [Take the tour](#rundgang){ .md-button } [All features in detail](ueberblick.md){ .md-button }

</div>

!!! warning "Version 0.1: for trying out, not yet externally audited"
    The cryptography follows open standards, and the attacks from the ETH study run as tests – but an
    external audit is still missing, and tests do not find every vulnerability. If you already use
    Kennwort, please keep a second copy of your passwords. The Android app is being built but has not
    been tried on any device yet; the code for iOS is ready. The demo runs entirely in the browser with
    test data; the passphrase is `weber-haustechnik`.

<!-- On a phone the phone's own screen, so nothing has to be read at a quarter of its size. -->
<div class="showcase-shot showcase-cover" markdown>
[![Kennwort in the browser: the entries of Weber Haustechnik, next to them the entry Sparkasse](assets/screenshots/entry-desktop-light.webp#only-light){ .showcase-cover-wide width="2560" height="1600" }](https://kennwort.app/demo/)
[![Kennwort in the browser in the dark theme: the entries, next to them the entry Sparkasse](assets/screenshots/entry-desktop-dark.webp#only-dark){ .showcase-cover-wide width="2560" height="1600" }](https://kennwort.app/demo/)
[![Kennwort on the phone: the list of entries with the tab bar](assets/screenshots/entries-phone-light.webp#only-light){ .showcase-cover-phone width="824" height="1678" }](https://kennwort.app/demo/)
[![Kennwort on the phone in the dark theme: the list of entries](assets/screenshots/entries-phone-dark.webp#only-dark){ .showcase-cover-phone width="824" height="1678" }](https://kennwort.app/demo/)
</div>

<div class="showcase-feature" id="rundgang" markdown>
<div markdown>
<span class="showcase-kicker">Vaults</span>

## Everyone sees what they need { #jeder-sieht-was-er-braucht }

A personal vault for everyone, shared vaults for the office, the site or accounting. Roles
and time-limited access.
</div>
<div class="showcase-shot" markdown>
![The company's vaults with the number of people in each](assets/screenshots/vaults-desktop-light.webp#only-light){ width="2560" height="1600" loading="lazy" }
![The company's vaults, dark theme](assets/screenshots/vaults-desktop-dark.webp#only-dark){ width="2560" height="1600" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Entries</span>

## More than passwords { #mehr-als-passworter }

Logins, notes, Wi-Fi, cards, SSH and API keys, one-time codes and passkeys. For outsiders, a
[one-time link](einmal-links.md) that expires and opens only as often as you choose.
</div>
<div class="showcase-shot" markdown>
![List of entries with search and filters](assets/screenshots/entries-desktop-light.webp#only-light){ width="2560" height="1600" loading="lazy" }
![List of entries, dark theme](assets/screenshots/entries-desktop-dark.webp#only-dark){ width="2560" height="1600" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Team</span>

## Nobody joins in secret { #niemand-kommt-heimlich-dazu }

Every membership is signed, and every device checks the signatures. A server that tries to
smuggle a stranger into a vault gets noticed.
</div>
<div class="showcase-shot" markdown>
![Members with roles and confirmed keys](assets/screenshots/members-desktop-light.webp#only-light){ width="2560" height="1600" loading="lazy" }
![Members, dark theme](assets/screenshots/members-desktop-dark.webp#only-dark){ width="2560" height="1600" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Security</span>

## Weak passwords at a glance { #schwache-passworter-auf-einen-blick }

Weak, reused and leaked passwords from the vaults you can see, in one list – with the
way to change them.
</div>
<div class="showcase-shot" markdown>
![Security: weak and reused passwords](assets/screenshots/security-desktop-light.webp#only-light){ width="2560" height="1600" loading="lazy" }
![Security, dark theme](assets/screenshots/security-desktop-dark.webp#only-dark){ width="2560" height="1600" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Notifications</span>

## You learn what changes { #du-erfahrst-was-sich-andert }

Anna asks for access to a vault, an invitation was accepted, a one-time link was
opened: Kennwort lets you know when someone is waiting for you.
</div>
<div class="showcase-shot" markdown>
![The company's notifications](assets/screenshots/notifications-desktop-light.webp#only-light){ width="2560" height="1600" loading="lazy" }
![Notifications, dark theme](assets/screenshots/notifications-desktop-dark.webp#only-dark){ width="2560" height="1600" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Browser extension</span>

## Fills in only after you click { #ausfullen-erst-nach-deinem-klick }

Matches only for the exact host, never into third-party iframes. Save new logins, use passkeys,
get a warning when you type a saved password on a page that does not match it.
</div>
<div class="showcase-shot showcase-popup" markdown>
![The extension's popup with the login for the page](assets/screenshots/popup-extension-light.webp#only-light){ width="720" height="1200" loading="lazy" }
![The extension's popup, dark theme](assets/screenshots/popup-extension-dark.webp#only-dark){ width="720" height="1200" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>
<span class="showcase-kicker">On the phone</span>

## On the phone, one screen at a time { #am-handy-ein-bildschirm-nach-dem-anderen }

The web app can be installed, with a tab bar at the bottom. The Android app fills in logins in other
apps (not yet tried on any device); the code for iOS is ready.

<div class="showcase-phones" markdown>
![List of entries on the phone](assets/screenshots/entries-phone-light.webp#only-light){ width="824" height="1678" loading="lazy" }
![List of entries on the phone, dark](assets/screenshots/entries-phone-dark.webp#only-dark){ width="824" height="1678" loading="lazy" }
![An entry on the phone](assets/screenshots/entry-phone-light.webp#only-light){ width="824" height="1678" loading="lazy" }
![An entry on the phone, dark](assets/screenshots/entry-phone-dark.webp#only-dark){ width="824" height="1678" loading="lazy" }
![Vaults on the phone](assets/screenshots/vaults-phone-light.webp#only-light){ width="824" height="1678" loading="lazy" }
![Vaults on the phone, dark](assets/screenshots/vaults-phone-dark.webp#only-dark){ width="824" height="1678" loading="lazy" }
![Security on the phone](assets/screenshots/security-phone-light.webp#only-light){ width="824" height="1678" loading="lazy" }
![Security on the phone, dark](assets/screenshots/security-phone-dark.webp#only-dark){ width="824" height="1678" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>

## Built with a malicious server in mind { #gebaut-gegen-einen-bosartigen-server }

</div>

<div class="showcase-cards" markdown>
<div markdown>
**Entries only encrypted on the server**

Encryption happens on your device. The passphrase and keys never leave it.
</div>
<div markdown>
**Post-quantum protection**

Keys for people use X-Wing: X25519 and ML-KEM-768 together ([Cryptography](kryptografie.md)).
</div>
<div markdown>
**The ETH study as tests**

All 27 attacks in our own catalog, based on the ETH study of password managers with a malicious
server, run as tests.
</div>
<div markdown>
**Signed updates**

The installed web app accepts only versions signed by the project, even if your server delivers
something else.
</div>
<div markdown>
**Passkey or passphrase**

Unlock with a passkey (WebAuthn PRF) or with passphrase and Secret Key; plus a recovery kit
and emergency access ([Account](konto.md)).
</div>
<div markdown>
**Migration on your device**

Import from Bitwarden, 1Password, LastPass, KeePass, Passbolt and the browsers, without a detour
through the server ([Import](import-export.md)).
</div>
<div markdown>
**Command line**

Fetch logins in scripts and on servers ([CLI](cli.md)).
</div>
<div markdown>
**Open source, no cost per person**

AGPL-3.0, reproducible builds, one container on your server ([Installation](installation.md)).
</div>
</div>

<div class="showcase-hero" markdown>

## For trades, offices and IT service providers { #fur-handwerk-buros-und-it-dienstleister }

<p class="showcase-claim">QR labels for devices, handover to the customer, several companies in one
account: <a href="handwerk.html">Trades and IT service providers</a>.</p>

[All features in detail](ueberblick.md){ .md-button .md-button--primary } [Install](installation.md){ .md-button } [Security design](sicherheitsdesign.md){ .md-button }

</div>
