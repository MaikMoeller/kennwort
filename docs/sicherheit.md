---
title: Security overview
description: >-
  The “Security” page in Kennwort: weak, reused and leaked passwords,
  “Change now”, the check against data breaches with k-anonymity and the monthly report for owners
  and admins – and what leaves your device in the process.
---

# Security overview { #sicherheits-ubersicht }

The **Security** page shows at a glance which passwords you should change. You find it
in the sidebar or, in narrower windows, as a filter above the entry list.
Your device works out everything on it from the entries it has decrypted anyway, across all
vaults you can read. Entries that someone has shared with you are not included: you
can only read them; someone in the vault they come from has to change them.

## What the page shows { #was-die-seite-zeigt }

The list **To change** has one row per entry, with every reason it is there. The most urgent entry is at
the top; the reasons, in this order:

1. **In data breaches**: the password is in Have I Been Pwned's list of known data
   breaches, with the number of times it occurs there. Attackers try such passwords first.
2. **To change after someone left**: its secret fields could be read by someone who has left
   ([When someone leaves](tresore.md#wenn-jemand-geht)).
3. **Expiring soon**, if the [expiry date](eintraege.md#ablaufdatum) is at most 7 days away or already past.
4. **Reused**: the same password is in other entries; the row names them. One website that loses it opens
   the others too.
5. **Weak**: by the same rule as under [To change](eintraege.md#zum-andern).
6. **Expiring soon**, if the date is 8 to 30 days away.

If the most urgent reason is the same, the next one decides, and an entry with a further reason comes first;
after that the earlier expiry date, then the title.

The numbers above the list say how many entries have each reason. A tap on one shows only
those; **All**, or another tap on the same number, brings back the whole list. The list shows 50 rows at first,
**Show more** the next ones. As long as the [breach check](#prufung-gegen-datenlecks) is off or has not
worked, the number for data breaches says “not checked” – not zero.

If a vault could not be loaded, or your device could not verify an entry in it and refused it, the page
says so: what there is to change there is missing from the list. Your device does not keep what it refused, so
without a connection this notice about a refused entry can be missing.
Without a connection, a vault counts as loaded if this device has loaded it before.

A tap on a row opens the entry. The page never shows a password.

## Change now { #jetzt-andern }

Next to every entry with a website there is **Change now**, unless it only expires soon: what helps there is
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

After changing it, enter the new password in the entry; then the entry leaves the list, unless it also
[expires soon](eintraege.md#ablaufdatum).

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

Once a month, owners and admins see the **Monthly report** below the list: for each vault
their device can open, how many entries it has and how many of them are weak, reused,
in data breaches or to be changed after someone left. It contains only numbers and the names of the vaults, no
titles: a title like “Termination Müller” sometimes says more than should be on a screen that
someone else is looking at. If something could not be loaded, the
report itself says that it is missing from the numbers. **Mark as read** hides it until the next month, on
all your devices.

Your device works out the report when you open the page. As a message in the app, by push
or by email, it will come with the notifications in a later version.

How all this is secured technically is described in the [security design](sicherheitsdesign.md#p-23-sicherheits-ubersicht-und-datenleck-prufung).
