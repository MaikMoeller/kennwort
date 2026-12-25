---
title: Notifications
description: >-
  How Kennwort tells you when there is something to do: the bell in the app, push notifications
  to your phone or computer, which kinds you get – and what the server and push services see in the
  process. For operators: VAPID and the server's settings.
---

# Notifications { #mitteilungen }

Kennwort tells you when someone is waiting for you: Anna asks for access to a vault,
an invitation was accepted, someone wants emergency access to your account or one of your
one-time links was opened.

## In the app { #in-der-app }

The **bell** is in the bar on the left on a computer, and next to the lock at the top right on a phone. The number on
it says how many notifications you have not read yet. New ones arrive at once as long as the app
is open.

**Notifications** lists each one with its date. A tap on the text leads to where you can do
something – to the member list, to the vault someone asks access to, to emergency access – and counts the notification as
read. **Mark read** and **Mark all read** do that without leaving the page; the trash can
deletes a notification. Kennwort keeps the latest 200 for each account. The notification about a
new device stays as it is on that device for seven days: until then, only a device that your account
already knew before can mark it as read or delete it
([Account](konto.md#gerate)), and newer notifications do not push it out during this time.

| Notification | You get it when … |
| --- | --- |
| “Anna asks for access to Office.” | you manage a vault and someone requests access |
| “Jonas added you to Office.” | a manager adds you to a vault |
| “Jonas renamed a vault: Workshop.” / “Jonas deleted the vault Office.” | a manager renames or deletes a vault you are a member of |
| “Jonas shared an entry with you.” | someone shares a single entry with you |
| “Anna accepted your invitation.” | someone accepts your invitation – confirm the person under **Team → Members**, where they show up by themselves if the page is open; your device checks the keys itself in the process |
| “Anna has new keys.” | you are an owner or admin and someone has created new keys |
| “Jonas changed the company key.” | the owner changes the company key – confirm the change |
| “Anna asks for emergency access.” | someone to whom you gave emergency access requests it – object within the waiting time if you do not want that |
| “Jonas answered your request for emergency access.” / “… gave you emergency access.” | you are a trusted person |
| “Jonas recovered your account on a new device.” | an owner recovers your account ([Company recovery](konto.md#firmen-recovery)) |
| “One of your one-time links was opened.” | someone opens one of your one-time links |
| “A new device signed in to your account. …” | a device signs in that your account did not know yet – if that was not you, sign it out in the [device list](konto.md#gerate) and [renew your keys](konto.md#schlussel-erneuern) |
| “Several sign-ins to your account … failed.” | someone tried in vain five times within 15 minutes to sign in to your account with passphrase or Recovery Key – if that was not you, check under **Settings** whether you know all devices; your account stays open for you |
| “Sandra signed in with the identity provider and waits for the code check.” | you are an owner or admin and someone has joined through the [identity provider](anmeldedienst.md) |
| “A newer version of Kennwort is out. …” | you are an owner or admin and a new release is out; once per release, can be turned off for the whole server ([Updates](updates.md)) |
| “Your server's automatic backup failed. …” / “Your server's last backup is too old. …” | you are an owner or admin and the server could not write its backup or the last one is older than the time limit; once per incident ([Backups](backup.md#die-mitteilung)) |

Your app fills in the names itself, from what it has checked; the server only sends IDs.
If it does not know someone yet, it says “Someone”.

A notification is a hint, not proof: Kennwort only checks what it names where you
open it – just as without a notification.

## Push notifications { #push-mitteilungen }

Under **Notifications → Push notifications on this device** you turn on push for the device
you are using. Only then does the browser ask whether Kennwort may send you notifications. On the
iPhone this works if you have added Kennwort to the Home Screen.

A push notification only ever says **“New notification in Kennwort”**. You only see what happened
when you open the app and unlock it. Below that you choose which kinds arrive as push; in
the app all of them always appear.

**Turning it off** works there too; when a device is signed out, its push ends by itself.

## What the server and push services see { #was-server-und-push-dienste-sehen }

- **The server** stores for each notification the kind, IDs (vault, entry, account, link), the time and
  whether you have read it – no names of vaults or entries, which it does not know anyway.
- **Your browser's push service** (Google for Chrome and Android, Mozilla for Firefox, Apple for
  Safari, Microsoft for Edge) gets an empty push. It sees that and when Kennwort sends your
  device something, but not what, from whom or about which vault.

Details are in the [Security design, P-24](sicherheitsdesign.md#p-24-mitteilungen-und-web-push).

## Email { #mail }

There are no notifications by email yet. Kennwort does not know any email addresses; they would be
additional personal data. This is noted for later.

## For operators { #fur-betreiber }

Push needs nothing else: on first start the server creates its **VAPID key**
(RFC 8292) and stores it in its database. It tells the push services which server is sending;
it does not open anything. Whoever backs up the database backs it up too; if it is lost, the devices turn
push on again once.

The server must be able to reach the push services over HTTPS (outbound, port 443).

| Variable | Default | Meaning |
| --- | --- | --- |
| `KENNWORT_PUSH` | `true` | `false` turns push off; notifications in the app remain |
| `KENNWORT_PUSH_SUBJECT` | `KENNWORT_PUBLIC_URL` | contact for the push services, `mailto:it@firma.example` or an `https://` address |
| `KENNWORT_PUSH_HOSTS` | – | further push services besides those of the usual browsers, host names separated by commas, e.g. your own Mozilla autopush |

The server sends no pushes to other addresses, so that a device cannot make it call into its own
network.
