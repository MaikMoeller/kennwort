---
title: Entries
description: >-
  How Kennwort stores logins in vaults: the kinds of entries and custom fields, creating, changing,
  deleting, moving and individually sharing an entry, the expiry date with a reminder, earlier passwords,
  the history of an entry with restore, favorites, tags, search and “To change”, generating passwords and passphrases, what a device checks before it shows
  an entry, and what the server sees of it.
---

# Entries { #eintrage }

An entry is something the company wants to keep secret, such as the online banking login, the
Wi-Fi password or the company card. It lives in exactly one vault; whoever is a member there sees
it.

Right after unlocking, “Loading entries …” in the list means that more may still come. The list shows the entries of all vaults or of a single one: in wide windows, choose a vault in the
sidebar. In narrower windows, use **All vaults** next to the filters above the list. On a phone, each row also names
its vault or, for an entry shared with you, who shared it.

You can **copy from the list** without opening the entry. With a mouse, point at a row: buttons for the
username and the password appear on its right. With the keyboard, Tab leads from the list to these
buttons: the up and down arrows change the row, left and right switch between username and password, and Enter copies. In a
window narrower than about 1280 px there is only the button for the password, so that the titles keep their room; the
username is copied in the open entry. On a phone or tablet every row has one button, which copies the password. An entry without a username or
password, such as a note, has no button for it. The password itself does not appear, and Kennwort
[clears the clipboard](handy.md#zwischenablage-und-bildschirmschutz) as after copying in the open entry.

## Kinds of entries { #arten-von-eintragen }

Each kind comes with its own fields:

| Kind | Fields |
| --- | --- |
| Login | Username, Password, Website, One-time code |
| Note | Note (multi-line) |
| Wi-Fi | Network name, Password, Security |
| Card | Cardholder, Card number, Valid until, Security code, PIN |
| SSH key | Private key, Public key, Passphrase |
| API key | Key, Address |
| Identity | Name, Email, Phone, Address |

Kennwort shows secret fields – password, card number, security code, PIN, keys – as dots until you
reveal them. In the list, the first filled-in field that is not secret stands below the title, such as
the username or the network name. A login shows the first letter of its title in front, every other kind
its own icon; Kennwort loads no website logos, because that would reveal where you have accounts. Next
to an address such as **Website**, **Open** opens the page in a new tab, but only addresses with `http`
or `https`; Kennwort opens an address without a scheme in front, such as `sparkasse.de`, with `https`.
Everything else stays text to copy, including an address with a user name before the `@`
(`sparkasse.de@beispiel.de` leads to `beispiel.de`).

**Custom fields:** with **Add field**, an entry gets further fields with a name of their own
and a kind: text, secret, address (URL), email, multi-line text or one-time code (TOTP). You remove
a custom field with the trash can next to it; Kennwort does not save a new field that you give
no name.

## Expiry date { #ablaufdatum }

Certificates, licenses, domains and logins with mandatory changes expire. For this, every kind of entry has
**Expires on** below its fields: when editing, you choose the day, and if you clear the
field again, the expiry date is gone. In the entry, the day is shown as a date.

30 days before, the entry appears under [To change](#zum-andern) and in the
[security overview](sicherheit.md#was-die-seite-zeigt) under “Expiring soon”, with the note
“Expires in 12 days, on Dec 31, 2026.”; in the last 7 days and after that day, the badge
“change” in the list is red. The note stays until you enter a later day or clear the
field.

Your device counts the days by its own calendar, even if the app stays open past
midnight. The date is a field of the entry like any other: encrypted, unreadable for the
server and included in the [export](import-export.md#export). The server therefore does not know when
something expires, and sends neither push nor email for it; you see the reminder when you
open Kennwort. The [import](import-export.md#formate) from Team Password Manager and KeePass
takes over the expiry date. “Valid until” on a card remains a separate field without a reminder.

## One-time codes (TOTP) { #einmalcodes-totp }

Many services ask for a second factor when you sign in: a six-digit code that changes every
30 seconds. Kennwort generates these codes itself. During setup, the service shows a
QR code and usually also a key to type in. Next to the **One-time code** field of the login,
**Scan QR code** opens two ways: **Use camera** (on the phone, the camera on the back)
or **Choose image**, such as a screenshot of the setup page; you can also simply paste an image from the
clipboard. The image stays on your device. You can also enter the key
or the `otpauth://` link yourself. If it does not fit, Kennwort says so right away.

The entry then shows, instead of the key, the current code and how many seconds it is still valid.
**Copy One-time code** puts the code on the clipboard, never the key
([when Kennwort clears it again](handy.md#zwischenablage-und-bildschirmschutz)). The key is
a field of the entry like the password: encrypted on your device, unreadable for the server.
Your device calculates the codes (RFC 6238, with SHA-1, SHA-256 or SHA-512, six to eight
digits); all it needs for this is a clock that is right.

Whoever may read an entry also sees its codes. If the password and the one-time code are in the same
entry, the second factor no longer protects against someone who opens Kennwort, but it does against anyone
who knows only the password.

## Creating an entry { #einen-eintrag-anlegen }

In the list of entries, **New** opens the form **New entry** to the right of the list, on the
phone as a screen of its own. You choose the vault –
only vaults in which you may edit or manage are offered – and the kind, enter
the title and the fields and choose **Save**. If you switch the kind before you save,
the title, custom fields and fields that both kinds have (such as the password) are kept; what
you wrote in a field that the new kind does not have becomes a custom field. Kennwort
encrypts the entry on your device and then shows it.

The vault you have open is preselected. If you may not edit there, Kennwort asks you to choose one.
The chosen vault never changes by itself: if it is deleted while you type, or you lose access,
nothing is saved until you choose another one. If there is no other, Kennwort says so and keeps
what you typed, so that you can copy it. The same goes for importing and moving entries.

## Changing an entry { #einen-eintrag-andern }

In an entry, **Edit** opens the same form in place, with the current
values. The bar with **Cancel** and **Save** stays at the bottom; Esc cancels,
Ctrl+Enter (Cmd+Enter on a Mac) saves. If you changed something, Kennwort asks before you leave
whether it should discard the changes. The kind of a
saved entry stays. If the entry is deleted or moved meanwhile, its vault is deleted, or you lose access, the form
stays open with what you typed, and **Save** says that nothing was saved. Every change
becomes a new version; earlier versions are kept on the server. In a vault in which you may only read, **Edit** is
grayed out.

If someone else saves the same entry while your form is open, Kennwort merges both: what only one of you changed
is taken. If you both changed the same field, the version saved first stays, and after **Save** a notice says what became of
yours: a secret value is under [Earlier passwords](#fruhere-passworter), other values are in the notice itself, for you to copy. You enter the
key of a one-time code again if yours is the right one. If you both renamed the same field, yours stays in the entry as
a field of its own next to the other one.

You type secret fields hidden; the eye next to the field shows what is in it and hides it
again.

If your device loses the connection while the form is open, Kennwort shows **Offline – read
only** and disables **Save** until the server answers again. Until then, what you entered stays
in the form; nothing is saved, and nothing is waiting in the background
([Without a connection](konto.md#ohne-verbindung)).

### Earlier passwords { #fruhere-passworter }

When you change a password or another secret field, the entry remembers the old value with
the day of the change. In the entry they are listed under **Earlier passwords**, newest first, as
dots until you reveal one; you can copy them like the password itself. That way you can still get
into an account if a change at the service did not work.

An entry keeps the last ten values per field; an older one is dropped at the next
change. If you clear a secret field, its value is added as well; if you remove a custom field
entirely, it takes its earlier values with it. The earlier values are in the same encrypted data as the
entry: whoever may read the entry sees them too, the server none of them. Here too, Kennwort never shows the key of a
one-time code.

If two devices changed the same field at the same time, the value that does not stay is also added
to the earlier values of the entry; of these, Kennwort shows secret fields under
**Earlier passwords**.

## History of an entry { #verlauf-eines-eintrags }

If an entry was overwritten by mistake, you can bring back an earlier version. Open the entry, then **⋯**
and **Earlier versions …**. The list shows every version your device can open, newest first, with the time and the
person who saved it. Choose one to look at it: the fields are shown as in the entry, secret fields as
dots until you reveal them. Everyone who can read the vault may look at the history, including readers.

The person is the one whose signature the version carries; your device checks that signature, the
vault and the place of the version as it does for any entry (see
[What your device checks](#was-dein-gerat-pruft)), and a version that fails is not listed. That includes a version
written by someone who may no longer edit the vault, as such a version would be refused at a sync too. The time is
different: it is the time at which the server stored the version, nobody signed it, so Kennwort shows it
as the server's statement and never decides anything by it. If an older version was written before a
key change and this device does not have that key, the history says how many such versions it cannot
open.

**Restore this version** is offered to members who may edit the vault, for every version but the newest; readers, and
everyone while the vault waits for a key change, see a note saying why it is missing.
It saves the old content as a new version of the entry, with its title, fields, tags and type; the favorite
mark stays as it is now. The restore overwrites and deletes no version,
so the history keeps growing, the version you replaced stays in it, and other devices show the restored
entry as soon as they hear of the change. A restore counts toward the
[limit](verwaltung.md#grenzen) on versions per entry like any change.
[Earlier passwords](#fruhere-passworter) are kept, and the value the restore replaces is added to them; a secret that
the old version did not have is not added, it stays in the version it was in.
Attached files stay as the entry has them now, and an entry in the trash stays there. Before it writes, the
device asks the server for the version once more and checks it again. If the server now holds another record
under that version than the one you looked at, nothing is written and the history says so.

A secret that someone who has since left the vault could read comes back marked under
[To change](#zum-andern) for that person again, also for a version that the exit itself re-sealed under
the new key, as that version carries the marks of those who read the same values before.

The history needs a connection to the server: without one the menu item is not shown, and neither is it
for entries [shared with you](#mit-mir-geteilt).

## Files { #dateien }

An entry can hold files: the photo of a distribution board, a certificate, a list of ports. They are under
**Files** in the entry. **Add file** opens your device's file picker, on the phone with photos and
camera too; on the computer you can also drop files onto the entry. Each may have up to 25 MiB, all files of
the company together 1 GiB unless your [operator](verwaltung.md#grenzen) set another limit.

Your device encrypts the file, uploads it whole and only then writes it into the entry. So an entry never
names a file that is not there. While it uploads, the entry shows how far it is; you can cancel until it is
being saved in the entry. If the
connection breaks, the file stays in the list with the reason, and trying again goes on
where it stopped. Locking Kennwort or closing the window ends an upload.

- **Looking at a file** works for images (PNG, JPEG, WebP, GIF, shown as a still picture) and plain text, right in
  Kennwort. Everything else, PDF, SVG and HTML included, you can only download: showing them would mean
  letting a file someone else attached run its own content inside Kennwort. What a file is, Kennwort reads from its content, not from its
  name; if the two do not fit, it shows nothing.
- **Downloading** hands you the file only once your device has the whole of it and has checked it. If the server
  changed, swapped or shortened it, Kennwort says so and gives you nothing of it. Characters that hide a
  file's real ending are taken out of its name. A downloaded file lies unencrypted on your device; open it only if you
  trust whoever attached it.
- **Deleting** a file takes it out of the entry on all devices. The server deletes it for good 30 days later.
  Whoever has downloaded it keeps it. Until then the entry lists it under **Earlier files** with the date, and
  every member of the vault can still open it there.
- **Ticking off**: when someone leaves, the files they could read are marked [to change](#zum-andern) like passwords. A
  contract cannot be changed: the check mark in the file's row says that it may stay as it is, for this file
  only.

Whoever may edit the entry may attach and delete files; whoever may read it, also through a
[share](#einen-einzelnen-eintrag-teilen), can open them. The search finds an entry by its files' names, not by
what is in them.

Files need the connection to the server: they are not in the copy for reading
[without a connection](konto.md#ohne-verbindung). [Emergency access](konto.md#notfallzugriff) shows which files an
entry has but cannot open them. The extension and the command line do not show files. A
[handover](handwerk.md) leaves files out and says so.

## Deleting an entry { #einen-eintrag-loschen }

**⋯ → Delete …** in the entry asks for confirmation and then puts it in the **Trash** of its vault.
It disappears from the list, search, “To change” and export, the extension no longer fills it in,
and the CLI no longer finds it. On other devices that are open at the time, this happens immediately.
A message then says what is in the trash. **Undo** in it brings back exactly that, for about twelve seconds;
after that, or once you have locked Kennwort, restore it from the trash.

Below the list of a vault (and below “All entries”), **Trash · N** appears as soon as there is something
in it. With a long list you get there faster through **Trash** in the sidebar or, on a phone, at the end of
the vault choice above the list; both open the trash of all vaults. It holds the deleted entries with their vault and the last day:

- **Restore** brings the entry back, with all its fields, earlier passwords, tags and
  its shares.
- The trash can icon next to it deletes the entry **for good** after a second question: on all
  devices, and the server throws away all versions of the entry and its shares. This cannot be
  undone.

After 30 days in the trash, an entry is deleted for good: the web app or phone app of the next person who
may edit in the vault deletes it on the server when opened. Both the clock of that device and the clock
of the server must say that the 30 days are over, so one wrong clock empties no trash. If the vault gets
a new key meanwhile, the server counts from then on again.

Deleting, restoring and deleting for good is allowed for whoever may edit or manage in the vault.
Whoever only reads sees neither **Delete …** nor the trash, and the server does not accept it from
them. Whoever has seen the password of a deleted entry still knows it: change it at the service
if that matters.

## Moving an entry { #einen-eintrag-verschieben }

**⋯ → Move …** puts an entry into another vault in which you may edit. It
arrives there with everything it has: fields, earlier passwords, tags, favorite, the “To
change” note and, for a passkey, its key. Kennwort re-encrypts it on your device under
the key of the target vault and deletes it in the old vault for good; it is not in the trash
there.

- Shares of the entry and QR labels are no longer valid afterwards: in the new vault it is a new
  entry. Share it again there and print the label again.
- Whoever could read the entry before still knows the password, even if the new vault has fewer
  members. Change it at the service if that matters.
- The earlier versions on the server go with the old entry; the earlier passwords are
  in the entry itself and come along.
- [Files](#dateien) come along: Kennwort opens each one, encrypts it anew for the other vault and uploads it, so
  keep it open until then. The entry leaves the old vault only once all of them are in the new one. If a file cannot be opened,
  the storage is full, the connection breaks, someone changes the entry meanwhile or you cancel, the entry stays where it was with
  all its files, and the dialog says why. With more than ten files, a placeholder with only the entry's title lies in the
  other vault's trash meanwhile. If Kennwort cannot delete it after a move that broke off, the dialog says where to look for it.
  Files deleted before do not come along.

Moving is available as soon as you may edit in at least two vaults. Kennwort first creates the
entry in the new vault and only then deletes it in the old one. If creating it fails, everything stays
as it was. If deleting it in the old vault fails, for example because the server is not answering
at the moment, the dialog names the entries: they are then in both vaults, and Kennwort does not catch up on
the deletion by itself. The same goes if someone changed an entry there at that very moment: compare the two, then
delete the one you no longer need.

If someone else changes the entry in the old vault while you are moving it, that change
is lost with the deletion. An entry with files is checked for that once more after its files are uploaded.
If someone else, or you on another device, deletes the entry there for good or
moves it to another vault at that moment, the dialog names it. Your copy stays in the new vault, as it could
be the only one left: check whether you need it, or have it twice. Files that were not copied by then are
gone with the old entry; the dialog says that too. If the new vault cannot take such an entry at that moment, for example
without a connection, the dialog stays open and offers to try again. Its content may then be nowhere else, so
do not close the dialog or lock Kennwort before it has arrived.

### Several entries at once { #mehrere-eintrage-auf-einmal }

**Select** above the list turns each row into a checkbox. Above the rows it then says how
many are selected, with **Move …** and **Delete …** for all of them together, for example to clean up after an
import. **Select all** takes every entry the list shows, so search first to select only the matches. To select a run of
rows, tick the first one, hold Shift and click the last one, or press Shift and the space bar on it. You can only select what you may change; **Done** ends the selection.
If only some of them get through, the dialog says how many entries are in the trash or which ones were not
moved; a second attempt sends only the remaining ones. After deleting, **Undo** in the message restores all that went to the trash.

## Favorites and tags { #favoriten-und-tags }

The star in the entry makes it a **favorite**; choose **Favorites** in the sidebar or, in narrower windows,
above the list to see only these entries. The favorite belongs to the entry, not to you:
whoever is a member of the vault sees the same favorites, and only someone who may edit
or manage there can mark them. For the others, the star is grayed out. Personal favorites for each person
are not built yet.

**Tags** group entries across vaults, for example “Taxes” or “Site”. You
assign them when editing the entry under **Tags**: enter a name and press Enter or
**Add tag**; the cross on the tag removes it again. In the entry, the tags stand below the
title, and search also finds an entry by its tags. Upper and lower case do not
matter: “Office” and “office” are the same tag.

## Searching { #suchen }

The search above the list (key `/`) finds entries by title, kind (such as “Wi-Fi”),
tags and the content of every field that is not secret: username, website, email, notes,
custom text fields. Upper and lower case and accents do not matter, “buro” finds “Büro” and
“strasse” finds “Straße”. Several words can stand in any order and in different fields: “büro telekom” finds
“Telekom Büro”, and an entry shows only if it has all of them. Titles that contain
your whole search come first. If an open vault or filter has no match but other entries
do, the empty list says how many and leads to them. Kennwort never searches passwords, other secret fields, earlier passwords and keys of
one-time codes; so someone who types in a password does not learn which
entry it is in. The search runs on your device, the server does not see it. Enter or the
down arrow key opens the first match from the search field.

## To change { #zum-andern }

**To change** collects entries whose password is weak or is in more than one entry
that you can see, entries whose secret fields could be read by someone who has left the
vault, and entries that [expire](#ablaufdatum) in at most 30 days or have
expired. The sidebar shows the count. In narrower windows, look for the filter “To change · N”
(without a number as long as there are none). In
the other lists they carry the badge “change”, in this one only those that expire within 7 days or have expired, and the entry says why: “The password is weak
…”, “The same password is used in N entries.” with links to the other entries, “Anna had access until Nov 20, 2026. Change:
Password.” or “Expires in 12 days, on Dec 31, 2026.” As soon as you change the password or extend the
expiry date, the entry disappears from the list.

The note about someone who has left is set by the device that changes the vault key after
they leave ([When someone leaves](tresore.md#wenn-jemand-geht)), and after that by every
device that changes an entry from the time before they left. It is stored encrypted in the entry
itself, all members see it, and it is kept through every other change. Each field
drops out of it as soon as its value changes, a [file](#dateien) also when you tick it off; with the last field, the note disappears.
It names a PIN or a TOTP key just like a password.

Kennwort checks the passwords of logins and Wi-Fi and the passphrase of an SSH key. A
PIN, a security code or an API key is short or set by the service; Kennwort does not check
those, nor custom secret fields.

A password counts as **weak** if

- it is in a list of the 1000 most common passwords, also with digits or symbols before
  or after it and in any capitalization (“Password1!” like “password”), or
- by length and kinds of characters it comes to less than 60 bits, the generator's threshold. Here
  every kind of character that occurs counts (lowercase and uppercase letters, digits, symbols,
  umlauts), and a run of the same character counts only once.

This is a rough estimate. The list comes from English-language data breaches; it does not recognize German words
such as “Passwort” or “Hallo”, names, the German keyboard row “qwertz” or
dates. “Sommer2019” is flagged only because of its length, “Sommer2019!xyz” is not. So a password that does not show up here is not
necessarily strong; the generator makes one that is. Whether a password has appeared in a data
breach is checked, if you want, by the [security overview](sicherheit.md#prufung-gegen-datenlecks).

A password is **reused** if exactly the same one is in at least one other entry, including
one that is shared with you. Your device compares the decrypted entries in memory
every time they change. Neither the passwords nor checksums of them nor the result
go to the server or are stored; another member sees their own list, depending
on which entries they can read.

## Sharing a single entry { #einen-einzelnen-eintrag-teilen }

Sometimes someone in the company needs only one login from a vault, not the whole vault.
Then you choose **Share** in the entry. The dialog shows who the entry is already shared with and
offers all confirmed people of the company who are not members of the vault. You choose a
person, a last day if you want, and **Share**. Whoever may edit or
manage in the vault may share; whoever may only read sees **Share** grayed out.

The person can only read the entry, not change it and not share it further. They also see
later changes, until the last day has passed or you remove the share. They see nothing of the rest of the
vault, not even its name.

**Remove** takes the share back. In doing so, Kennwort re-encrypts the entry with a new
key and saves it as a new version; the key that the person had no longer opens
any later version. Anyone else the entry is shared with gets the
new key automatically. Only then does the share disappear; if the re-encryption
fails, for example because the server cannot be reached, it stays, and you simply remove it
once more. What the person could read before, they still know: change the password if
that should not stay so.

### Shared with me { #mit-mir-geteilt }

What others have shared with you is in the sidebar under **Shared with me** or, in narrower windows,
under the same filter above the list. These entries do not appear under “All entries”; the
entry says who shared it, and **Edit** and **Share** are grayed out. Before
Kennwort shows a shared entry, your device checks that someone from your company with a
certified key shared it with you, that the key fits it and that it is not
older than a version you have already seen. It no longer shows a share that has been
removed. How this is protected and where limits remain is described in the
[security design](sicherheitsdesign.md#p-10-einzelnen-eintrag-teilen).

## Generating passwords and passphrases { #passworter-und-passphrasen-erzeugen }

The **Generator** creates a random password or a passphrase on your device:

- **Password**: 8 to 64 characters from lowercase and uppercase letters, optionally with digits and
  symbols (`!#$%&*+-=?@^_`); at least one character of each chosen kind is included.
  For digits and symbols you set how many occur at least (0 to 9, otherwise
  one); if they do not fit into the length together with one lowercase and one uppercase letter, fewer
  symbols count, then fewer digits. **Avoid ambiguous characters** leaves out `0 O o 1 I i l |`,
  which look alike in many fonts. Every password that meets the requirements is equally
  likely, and the required characters are at random positions. In the result, digits are
  blue and symbols red; what is copied is the plain text.
- **Passphrase**: 3 to 10 words from the word list of the Electronic Frontier Foundation (7776
  English words), separated by a hyphen, period, underscore or space, optionally
  capitalized and with a digit added at the end.

Below the result it says how strong it is, in bits: that is how many yes-or-no questions someone who knows
your settings would have to guess. Below 60 bits counts as weak, from 80 bits as strong; a
password with 20 characters and all kinds has 124 bits, a passphrase of five words 64 bits.
**Generate again** rolls a new one, **Copy** puts the result on the clipboard.

Whether and when Kennwort clears from the clipboard what you copied with a copy button from an
entry or the generator depends on the app and the browser:
[Clipboard and screen protection](handy.md#zwischenablage-und-bildschirmschutz).

Kennwort remembers the settings on this device, never a generated password. In the form
of an entry, **Generate Password** (for SSH keys, **Generate Passphrase**) fills the field
using the settings last chosen for passwords and shows it. Below it you then see the length
and kinds of characters as in the generator; if you change them, Kennwort rolls a new one and remembers the
setting.

## What your device checks { #was-dein-gerat-pruft }

Before Kennwort shows an entry, your device checks that a member with the right to
edit signed it, that it belongs to this vault and this place, and that it is not
older than a version the device already knew. It does not show an entry that does not
fit. That an entry is deleted for good, it also believes only from a member who may edit,
and not from the server: if an entry disappears without such a deletion, your device keeps showing it
as it knew it; if one that was deleted for good turns up again, it does not show it. How this
is protected in detail is described in the
[security design](sicherheitsdesign.md#p-09-eintrage-speichern-und-lesen).

The server receives entries only encrypted: it sees that there is an entry, how large it is, when
it changed and that it was deleted for good, but not the title, the username, the
password or the website, and not whether it is in the trash either. It gives entries and
their changes only to members of the vault, and a shared entry to the person
it is shared with.
