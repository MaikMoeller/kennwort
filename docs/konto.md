---
title: Account and unlocking
description: >-
  How to create a company in Kennwort, accept an invitation, save the recovery kit, unlock on a new
  device, renew keys, give emergency access, when Kennwort locks itself, how to install it as an
  app and what works without a connection.
---

# Account and unlocking { #konto-und-entsperren }

All keys are created on your device. The server receives entries and vaults only in encrypted form;
among the things it can read are the names of the company and its members
([Privacy](datenschutz.md)). Your passphrase never leaves the device. How this is protected in detail is described in the
[Security design](sicherheitsdesign.md#p-01-konto-anlegen).

## Create a company { #firma-anlegen }

Whoever runs a Kennwort server sets a setup code in its settings
(`KENNWORT_SETUP_CODE`, at least 16 characters). The first owner uses it to create a company:

1. Choose **Create company** and enter the setup code.
2. Fill in **Company name** and **Your name**. This is how all members see the company and you. Your
   device signs both with the company key so that the server cannot change them; it can read
   them. Both can be [changed later](#firmenname-und-dein-name).
3. Choose a passphrase ([rule](#passphrase-andern)). Nobody can reset it, not even the
   operator.
4. Save the recovery kit (below) and confirm.

After that, the empty list shows the owner three **first steps**: create the first entry,
[import](import-export.md) from another password manager and
[invite the team](#mitglieder-einladen). They disappear with the first entry.

An IT service provider uses the same code to create further companies on their server. The code does
not open an existing company: the only way into a company is an invitation.

## Company name and Your name { #firmenname-und-dein-name }

- **Company name**: **Settings → Company → Company name → Change**, only for owners. It appears in the
  sidebar, in the settings and on every new recovery kit. The others' devices show
  the new name as soon as they next unlock Kennwort.
- **Your name**: **Settings → Account → Your name → Change**, for owners and admins. As an
  employee you see your name here; an owner or admin can change it under
  [Members](team.md#mitglieder).

A new company has its name from the start. Its members therefore need the current
browser extension and app right away.

If your company was created before Kennwort asked for the name, it says **Own company** there until an
owner enters a name. Update the browser extension and apps first: older
versions do not accept the company policy with a name as valid and stay with the last
lock time they know.

## Invite members { #mitglieder-einladen }

**Team → Members** lists all accounts of your company with their role. **Confirmed**
means: your device has checked that the company key signed exactly these keys for exactly this account
and this role. Whatever it cannot check is shown as **Waiting for confirmation**
or **Not trustworthy**.

As an owner or admin you invite people here:

1. Enter a name under **Invite someone** and choose **Invite**.
2. Copy the **Invitation link** and send it by a channel you trust. It is valid for seven days
   and only once.
3. Once the person has created their account, they appear in the list with **Confirm**. Your device then
   checks that their keys belong to your invitation; only then does it confirm them. With the
   confirmation it also signs the name from step 1 with their keys; until then it is marked
   **Name unconfirmed** ([Confirm and change names](team.md#mitglieder)).

If you manage shared vaults, Kennwort then asks which of them the person may open, with a role for
each. Nothing is chosen beforehand and you can skip it; later you give access under **Team → Vaults**.
If it does not work for a vault, the page names it.

Whoever created the invitation can confirm. An invitation always makes an employee and
is valid for exactly one account, even if the server later shows a second one for it. You do not compare
a code here: the link carries a secret with which your device checks the person's keys.

As long as nobody has accepted it, the invitation is listed under **Open invitations**, with name, date
and expiry, for all owners and admins. Your own invitations are listed with the name you
typed; for those of others only the server states it, so they are marked **Name unconfirmed**. **Take back** makes the link invalid at once, even if
someone already has it. **Copy link** exists only on the device that sent the invitation, and only until it
locks or reloads the page: the server does not know the link. If it is missing, take the invitation back
and invite again.

## Roles { #rollen }

There are three roles: **Owner**, **Admin** and **Employee**. Owners and admins invite and
confirm; only owners assign roles. As an owner you choose another role for a confirmed member in the
member list; you do not change your own, so the company always keeps
an owner. Before someone becomes **Owner**, Kennwort asks you to confirm: an owner may do everything, including
removing you. Whoever becomes an owner or admin receives the company key encrypted to their
account; their device accepts it the next time they open the members, if it matches the company.

!!! note "Turning an admin back into an employee"
    Kennwort then deletes the company key on the server for this account. A copy that their
    device already has stays there; that is why your device creates a new company key right away
    (see [New company key](#neuer-firmenschlussel)).

## Leaving the company { #austritt-aus-der-firma }

When someone leaves the company, an owner (for employees also an admin) goes to **Team
→ Members**, chooses **Remove … from the company** next to the person and confirms. Owners can remove anyone
but themselves, admins only employees. The server blocks the account at once: all
its devices are signed out, and it can no longer reach anything, not even with a session it
still has. Invitation links it sent that nobody has accepted yet are no longer
valid. In the member list it stays as **Left**, because its signatures
in the vaults must remain verifiable.

After that, a manager's device takes it out of the vaults, with a new vault key and
marked passwords (see [When someone leaves](tresore.md#wenn-jemand-geht)): at once the device
on which you removed the person, for the vaults you manage, and for all other vaults the
device of their manager, as soon as they open Kennwort.

**Exit report** next to a person who has left shows what they could read: for each vault their
role, since when and until when they were a member, and every entry they could read, with the
names of its secret fields. Your device compiles the report from the logs and entries
it can decrypt; vaults you are not a member of are missing from it. The
server never sees the report.

!!! warning "If the company key does not match"
    If, instead of the members, Kennwort shows the notice that the company key does not match your
    account, the server has delivered a different key than the one your device knows from creating the company or
    from the invitation link. Kennwort then trusts no member. Talk to whoever runs the
    server.

If you want to delete your own account, see [Privacy](datenschutz.md#konto-loschen).

## New company key { #neuer-firmenschlussel }

Whoever leaves as an owner or admin, or becomes an employee, still has the old company key. That is why
the device of the owner who removes or demotes them creates a new one at once, uses it to confirm
everyone who stays anew, and signs the company policy anew. By hand this works under
**Team → Members → Company key** (expands when clicked) with
**Create a new company key**, for example if an owner's
recovery kit has fallen into the wrong hands.

Under **Company key** every member sees the comparison code of the key their account
knows: 60 digits in twelve groups. After a change, Kennwort shows everyone else on the
**Members** page the notice **New company key** with the code of the new one. Compare it with the
code an owner sees on their device under **Company key**, best in person or on the phone, and only
then choose **Code matches, take it**. Until then Kennwort shows no members and opens no
vault. That is intentional: someone who has left can sign a change too; only the owner's
code shows the real one. After that, all devices of your account know the new key.

Whoever has left is then listed with **Old company key**: what they signed in the vaults before the
change remains verifiable, but with the old key they can no longer confirm anything
new. Kennwort never accepts a second change from the old key; if the server shows
one, the page reports an attack. The details are in the
[Security design](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate).

## Accept an invitation { #einladung-annehmen }

An owner or admin sends you an invitation link. It is valid for seven days and only once. Open
it, choose a passphrase and save your recovery kit. You do not enter your name yourself:
whoever invited you provided it, and it is signed once that person confirms you. The part of the link after `#` never reaches the
server. It contains the fingerprint of the company key, by which your device recognizes the company,
and a secret with which your device binds your keys to this invitation. It also says who invites you
and to which company, and the page shows both. This is only what the link says: whoever makes a
link can write any name into it. So only accept an invitation you expect, from a channel you trust. If
the company later turns out to have another name than in the link, the page says so above your kit;
ask whoever invited you before you save anything. Only when the
inviter's device has checked this binding does it confirm your keys for the company; a
key slipped in by the server lacks it.

Until then, a notice above your list says who still has to confirm you: by name, if the
member list has one for the person (with “Name unconfirmed” as long as only the server states
it), otherwise “Whoever invited you”. During that time you cannot
create entries, not even your own: your personal vault is only created with the confirmation.
The notice disappears by itself as soon as you are confirmed; you do not have to reload anything.

## The recovery kit { #das-recovery-kit }

After the account is created, Kennwort shows the name of the company and three items once:

| Item | What for |
| --- | --- |
| Account ID | tells a new device and the server which account is yours |
| Secret Key, starts with `K1-` | signs in a new device together with the passphrase; without it a guessed passphrase is of no use |
| Recovery Key, starts with `R1-` | opens your account if you forget the passphrase |

The Secret Key belongs to your account, not to a single device: all your devices have
the same one. Each remembers it when you first sign in, so you only have to enter it on a new one.

**Print** opens your browser's print dialog and puts only the sheet on paper, one A4 page.
**Save as PDF** stores the same sheet as a file. Both carry the company name, all three items
with their explanation, the address of the server and a QR code. The sheet is created on your device; none
of it goes to the server. The phone app does not have **Print**.

!!! warning "Whoever has the sheet can get into your account"
    The account ID and Recovery Key are enough for that, even without your passphrase. Put the sheet in
    a locked place and delete a PDF you saved only for printing.

The font in the PDF knows the letters of Western European languages. It prints most other Latin letters
without their diacritics, so “Şahin Bau” becomes “Sahin Bau”; other scripts such as Cyrillic appear as “?”.
On the page the name is shown exactly as it was entered. After an invitation or the first
sign-in with the identity provider, the company name is missing as long as Kennwort could not check it.

Keep the sheet safe and confirm that you have done so. Only then can you continue.

If Kennwort locks before that, the sheet disappears from the screen and is not shown again. Unlock with your
passphrase and get a new one under [**Settings → Renew keys**](#schlussel-erneuern); an owner or admin then
confirms your new keys. After an invitation this works only once you have been confirmed. If the sheet warns that
this device could not remember your account, save it at once: after locking, only the sheet lets you back in.

On a new device, the QR code opens your server's unlock page and fills in the account ID and
Secret Key; you enter the passphrase yourself. The Recovery Key is not in the code, so a photo
of it does not open your account.

## Unlock { #entsperren }

Your device remembers the account ID and Secret Key, never the passphrase. To unlock, the passphrase is
therefore enough. On a new device you choose **Sign in with the recovery kit**, for an account other than the
remembered one **Another account**. Then you enter the account ID, Secret Key and passphrase, or you scan the QR
code on the recovery kit.

A device remembers one account. If you open another one, it forgets the previous one: to get back into that
account on this device, you need **its recovery kit**, because the passphrase alone is not enough any more. **Back to the
remembered account** changes nothing. If the device cannot remember the account you opened, because its storage is
full, Kennwort says so and goes on remembering the previous one.

If something is wrong, the message only names what you entered. If a known device says the passphrase is
wrong although it is right, your keys were probably [renewed](#schlussel-erneuern) on another
device. In that case, scan the QR code on the new recovery kit with this device.
Without a camera, open your server's address followed by `/pair` and connect it with another device.

### Unlock with a passkey { #mit-passkey-entsperren }

Instead of the passphrase, a passkey can unlock your account, for example with the fingerprint or
face recognition of your laptop or phone.

1. Unlock Kennwort and open **Settings → Unlock with a passkey**.
2. Choose **Set up a passkey to unlock** and confirm in your browser's dialog.
3. From now on the lock screen on this device shows **Unlock with passkey**. Passphrase and
   Secret Key continue to work, for example when you do not have the passkey at hand.

For this, the passkey must support the PRF extension. Current versions of Chrome,
Edge, Safari and Firefox can do this with most passkeys, but not every browser and not every
security key can. If it is missing, Kennwort says so and sets up nothing. A passkey that the
Kennwort extension offers to save for you cannot do this; choose the browser or the
device in the dialog.

Under **Settings → Unlock with a passkey** you see every passkey that unlocks your account
and remove it with **Remove**. The server never receives anything with which it could open your
account: only your account key, encrypted with the passkey. If you renew your keys,
all passkeys are removed; set them up again afterwards.

## Connect a new device { #neues-gerat-verbinden }

Without typing out the account ID and Secret Key: on the new device, choose **Connect with another
device**. It shows a QR code, below it the same link and a
**Device code** of twelve characters.

1. On a device on which Kennwort is unlocked, open **Settings → Add device** and choose **Scan QR
   code**, or paste the link. Without a camera there, give the dialog a photo of the code. The camera app of that device also works if the new device shows the
   code in the browser, not in the mobile app.
2. There, type in the device code that the new device shows, and your passphrase. Upper
   and lower case and spaces make no difference. Then choose **Connect**.
3. Both devices now show a second code of six digits. Only if it is the same: **Code matches** on the
   new device, **Code matches – add device** on the unlocked one.
4. The new device is unlocked and knows your account; later it unlocks with your passphrase.

!!! warning "Only a device that is in front of you"
    The new device gets your whole account with all vaults. Connect only a device that you
    are holding yourself. If someone sends you a link to connect or a device code,
    for example by email or chat, cancel: no colleague and no support team needs that. If a browser shows the code,
    its address bar must show your own server. That is why
    one click is not enough, and why Kennwort asks for the device code and passphrase before it
    sends anything.

The link contains a secret that the server never sees; without it, the server cannot slip the new device a
false account. A connection is valid for ten minutes.

## Devices { #gerate }

**Settings → Signed-in devices** lists all devices on which you are signed in, with
browser, system and when they were last active; your current one is marked **This device**.

- When a device signs in that your account did not know yet, you get a
  [notification](mitteilungen.md), once per device. If you do not know it, sign it out here and
  [renew your keys](#schlussel-erneuern): whoever was able to sign in knows your passphrase
  and your Secret Key, or your recovery kit. A device that you sign out from another one
  counts as unknown again afterwards: if it signs in once more, you are told again. Do not
  rely on that alone; only renewing the keys locks a stranger's device out completely.
  For seven days, only a device that your account already knew before can mark the notification as read or
  delete it, not the new one itself.
- **Sign out** ends the session of another device, such as a lost phone. It then gets
  nothing more from the server until it signs in again – and for that it needs your passphrase.
- **Sign out this device** locks Kennwort and makes the device forget the account ID and Secret Key.
  After that it shows the welcome page again; to unlock you need the recovery kit or another
  device. If you renewed your keys and have not saved the new sheet yet, Kennwort asks first: without it you may
  no longer get into your account.

## Change the passphrase { #passphrase-andern }

If someone watched you type, or you want a new one: **Settings → Account →
Change passphrase**. Enter the current passphrase and the new one twice. This only works with a
connection to the server and in your own company: if another company of your account is open,
switch back first. If the connection drops before the server has answered, Kennwort says
that it is uncertain which passphrase applies: try the new one first the next time you unlock.

For every new passphrase, also when creating the account and after “Forgot your passphrase”, these rules apply:

- at least four different words with at least three characters each, or at least 16 characters;
  “a b c d” is not enough,
- no common password, not even repeated, strung together or extended with digits
  (“password password …”, “correct horse battery staple”),
- no repetition of one piece, not even of characters like “!!!!…”, and no run from the
  keyboard, the alphabet or digits (“qwertyuiopasdfgh”, “1234567890123456”).

The check runs on your device; the passphrase goes nowhere.

What stays and what changes:

- **Secret Key, recovery kit and passkeys stay** as they are. You do not need a new sheet.
- **The old passphrase no longer signs in.** Your other devices stay connected and
  ask for the new passphrase the next time you unlock.
- The change is recorded with your account and the time in the company's [audit log](verwaltung.md#protokoll).

!!! warning "What the new passphrase cannot do"
    Another device that has had no connection since the change still opens its
    [offline copy](#ohne-verbindung) with the old passphrase until it unlocks with a connection
    again. Whoever knows the old passphrase and gets hold of such a device reads the
    data as of that time. Signing out under **Signed-in devices** only ends the device's session,
    its copy remains: if you no longer have the device and someone knows the old passphrase,
    [renew the keys](#schlussel-erneuern).

If the server later delivers the replaced state again so that the old passphrase opens once
more, every device that already knows of the change notices and stays locked: the message
says that the passphrase was replaced. Unlock with the new one and tell the operator. How this is protected is described in the
[Security design](sicherheitsdesign.md#p-03-entsperren).

## Forgot your passphrase { #passphrase-vergessen }

On the unlock page, **Forgot your passphrase?** leads to the Recovery Key: enter the account ID (already
filled in on a known device) and the Recovery Key from the recovery kit, and choose a new
passphrase. Kennwort then shows a new recovery kit; nobody can sign in any more with the old Recovery Key and the
old passphrase. Print the new one again or save it as a PDF and keep it
safe.

Keep the old sheet until Kennwort has confirmed the new one. If the connection drops at that moment, the app
asks the server. If the server does not show the new sheet's keys, the change may still be on its way: the app
leaves the new sheet on the screen and says that it is open which one counts. Save it and keep **all** sheets
until you are back in your account. Once you are connected, try the new passphrase first, on a new device with
the details from the new sheet. If that works, the new sheet counts. Otherwise choose **Try again**, or later
**Forgot your passphrase?**: take the Recovery Key from the older sheet first, and if it is wrong, the one from
the newer sheet. Each try makes another sheet. Once you are in, only the last confirmed one counts, and you can
destroy the others.

If the server later delivers the state with the forgotten passphrase again, every device that already
knows of the new one stays locked, as after [changing the passphrase](#passphrase-andern). It is best to
reset the passphrase on the device you last unlocked with it and with a connection, and not with a
passkey since: its [offline copy](#ohne-verbindung) holds the state that applied until then, even if
the server delivers a wrong one during the reset ([Security design](sicherheitsdesign.md#p-12-recovery-kit)).

!!! warning "If the sheet has fallen into the wrong hands"
    The new Recovery Key blocks signing in with the old one. But whoever obtained a copy of your account's
    encrypted data earlier can still open it with the old Recovery Key.
    Only [renewing all keys](#schlussel-erneuern) protects against that.

On your known device the Secret Key stays the same, so your other devices continue to unlock with
the new passphrase. On an unfamiliar device you get a new Secret Key; your
other devices then need it together with the new passphrase. The same applies on a known
device if you have [renewed all keys](#schlussel-erneuern) elsewhere in the meantime and it does not
know for sure whether it already has the new Secret Key: the old one is on the sheet that was in the wrong hands.

## Renew keys { #schlussel-erneuern }

If your recovery kit has fallen into the wrong hands, renew all keys of your account under **Settings → Renew
keys**. After that, the old sheet, your old Recovery Key and
everything someone copied with them no longer open anything that is written from now on.

As long as nobody in the company has confirmed you, you cannot renew your keys.

1. Enter your passphrase once more and choose **Renew keys now**. The passphrase
   stays; you get a new Secret Key, a new Recovery Key and new keys.
2. Kennwort shows your new recovery kit. Print it or save it as a PDF and keep it safe; you can
   destroy the old one.
3. Above it is a **comparison code** of 60 digits. Show it to an owner or admin, best
   in person or on the phone. They find you under **Members** with **Check new keys**,
   compare the code and choose **Code matches** only if every digit is the same. If you
   are an owner or admin yourself, Kennwort confirms your new keys itself right away.
4. Until then you can still read your vaults, but nobody changes anything there: a notice at the top says
   that someone has new keys. After that, every vault you are in gets a new key
   by itself, and everything is as before.

What else happens:

- Your other devices are signed out. Connect them again with **Connect with another
  device** or with the new recovery kit; the old Secret Key no longer fits. Passkeys
  registered to your account are deleted too, including those for unlocking: whoever had the old sheet
  could have created one of their own.
- Shares of single entries and emergency access that you gave are no longer valid; give them
  again. Otherwise whoever has your old keys from the old sheet could forge some in your name.
  Shares and emergency access given to you end as well; the others give them to you again.
- If Kennwort locks or the connection breaks before the new sheet is on screen, unlock on this device with your
  passphrase as usual: it finds out which keys count. **Renew keys** then says that you do not have the new sheet
  yet: renew the keys once more.
- Until you confirm that you saved the new sheet, this device also keeps your new Secret Key when someone opens
  another account on it. To get back in, choose **Another account** on this device and enter your account
  ID, the Secret Key from the **old** sheet and your passphrase; keep the old sheet until then. On any other device
  the old sheet opens nothing any more.
- If company recovery is on, your device deposits your new access again right away.
- If you are an owner or admin, the old sheet also had access to the company key and, for an
  owner, to the key for company recovery. Create that one anew under **Members** with
  **Make a new key for it**.

How this is protected is described in the [Security design](sicherheitsdesign.md#p-12-recovery-kit).

## Company recovery { #firmen-recovery }

If you have lost your passphrase, recovery kit and devices all at once, an owner of your company brings you
back – if the company has switched on company recovery.

**Switching on (owners).** Under **Team → Members → Company recovery** an
owner switches it on with **Switch company recovery on**. Their device creates a separate
key for it, gives it in encrypted form to every owner and names it in the signed
company policies. **Switch company recovery off** deletes the key and all deposits on the
server.

**Depositing (everyone).** If it is on, every device, when unlocking, deposits the key of your
account encrypted to the key for company recovery, and only to the one that the signed policies
name. **Company recovery** then says **Your access is deposited.** If Kennwort reports there that
the server delivers a different key, nothing was deposited: tell an owner.

**Recovering.**

1. On a new device, choose **Lost everything? Recover through your company**. It shows a
   QR code, below it a link and a **Device code** of twelve characters.
2. An owner scans the QR code or pastes the link on their unlocked device under
   **Settings → Add device**, chooses “Recover *name*” under **Device for**,
   types in the device code from your device and their own passphrase, and chooses
   **Connect**. The device gets your whole account: the owner does
   this only if you show them the device or code yourself, never in response to a message.
3. Both devices now show a second code of six digits. Compare it – best
   side by side or on the phone. Only if it is the same: **Code matches** on your device, and on the owner's
   **Code matches – restore access**.
4. Choose a new passphrase. You get a new Secret Key and a new recovery kit;
   save it as you did when creating the account.

Your device checks that it really gets your account: confirmed by the company key and
with exactly the state the owner saw. It rejects an access that the server packed
itself. Every recovery is recorded, signed, in the [audit log](verwaltung.md#protokoll).

**When an owner leaves.** They had the key for company recovery. If an owner removes another
owner or takes the role from them, Kennwort creates a new one at once, and everyone
deposits anew the next time they unlock. By hand this works with **Make a new key for
it**. What the leaving owner could already open is only protected by [new keys for your account](#schlussel-erneuern).

## Emergency access { #notfallzugriff }

If something happens to you, a person you trust from the company can reach
your entries after a waiting time, similar to emergency access in Bitwarden. Under **Settings →
Emergency access**:

1. Choose a **Person** under **Give emergency access**. Only members who are
   **Confirmed** are offered.
2. Choose the **Scope**: **View** for selected vaults or **Full access** for the whole
   account, including your personal vault.
3. Choose a **Waiting time** between one day and 30 days, and then **Give emergency access**.

Your device encrypts the keys for exactly this person and signs the grant; the
server cannot open the keys or slip in its own.

**When the person makes a request**, you see it under **Given by you** and as a notice at the top of every
page, with the day on which the waiting time ends. Until then you can **Object**: this
request then stays blocked, and the person has to request again, with a new waiting time. With **Release
now** you release the access at once. **Revoke emergency access** ends the grant.
If you change the grant (or your device renews it after a key change), a
pending request ends; the person then requests again.

**Whoever has emergency access** sees it under **For you** and chooses **Request access** in an emergency.
After the waiting time, or as soon as the grantor releases it, **Open** opens the vaults for reading. Before that, your
device checks that the grantor signed exactly this, that your request was not
objected to and that every key matches the log of its vault; every opening is recorded
in the company's [audit log](verwaltung.md#protokoll).

!!! note "What you should know"
    - The server counts the waiting time. A lying server could shorten it, but only for the
      person you chose yourself.
    - View applies to the keys the vaults have at the moment. After a key change,
      your device renews the emergency access by itself the next time it opens. If a vault was deleted,
      the renewed access covers the ones that remain. If your device cannot open one of the vaults,
      the access stays as it is and the page says so: the person then cannot read what was saved since the key
      change. If you are no longer in that vault, give the emergency access again.
    - Full access gives the person the key of your account. If you take it back after they have
      already opened it, only a new account key helps.
    - If you or the person leave the company, the emergency access ends.

## Lock automatically { #automatisch-sperren }

Kennwort locks itself after ten minutes without a key press or click, and at once with **Lock**: on the
desktop at the bottom of the left bar (or Ctrl+L), on the phone with the lock at the top right of every
page. An owner sets the time for the whole company under
**Team → Members → Company policies**, between one and sixty minutes; it applies
on all devices of all members. The policy is signed with the company key, so the
server cannot change it. When locking, Kennwort deletes the keys from memory. A change you saved just
before has two seconds left to reach the server; what takes longer may be lost. For a change made in
the editor, Kennwort says so after you unlock, unless the page was reloaded in between.
After unlocking you are back on the same page. Reloading the page locks too, because the
keys are only in memory.

## Install as an app { #als-app-installieren }

Kennwort can be installed from the browser like an app and then starts in its own
window, on the phone from the home screen:

- **Chrome and Edge on a computer**: the **Install app** icon on the right of the address bar.
- **Android**: **Add to Home screen** or **Install app** in the browser menu.
- **iPhone and iPad**: **Share → Add to Home Screen** in Safari.

Kennwort accepts a new version only if it is signed by the Kennwort project and every file
matches the signed one exactly. If your server delivers something else, the previous version stays
active. When a checked new version is ready, Kennwort shows **A new version is ready** with
**Reload**; until then the previous one keeps running. What this protects and what it does not is described in the
[Security design](sicherheitsdesign.md#signierte-releases-der-pwa).

## Without a connection { #ohne-verbindung }

On every device on which you have unlocked, Kennwort keeps an encrypted copy of your account
and your vaults. If the server cannot be reached – in a basement without reception, on a plane, during an
outage – you still unlock with your passphrase and read your entries. Kennwort then
shows **Offline – read only** at the bottom with the time of the last sync. Creating, editing, deleting,
favorites, sharing and the history of an entry only work again with a connection; as soon as the server answers, Kennwort
syncs by itself and the notice disappears. The notice appears as soon as the server does not
answer; if your browser reports that the connection is gone, Kennwort checks right away. A form that is open at the time keeps
your input and only saves again with a connection.

- Entries and vaults are in the copy only in encrypted form, your passphrase never is. The
  names of the company and its members are readable.
  Whoever has your device still needs the passphrase.
- It shows the state of the last sync: what someone has changed since then you only see
  with a connection again.
- **Lock** leaves the copy in place so that you can unlock without a connection. **Sign out this
  device** under **Settings → Signed-in devices** deletes it.
- On a device on which you have never unlocked with a connection there is no copy; there
  Kennwort says that the server cannot be reached.

How the copy protects against a server that wants to slip you an old state is described in the
[Security design](sicherheitsdesign.md#p-22-offline-kopie).
