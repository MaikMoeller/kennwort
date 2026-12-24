---
title: Security overview
description: >-
  The “Security” page in Kennwort: weak, reused and leaked passwords,
  “Change now”, the check against data breaches with k-anonymity and the monthly report for owners
  and admins – and what leaves your device in the process.
---

# Security overview { #sicherheits-ubersicht }

The **Security** page shows at a glance which passwords you should change. You find it
under **Settings → Security**, on the desktop also in the sidebar once the window is wide enough.
Your device works out everything on it from the entries it has decrypted anyway, across all
vaults you can read. Entries that someone has shared with you are not included: you
can only read them; someone in the vault they come from has to change them.

## What the page shows { #was-die-seite-zeigt }

At the top there are five numbers, below them a list for each:

- **In data breaches**: passwords that are in Have I Been Pwned's list of known data breaches,
  with the number of times they occur there. Only if you have switched on the [check](#prufung-gegen-datenlecks);
  otherwise it says “not checked”.
- **Weak**: by the same rule as under [To change](eintraege.md#zum-andern).
- **Reused**: the same password in more than one entry, with the number of entries.
- **To change after someone left**: entries whose secret fields could be read by someone who has left
  ([When someone leaves](tresore.md#wenn-jemand-geht)).
- **Expiring soon**: entries whose [expiry date](eintraege.md#ablaufdatum) is at most 30 days away
  or already past, the earliest date first (expired ones are at the top).

Each row gives the title and below it why the entry is there; a tap on the title opens
the entry. The page never shows a password.

## Change now { #jetzt-andern }

Next to every entry with a website there is **Change now**, except under “Expiring soon”: what helps there is
not a new password but a later expiry date. It opens, in a new tab, the page that
the website itself names for changing passwords: `/.well-known/change-password` according to the
W3C proposal “A Well-Known URL for Changing Passwords”, for example
`https://portal.grosshandel.de/.well-known/change-password`. If a website does not know the address,
you land on its home page or an error page and go on from there.

- Kennwort takes port and spelling from the address in the entry; it writes names with umlauts
  the way the browser requests them (`xn--…`).
- For a device with an IP address or a name without a dot (router, NAS, `localhost`) it opens the
  device's home page: there is no page under `/.well-known/` there.
- Only `http` and `https`: an entry with `javascript:`, `data:`, `file:` or another scheme
  gets no button.
- The new tab gets no access to Kennwort (`noopener`) and does not learn where you come from
  (`noreferrer`).

After changing it, enter the new password in the entry; then the entry disappears from the list.

## Check against data breaches { #prufung-gegen-datenlecks }

The check is **off** until you switch it on yourself: at the bottom of the page, **Check passwords against
known data breaches**. It applies only to your account, on all your devices; the choice is stored
encrypted in your account state, not with the server. A company cannot switch it on for
anyone, and neither can the server.

This is how it works (k-anonymity):

1. Your device computes a checksum of every password, the SHA-1 hash of 40 hex characters.
2. Only the **first five characters** go to your Kennwort server, which passes them on to the service Pwned
   Passwords by Have I Been Pwned.
3. The service answers with all known hashes that start this way, usually 800 to 1000 of them, plus
   made-up entries so that every answer is about the same size.
4. Your device looks for the rest of its hash in it. The password and the full hash never leave it.

Your device keeps the answers only in memory, until you lock; Kennwort asks for each prefix
only once. The server keeps them in memory for an hour, so that the same request from several colleagues
goes out only once, and writes the prefixes to no log.

What still becomes visible: your company's server and Have I Been Pwned see which prefixes
are requested; the server also sees from which account. Hundreds of known passwords and countless unknown
ones belong to one prefix, so a password cannot be read from it. If you want
none of this to go out at all, leave the check off.

**For operators**: The server asks `https://api.pwnedpasswords.com/range/`. With
`KENNWORT_PWNED_URL` you can enter a mirror of your own (the address up to the prefix, with
`/` at the end, for example `http://pwned.intern:8080/range/`), with `KENNWORT_PWNED_URL=off` you turn the
check off for everyone on the server; the page then says “Your Kennwort server does not offer the
check.”

## Monthly report { #monatsbericht }

Once a month, owners and admins see the **Monthly report** at the top of the page: for each vault
their device can open, how many entries it has and how many of them are weak, reused,
in data breaches or to be changed after someone left. It contains only numbers and the names of the vaults, no
titles: a title like “Termination Müller” sometimes says more than should be on a screen that
someone else is looking at. **Mark as read** hides it until the next month, on all your devices.

Your device works out the report when you open the page. As a message in the app, by push
or by email, it will come with the notifications in a later version.

How all this is secured technically is described in the [security design](sicherheitsdesign.md#p-23-sicherheits-ubersicht-und-datenleck-prufung).
