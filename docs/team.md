---
title: Team
description: >-
  The Team section in Kennwort: invite members and assign roles as well as manage shared
  vaults – all signed on your device.
---

# Team { #team }

Under **Team** in the sidebar you manage who belongs to the company and who may see what. The
page has two tabs: **Members** and **Vaults**. Your device signs every change; the
server only stores them and cannot secretly give anyone access.

## Members { #mitglieder }

This lists all people in the company with their role (Owner, Admin, Employee).

- **Invite and confirm**: owners and admins invite by link and confirm the new
  person after they have compared their keys. See
  [Invite members](konto.md#mitglieder-einladen).
- **Confirm and change names**: owners and admins. A person's name is signed with their
  keys so that the server cannot give it to another account; all devices of the company
  then show this name. Whoever is invited gets the name from the invitation as soon as you
  confirm them. If someone is marked **Name unconfirmed** (for example accounts that were confirmed before this
  version), so far only the server states the name. Choose
  **Confirm name**: Kennwort shows a code. Compare it with the one the person sees on
  their device under **Show my code**, in person or on the phone, and only then enter
  their name; Kennwort does not take over what the server suggests. For your own account there is
  nothing to compare. You change a signed name with the pencil next to it, your own also under
  **Settings → Account** ([Company name and Your name](konto.md#firmenname-und-dein-name)). As long as a
  name is unconfirmed, this is also shown when sharing, for vault members, for
  emergency access, when recovering under **Add device**, in the question before the role
  Owner and in the notice for invited people about who still has to confirm them.
- **Change role**: owners only. See [Roles](konto.md#rollen).
- **Remove**: whoever leaves the company loses access to all vaults; Kennwort changes
  the keys. See [Leaving the company](konto.md#austritt-aus-der-firma).
- **Company policies**: the time until automatic locking and company recovery. See
  [Administration](verwaltung.md#firmen-richtlinien).

## Vaults { #tresore }

On the left, the tab shows the company's shared vaults with the number of their members (and a
counter for open requests) as well as your personal vault, and on the right the members of the
selected vault, sorted by role. In the sidebar the vaults appear as “Name · number”.
If you open a vault in the entries, the **Access** button next to the search leads straight to
it here, and the button with the number of entries leads back. Whoever manages the vault can
add people with a role – several at once or for a limited time, too –, answer open
access requests, change roles and take people out again. After someone is taken out, Kennwort changes the
vault key and marks what the person could read as “To change”. More under
[Vaults](tresore.md).

## In the demo { #in-der-demo }

The [demo](https://kennwort.app/demo/) shows the company “Weber Haustechnik” with Jonas, Anna, Sandra,
Max, Tim and Lea. There you can add members to vaults, limit their time and remove them; anything that
needs a server reports “Not available in the demo”.
