---
title: Vaults
description: >-
  How Kennwort organizes entries in vaults: the personal vault, creating shared vaults, and what
  every device checks before it opens a vault.
---

# Vaults { #tresore }

Every entry is in a vault. A vault has its own key, and only its
members get it: wrapped to their confirmed keys, so that the server never sees it.
The name of a vault is encrypted with this key too; the server only knows its
number and who is a member.

## The personal vault { #der-personliche-tresor }

When you first open Kennwort, it creates the vault **Personal** for you as soon as your keys
are confirmed – once, even if you open several devices at the same time. Only you are in it; nobody else in the company sees what you put there.

## Create a vault { #einen-tresor-anlegen }

**Team → Vaults** (Team is the third item in the navigation; on the desktop also via
**All vaults** in the sidebar) lists on the left all shared vaults you are a member of,
and below them your personal vault (**Just for you**).

With **New vault** you enter a name and choose **Create vault**. Whoever creates a vault
manages it.

## Rename and delete { #umbenennen-und-loschen }

Whoever manages a vault finds both in the **⋯** menu at the top right of the vault:

- **Rename**: The new name appears for all members without them reloading, and is recorded
  in the vault's **History**. Your device signs it in the vault's log, just like the
  name when the vault was created; if the server plays back an earlier name, no device opens the vault
  (see [What your device checks](#was-dein-gerat-pruft)). If a key change is due in the vault,
  renaming only works after it.
- **Delete vault …**: The dialog says how many entries will be deleted and how many people
  will lose access, and asks for the name of the vault. Only when it matches exactly can
  **Delete for good** be chosen. The server then deletes the entries, their shares and all
  keys of the vault, and the company's [audit log](verwaltung.md#protokoll) records who deleted it. For the other
  members the vault disappears as soon as their app has checked the signed deletion,
  also from the copy for working without a connection.

Vaults have **no trash**: a deleted vault cannot be brought back, not even
by the operator of the server. If you only want to get rid of single entries, delete the entries. The
personal vault cannot be deleted.

## Members of a vault { #mitglieder-eines-tresors }

If you select a vault in the list, you see its members on the right, sorted by their role:

- **Manage**: add members, change roles and expiry dates, remove members, and
  create, change and delete entries.
- **Edit**: create, change, delete and copy entries.
- **Read**: view and copy entries.

Whoever manages the vault can do the following right there:

- with **Add person** (on the phone **Add people**), select one or more confirmed
  people of the company, set a role and optionally set an expiry date
  (**Access until**) with **Set expiry**. Accounts that are not confirmed yet are grayed out in the
  selection with a note until their keys have been confirmed under **Team → Members**; your device wraps the
  vault key only to confirmed keys.
- with the **⋯** menu next to a person, change their **Role**, adjust or lift the **expiry**
  and choose **Remove from vault**. The person may have kept what they decrypted
  before; that is why your device changes the vault key right away when removing them (see
  [When someone leaves](#wenn-jemand-geht)).

To the right of the members, **History** shows the signed changes from the vault's
log, together with a short overview of the roles. If a vault is open in the entries, **Access**
next to the search shows how many people see it and leads to exactly this vault in the team; for your
personal vault it says there that only you see it. At the top of the vault, the button with the number of
entries leads to its entries. The back button of the browser returns to where you were.

After a set expiry date, no device opens the vault for the person any more, and the server
no longer gives them the log and the key; the list then says **expired**. A
day that has already passed cannot be chosen. Whoever has expired can request access again through the link to the
vault; granting it then extends their access without an end.

If another device has just changed the vault, Kennwort loads the new state and asks you
to make the change once more.

## When someone leaves { #wenn-jemand-geht }

**Remove from vault** does five things in one go on the manager's device:

1. It saves the entries the person changed last once more, unchanged and under your signature. So
   nothing is lost, even if the connection breaks off in the middle.
2. It signs in the log that the person is out, and right after that a
   **key change**.
3. It creates a new vault key and wraps it for every member who stays, to
   their confirmed keys. If a member has no confirmed keys, Kennwort stops
   and removes nobody instead of silently leaving someone out.
4. It rewrites every entry, encrypted with the new key, which the person never
   gets; the name of the vault too. They cannot read what is written after that.
5. It wraps the [shares of single entries](eintraege.md#einen-einzelnen-eintrag-teilen) anew so that
   they remain valid. Shares that the removed person made themselves end in the process.

Every secret field the person could read is then listed under
[To change](eintraege.md#zum-andern), with their name and the day until which they had access.
Change these passwords at the service in question: a new vault key only protects what is
written after they leave.

If someone leaves the whole company ([Leaving the company](konto.md#austritt-aus-der-firma)), every
manager's device catches up on this by itself as soon as they open Kennwort: it takes the person out of
every vault they manage and changes the key. The same goes for a key change that is still
missing after a removal, and for entries that were not rewritten during the change.

Until the key is changed, the removed person still knows the current one. During that time
all devices show the notice at the top that a key change is due in the vault, and nobody can
create or change anything there. Reading continues to work, even without a connection.

## Request access { #zugriff-anfragen }

If someone sends you the link to a vault you are not a member of, or to its members, Kennwort shows **No
access** and nothing of the vault. With **Request access** your request goes to its
managers: a counter appears next to the vault in the list, and above the members are the open
**Requests** to **Grant** (initially with the role **Read**; the role can then be changed with
**⋯**) or **Decline**. The server never gives you access itself; only a manager's device
wraps the vault key to your confirmed keys. Granting therefore only works
if your keys are already confirmed.

A link to a vault that was deleted says so and leads to all vaults.

## What your device checks { #was-dein-gerat-pruft }

Every vault has a log: who created it, who was added, changed or
removed, each signed by a manager. Your device checks the whole log before
it opens the vault, and remembers how far it reached. If a record is missing, if one was changed
or if the log is shorter than last time, Kennwort shows the notice that the
log is not right and does not open the vault. The same happens if the server delivers a different name
than the one a manager last signed. A vault only counts as deleted
if a manager signed the deletion: if the server calls a vault deleted without
the log proving it, Kennwort shows the same notice instead of forgetting the vault, and
a notification about it then only says that the server reports it. How this is protected in detail is described in the
[Security design](sicherheitsdesign.md#p-06-mitgliedschafts-log).
