---
title: Privacy
description: >-
  What the Kennwort server stores about an account, what it never sees, how you
  download your data and delete your account (GDPR, Art. 15, 17 and 20).
---

# Privacy { #datenschutz }

Kennwort is end-to-end encrypted: the server stores encrypted entries and vaults, public keys and
what it needs to answer requests. It cannot read anything that is encrypted. This
page says exactly what that is, how you download it and how you delete your account. In the app
you find the same under **Settings → Privacy**.

## What the server stores { #was-der-server-speichert }

| What | What for | Readable by the server |
| --- | --- | --- |
| Account: a random ID, the company with its name (in the signed company policies), the role, when it was created and when it left | Signing in, checking rights | yes |
| public sign-in key and salt, failed sign-ins (time and origin: device ID, session or a keyed hash of the address, never the address itself) | Signing in with the passphrase, lock after too many attempts | yes (the passphrase cannot be guessed from the key) |
| public keys and certificate with your name, earlier certificates after keys were renewed | so that others can check what you signed | yes |
| keyring, account state and the two copies of the account key | Unlocking on every device | no, encrypted |
| Devices and sessions: name of the device, browser, IP address, when signed in and last seen | Device list, signing out individual devices | yes |
| known devices: the random ID of every device you signed in from and did not sign out from another one, and since when | Notification “New device signed in” when an unknown one signs in | yes, instead of the ID its SHA-256 checksum |
| Passkeys: name, device type, ID of the key | Signing in with a passkey | yes |
| Push addresses of your devices | Push notifications | yes (a push carries no content) |
| Notifications: kind, IDs, time, read | the bell in the app | yes, only IDs, no names |
| Vaults and entries, every version; of a permanently deleted entry only the signed deletion record | Sync between devices and members | no, encrypted; visible are IDs, sizes, times and who wrote |
| Files attached to entries: the encrypted content; a random ID, vault and entry, the size rounded up, who uploaded them and when, when an entry first named them and when they were removed | Sync between devices and members | no, encrypted; visible are IDs, rounded sizes, times and who uploaded |
| Membership logs of the vaults | who is a member, signed by the managers | yes |
| Access requests, shared entries, emergency access, one-time links, invitations | the features behind them | IDs and times; the contents only encrypted; the label of an invitation in plaintext |
| with OpenID Connect: issuer, `sub` and name at the identity provider | Signing in through the identity provider | yes |
| The company's audit log: who did what when, including when an origin was blocked after wrong sign-ins | Traceability for owners and admins | yes, with account IDs, without IP addresses |

## The server's log { #das-log-des-servers }

Besides the database, the server writes a log that the operator reads and deletes after a retention
period of their own:

- **Requests**: time, method, path, status and duration – without IP address and content. The path
  may contain IDs, such as that of an account, a vault or the session that a device signs out.
- **Security events**: failed sign-ins, locks and limits reached, with time,
  the IP address the attempt came from, and the account ID if the account exists. With this
  the operator recognizes an attack and can block the address
  ([Administration](verwaltung.md#sicherheits-log)).

If you do not want to store IP addresses in the log, start the server with
`KENNWORT_LOG_ADDRESSES=false`: the lines stay, the address is missing; nobody can be blocked
automatically with it any more. Tokens, keys and passphrases are in no log. The log is not
part of “Download data”; ask the operator for it.

## What the server never sees { #was-der-server-nie-sieht }

- your passphrase, your Secret Key and your Recovery Key
- passwords, usernames, addresses, notes and all other contents of your entries
- the content, name, type and exact size of attached files
- the names of vaults and entries

The server can read the name of your company and your own. It cannot change either unnoticed,
because they are signed.

The web app and the extension remember your account ID and Secret Key in the browser on your device, the extension also
the address of your server, so that the passphrase is enough to unlock. In the extension, **Another account** deletes
them ([Browser extension](extension.md#festplatte)).

How this is secured technically is described in the [Security design](sicherheitsdesign.md#p-15-was-der-server-sieht).

## The browser extension { #browser-erweiterung }

The [browser extension](extension.md) sends data only to the Kennwort server whose address you enter.
The developers of Kennwort receive nothing, there is no analysis, no advertising and no third party.

- **Sent to your server, readable for it:** your account ID and the signature for signing in, a random
  device ID and a name for the device list, such as “Chrome · Linux · Extension”. In Firefox the name
  says browser and system only if you allowed technical data when installing or in `about:addons`;
  otherwise it is just “Extension”. As with every website, the server also sees your IP address and
  the browser's own `User-Agent` line.
- **Sent to your server, encrypted:** your entries and your account state, which holds settings and what
  your devices have checked. A login from a website is sent only when you choose **Save** or **Update**.
  **Never for this site** saves no login, but sends the website's host in the account state, so that it
  applies on all your devices.
- **Stays in the browser:** your passphrase, your Secret Key, unlocked keys, all other pages you visit
  and what you type there. The extension compares them on your device to find matching logins and to warn
  about phishing.

The extension uses this data only to find, fill in, generate and save your logins, to sign you in with
passkeys and to warn you. Its use of information complies with the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies),
including the Limited Use requirements: nothing is sold, used for advertising or creditworthiness, passed on
to others or read by people at Kennwort.

## The Android app { #android-app }

The [Android app](handy.md#die-app) sends data only to your Kennwort server, too. It uses the camera only while you
scan a QR code, after Android has asked you. The picture is read on the phone; it is neither saved nor sent.

## Download data { #daten-herunterladen }

Under **Settings → Privacy → Download data** you download everything the server stores about your
account as a JSON file (access and data portability under Art. 15 and 20
GDPR). Encrypted data is in it just as the server has it; only a device of your
account can open it. Of files you attached it lists IDs, rounded sizes and times, not the files. Not in it are session tokens and other people's data; other accounts appear only
with their ID.

Your entries themselves are in the app's encrypted [export](import-export.md), which only a device
can make. Owners and admins of the company may export; as an employee, you ask them.

## Delete account { #konto-loschen }

Under **Settings → Privacy → Delete account** you delete your account (Art. 17 GDPR). You
confirm with your passphrase; a wrong passphrase deletes nothing. After that the device forgets
the account and shows the welcome screen.

Deleted are:

- your sessions, devices (including the list of known ones), passkeys, push addresses and notifications
- your sign-in key, your encrypted keyring and account state
- your link to the identity provider, emergency access from and for you, your one-time links,
  open invitations from you and the invitation you came with
- every vault in which only you are a member, with all entries and attached files
- uploads of yours that no entry names yet

A manager's device takes you out of shared vaults and changes the key, just
as when [leaving the company](konto.md#austritt-aus-der-firma), also in vaults you manage together with
others. Your entries there stay for the others in their last version. No protocol can
take back what you had already decrypted when you deleted your account; the entries you could read appear
under “To change” for the others.

A file removed from an entry is deleted 30 days later, because earlier versions of the entry still name it. If the entry
is deleted permanently, its files are deleted at once.

What stays, as long as the company exists:

- your account ID with company, role and the time you left
- your public keys and certificates, including your signed name: without them the others could no longer check what
  you signed, and every log and every entry of yours would become invalid
- entries and attached files of yours in shared vaults, until someone there deletes them
- the company's [audit log](verwaltung.md#protokoll) with your account ID: it is a hash chain and cannot be shortened in
  places without everyone who checks it noticing

So your name stays in the certificates. It is deleted in the label of your invitation
and in the identity provider's record on the Kennwort server.

**Limits:**

- The last owner of a company cannot delete their account as long as someone else is still in the company.
  Make someone else an owner first.
- Whoever is the only manager of a shared vault first makes another member a manager.
- If you are the last one in your company, the whole company is deleted with everything, including the
  audit log.
- If you have [several companies](handwerk.md) in your account, you delete it in your own company; the
  accounts in the other companies are deleted first, with the same limits. If one of them cannot
  be deleted, nothing at all is deleted.
- In backups of the server, deleted data remains until the operator deletes the backups after
  a retention period of their own ([Backups](backup.md)).
