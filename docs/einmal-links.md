---
title: One-time links
description: >-
  How to use Kennwort to send a password or a text to someone without an account: a one-time link from
  an entry or for free text, expiry, number of fetches, passphrase, revoking – and what the
  server sees of it.
---

# One-time links { #einmal-links }

Sometimes someone outside the company needs a secret: the electrician the Wi-Fi of the construction site,
the tax advisor the login to the company bank account, the new service provider the code of the alarm system.
A **One-time link** gets it there without the person needing an account and without it lying around
in plaintext in an email or a chat. The link expires and can only be opened as often
as you choose.

## Create a link { #einen-link-erstellen }

**From an entry:** Open the entry and tap **One-time link**. The dialog names the
fields that go into the link: every field with a value, except the key of a one-time code
(TOTP). Kennwort never gives that out, otherwise the person would have the second factor forever.
Nothing from a passkey goes into the link: with its private key the person could
sign in as you forever.
A link from an entry can be created by whoever may edit or manage in the vault, as with
sharing; there is none for an entry that was shared with you.

**For free text:** Under **One-time links** in the navigation (below the generator) you write a title (optional)
and the secret yourself, such as a door code or short instructions.

Then you choose:

- **Valid for**: one hour, one day (the default), three or seven days. No link lives longer than seven
  days.
- **Fetches**: how often the link may be opened, 1 to 10 (once by default).
- **Passphrase (optional)**: With it, the link only opens if the person also types in the
  passphrase. Pass it on by another channel, for example by phone; then the link alone,
  for example in a forwarded email, is not enough.

**Create link** encrypts the content on your device and shows the link with
**Copy link**. Kennwort shows it only this once: the key in the link is stored nowhere
else, not even on the server. If you have lost it, create a new one.

## What the person sees { #was-die-person-sieht }

The link leads to a page of Kennwort that works without an account, in German or English
depending on the browser's language. At first it shows only a note and **Show**. Only this
click fetches the content from the server and counts as a fetch. That way link previews in chats and
mail programs, which load an address in advance, and virus scanners, which open every link, do not use up
a fetch.

If the link is protected with a passphrase, the page asks for it after the fetch; a wrong
passphrase does not cost another fetch. Then the title and fields appear, secret fields as dots
with **Reveal** and every field with a button to copy it. Below that it says how often the
link can still be opened, or that it is now used up. If it has expired, was revoked or
has already been opened as often as allowed, the page says so, and the person asks you for a new one.

The page reads the key from the part of the link after the `#` and removes it at once from the
address bar and the browser's history. Whoever reloads the page after the fetch therefore does not see the content
again; the page then says that the link was already opened here and the
fetch counted. For this the tab remembers only the link's ID, never the key. The page sends no statistics and no referrer.

## Your links { #deine-links }

**One-time links** in the navigation (below the generator) lists your links that are still valid, with the day on which you
created them, how many fetches are left and until when they are valid. **Revoke** deletes a
link on the server at once; whoever opens it after that only sees that it is no longer valid. A link
that expires or whose last fetch is over disappears by itself. Every account can have up to
50 links at a time.

Creation, every fetch and every revocation are recorded in the company's [audit log](verwaltung.md#protokoll), with the public ID
of the link, never with the content or the link itself.

## What the server sees { #was-der-server-sieht }

The server stores the encrypted content, when the link expires and how many fetches are
left, and also who created it. It never gets the key: browsers do not send the part after the
`#`. The content leaves the device only in encrypted form, the passphrase not at all.

Important to know:

- **Whoever has the whole link can read the content**, as long as fetches are left. Send it only to
  the person it is meant for, or protect it additionally with a passphrase.
- **The server enforces expiry and the number of fetches.** An honest server keeps to them and
  deletes the link afterwards. A hacked server could deliver the encrypted content more often or for
  longer; it still could not read it. Bitwarden Send and other services of this kind
  have the same limit.
- What the person copies or writes down, they keep. Change a password if the person should no
  longer know it.

How this works technically is described in the [Security design](sicherheitsdesign.md#p-18-einmal-links).
