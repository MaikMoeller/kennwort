---
title: Browser extension
description: >-
  Kennwort's browser extension for Chrome, Edge, Firefox (including Android) and Safari: connecting and unlocking, matches
  for the page, search, favorites and generator in the popup, filling in through the inline menu, filling in and
  copying one-time codes, keyboard shortcuts, saving new and changed logins, warning about phishing, creating passkeys for websites and signing in with them,
  where it keeps unlocked keys and how to load it unpacked for development.
---

# Browser extension { #browser-extension }

The extension brings Kennwort into the browser: finding logins for the page, filling them in on a click,
saving new logins, warning about phishing and holding passkeys for websites. Its interface is the same as the web app's
(`packages/ui`), with the same texts in German and English.

!!! info "What already works"
    The popup unlocks, shows the entries for the open page, searches, filters favorites, copies
    username, password and one-time code and generates passwords. The inline menu under a
    login field fills in on a click or Enter, including the one-time code in the second step of a
    sign-in. A keyboard shortcut opens the popup. After you sign in, the extension offers to save a new login
    or to update a changed password. If you type a saved password on a page other
    than the one it is saved for, it warns you. If a website wants to create a
    passkey or sign you in with one, Kennwort offers to save or use it.

## Browsers { #browser }

| Browser | Build | Note |
| --- | --- | --- |
| Chrome, Edge | `apps/extension/dist/chrome` | Manifest V3 with a service worker |
| Firefox (140 or later) | `apps/extension/dist/firefox` | Manifest V3 with a background script and a fixed extension ID |
| Firefox for Android (142 or later) | `apps/extension/dist/firefox` | the same build; `gecko_android` offers it on Android |
| Safari on macOS and iOS (18 or later) | `apps/extension/dist/safari` | Manifest V3 with a service worker; the folder from which Xcode makes the app (below) |

The minimum versions are the first ones that can do everything the extension needs: Firefox 140
(the current ESR) is the first version to read the data collection declarations that addons.mozilla.org
requires, Firefox for Android only from 142; Safari 18 is the first version to run a script in the context
of the page, which the passkeys need.

### What differs between browsers { #was-je-browser-anders-ist }

| | Chrome, Edge | Firefox | Firefox for Android | Safari |
| --- | --- | --- | --- | --- |
| Popup: unlock, matches, search, copy, generator | yes | yes | yes | yes |
| Inline menu shows entries | yes | yes | yes | yes |
| Inline menu fills in | yes | no, points to copying | no, points to copying | no, points to copying |
| One-time code: show and copy in the popup | yes | yes | yes | yes |
| One-time code: fill in and copy in the inline menu | yes | no, the menu only shows it | no, the menu only shows it | no, the menu only shows it |
| Keyboard shortcut for the popup | yes | yes | no, Firefox for Android has none | yes; can be changed only from Safari 26 |
| Save logins, sign with passkeys | yes | no, points to the web app or another device | no | no |
| Phishing warning | yes | yes, stays until you leave the page | yes, stays until you leave the page | yes, stays until you leave the page |
| Address of the menu and bar pages | changes per browser session | random per profile | random per profile | changes on every start |

Filling in, saving and signing need the browser's confirmation that the menu or bar is
really visible (IntersectionObserver v2). Only Chromium has it; Firefox and Safari
do not. There the extension shows what it has, but writes nothing into a page and
signs nothing, instead of doing so without this protection against clickjacking. The reasons are in the
[security design](sicherheitsdesign.md#p-17-ausfullen).

Firefox for Android and Safari on iOS have no browser windows for extensions. There the popup takes
the page over which you open it as the active tab; **Open to unlock** in the inline menu
opens the popup in a tab of its own where the browser cannot place it over the page.

## Permissions { #berechtigungen }

| Permission | What for |
| --- | --- |
| `storage` | `chrome.storage.session` for the unlocked keys and `chrome.storage.local` only for the encrypted account state (below); the remembered account in IndexedDB needs no permission |
| `alarms` | automatic locking, even when the popup is closed |
| `activeTab` | the address of the tab over which you open the popup – only after you click the icon and only for that tab |
| `webNavigation` | the frames of a tab and their addresses, so that when filling in, the extension itself checks which frame a password goes into (below) |
| Content script on all `http` and `https` pages | the inline menu under login fields, the offer to save after signing in, the phishing warning and the passkeys (for these also a small script in the context of the page itself, before the page's scripts); when you install it, the browser calls this “read and change all your data on all websites” |

Its pages run under a strict Content Security Policy: only code that is in the
extension itself runs, nothing from the network. Websites may load only two pages of the extension:
the one for the inline menu and the one for the bar in which saving and the phishing warning appear.

## Connecting and unlocking { #verbinden-und-entsperren }

When you open it for the first time, the popup asks for your company's **Server** (the address of the web app), your
**Account ID** and your **Secret Key** – all three are on your recovery kit
– and for your
**Passphrase**. Unlocking works exactly as in the web app: the extension signs in with the
sign-in key derived from the passphrase and the Secret Key, loads the encrypted data and opens it on the device
(see [Security design](sicherheitsdesign.md#p-03-entsperren)). The passphrase never leaves the
device and is not stored anywhere. Above **Connect and unlock**, the popup says what goes to your server;
the details are under [Privacy](datenschutz.md#browser-erweiterung).

In the device list the extension appears with browser and system, such as “Chrome · Linux · Extension”.
In Firefox it is just “Extension” unless you allow technical data when installing or later in
`about:addons`; a change applies from the next sign-in, and everything works the same without it.

The server must be reachable over HTTPS; only `localhost` also works without it, for development. It
answers requests from the extension with CORS headers, only for its origin
(`chrome-extension://…`, `moz-extension://…`), only for `/api` and for signing in with the
sign-in key, and without cookies: every request carries its session token itself.

The extension remembers the server, account ID and Secret Key on this device, like the web app: after
a restart of the browser, it asks only for the passphrase. The price: whoever has your device needs
only your passphrase to get into the account ([below](#festplatte)). With **Another account** it
forgets all three immediately; if the browser does not let them be deleted, it says so. If the browser gives the extension no database, as in some private windows, it remembers them
only until the browser closes.

If your keys were [renewed](konto.md#schlussel-erneuern) on another device or your account was recovered,
the remembered Secret Key is an old one, and the right passphrase is refused. The popup says that this
can be the reason and offers **Enter the Secret Key again**: server and account ID are filled in, the new Secret Key is
on your new recovery kit.

Unlocking with a passkey is so far available only in the web app ([Account and unlocking](konto.md)); in the extension, the passphrase is the way.

## The popup { #das-popup }

- **For &lt;host&gt;**: the entries whose website matches the host of the open page exactly. Exactly means:
  `portal.weber-haustechnik.test` matches an entry for `portal.weber-haustechnik.test`, but
  not `weber-haustechnik.test`, `www.portal.weber-haustechnik.test` or a similar-looking
  domain. Scheme, port, path and upper and lower case do not matter. The extension reads the host
  with `tldts` against the Public Suffix List, as when filling in: a public
  suffix such as `co.uk` or `github.io` never counts as a website.
- With a mouse, the cursor is in the search as soon as the popup opens, and in the passphrase while it is
  locked, so you can type at once.
- **Search** across title, kind, tags and all fields that are not secret, as in the web app, with several words in any order; it never searches passwords,
  earlier passwords and TOTP keys.
- **All** or **Favorites**.
- **Copy**: username and password each with a button of their own. The password never appears in
  plaintext in the popup. After 30 seconds the popup clears the clipboard if it is still open
  then; if it closes before that, the copy stays there
  ([Clipboard](handy.md#zwischenablage-und-bildschirmschutz)). Filling in happens in the inline menu
  (below), not in the popup.
- **One-time code**: if an entry has a key for one-time codes, a third button (clock) copies
  the code of that moment. Under **For &lt;host&gt;** the code is also shown, in two groups as in
  the web app, with the time it is still valid (“25 s left”). The popup never shows the key
  itself. The code is calculated on the device, with the same code as in the web app and the CLI
  (RFC 6238).
- **Generator** at the bottom, the same as in the web app; the extension does not remember its
  settings.
- **Lock** at the top right; the footer states the lock time and links to the web app.
- **Settings** (gear at the top right, next to the lock): **Copy the one-time code after filling
  in** and the keyboard shortcut (both below).

### Keyboard shortcut { #tastenkurzel }

**Ctrl+Shift+Y** opens the popup, on a Mac **Command+Shift+Y**, on Linux
**Ctrl+Shift+U** (there Firefox opens the downloads with Ctrl+Shift+Y). The shortcut only opens the popup: filling
in still happens only when you choose an entry in the inline menu. If another extension already uses
the keys, the browser does not assign the shortcut; the popup shows which one applies under
**Settings**. You can change it in the browser:

- **Chrome, Edge**: `chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`).
- **Firefox**: `about:addons`, gear, **Manage Extension Shortcuts**.
- **Safari** (macOS, Safari 26 or later): **Settings → Extensions**. Older versions of Safari
  and Safari on iOS take the suggested shortcut, and it cannot be changed there; Firefox
  for Android has no keyboard shortcuts.

The popup loads what it shows with the same code as the web app (`packages/client`): every log is
checked against the remembered company key, every entry against its log. The popup does not yet show entries that someone
has shared with you individually (“Shared with me”).

## Inline menu and filling in { #inline-menu-und-ausfullen }

When you click a field for a username or password, the extension places a small menu below it:
the logo and the host of the page at the top, below them the entries whose website matches this host
exactly (the same rule as in the popup), the keys at the bottom. A click on an entry, or ↓ in the field,
then ↑↓ and Enter, fills in the username and password; Esc or a click elsewhere closes the menu.
If Kennwort is locked, the menu offers **Open to unlock** and opens the popup; after that
it shows the entries by itself.

### One-time codes { #einmalcodes }

Many sign-ins ask for a one-time code in a second step. If the entry has a
key for it ([Entries](eintraege.md)), the extension helps in both steps:

- **In the menu under username or password**, the entry's code is shown below it with the time
  it is still valid, and **Copy** next to it.
- **In the field for the code**, the menu opens as it does under a password field and offers only the
  page's entries that have a one-time code. A click or Enter fills in the code.
  Only a field that the page itself marks as such counts as the field for the code
  (`autocomplete="one-time-code"`); the extension does not guess from names or placeholders. A code
  that the page spreads over several fields with one digit each is not filled in yet: there,
  **Copy** helps.
- **Copy the one-time code after filling in** (popup, **Settings**, off by default): when you fill in
  a login with a one-time code, the code is on the clipboard afterwards, for pages whose
  code field the extension does not recognize. It is copied only once the page has accepted the
  login, never after a refused fill. The setting applies until you close the browser
  (below, “Where the keys are kept”).

The code is treated like the password: everything under “What the extension ensures here” applies
to it just the same. It leaves the menu only after your click or Enter, goes only to the exact
host and never into a third-party frame, and it travels alone: a code is never sent along with the username and
password, and into a field for the code the extension never writes
anything other than a code. **Copy** in the menu, too, counts only when the menu is visible and not
covered. The extension does not take a code copied in the menu back off the
clipboard: the menu closes before that, and the code is only valid briefly anyway. The popup
treats it like any copied secret. If a page forbids itself and its frames the clipboard
(`Permissions-Policy: clipboard-write=()`), the menu copies anyway, through the selection in a
field of its own.

What the extension ensures here:

- **Only on your click**: nothing is filled in when a page loads, and a click or
  key press faked by a script of the page does not count.
- **Only on the exact host**: a page such as `portal-weber-haustechnik.test` gets no
  matches for `portal.weber-haustechnik.test` and nothing filled in. Right before filling in, the
  extension checks the address once more; a password saved for `https` never goes into a
  page that arrives over `http`.
- **Never into third-party frames**: a login form in an iframe of another website, such as an ad
  or an embedded third-party form, gets no menu and no data, not even on a
  matching page. Only the page itself or a frame of the same origin is filled in.
- **The page cannot look inside**: the menu is a page of the extension in a closed
  shadow DOM; the website can neither read the entries nor embed the menu itself.
- **No covered menu**: if something lies over the menu or it has been made transparent, a
  click fills in nothing, and the menu says: “The menu was covered or transparent.” This way a
  page cannot make you click into an invisible menu (clickjacking).
- **Only into fields you can see**: if a page hides a password field behind a
  username field (outside the page, transparent, tiny or hidden), the
  extension writes nothing there, only into the fields the page shows.
- **The lock time keeps running**: the menu does not postpone automatic locking; only the
  popup does.

In Firefox and Safari the extension cannot yet check whether the menu is visible (they lack
IntersectionObserver v2); there the menu shows the entries and their one-time codes, but does not fill
in, does not copy and points to copying in the popup. How exactly the checks work is described in the
[security design](sicherheitsdesign.md#p-17-ausfullen).

## Saving and updating logins { #logins-speichern-und-aktualisieren }

When you sign in on a page, the extension notices and asks at the top right in a small
bar:

- **Save this login?** – there is no entry with this username for the page yet.
  **Save** creates an entry: title and website are the address of the page, plus
  username and password. If you may write to several vaults, you choose the vault first.
- **Update the password?** – there is an entry with this username but a different
  password, for example after “Change password” on the page. **Update** writes the new password
  into the entry; the old one is then under **Earlier passwords**, as after a change in the
  web app. The extension recognizes a form for changing the password without a username by the current
  password.
- **Nothing**, if the username and password are already saved that way.
- **Never for this site** – the extension never asks again on this host. The list of these sites
  is stored encrypted in your account state, so it applies on all devices of your account and is
  nowhere on disk in plaintext. A site cannot be taken off the list yet.
- **Close** (×) – not this time.

If Kennwort is locked, the bar shows **Unlock and save** and opens the popup; after
unlocking, it offers what fits. Which entries fit is decided by the same rule as in the popup
and when filling in: exactly the host of the page. The bar does not change an entry in a vault that you may only
read, and in a vault where a key change is due, nobody saves
anything until a manager has made it.

What the extension ensures here:

- **Only what you submit yourself**: what counts is a submission right after a real click or
  key press of yours in the login form or on its button, not a form that a script
  of the page submits itself, not even if you have just clicked something else. Besides
  normal submission, a click on the button of a login form and Enter in a login field
  without a form count, for pages that sign in by script.
- **Only from fields you can see**: the extension never reads a password field that the page
  hides; this way a page cannot slip in a password that you never entered.
- **Only in the page itself or a frame of the same origin**, as when filling in; the service worker takes the
  address from the browser's frame tree, not from the page.
- **The password stays brief and volatile**: the content script passes it to the service
  worker immediately. To notice the end of the sign-in, it also keeps it in its own memory for at most
  ten seconds, less if the password field disappears or you leave the page. The service worker holds
  it only in memory, never in a storage area of the browser, offers it once to the page
  that has loaded in the same tab after the sign-in, and hands it once to the bar; after that it no longer has it. If it is not collected,
  the service worker forgets it after a minute.
- **The page cannot look inside**: like the inline menu, the bar is a page of the extension in
  a closed shadow DOM. It first opens invisibly, compares with your entries
  and appears only if there is something to offer.
- **No covered bar**: saving, updating and “Never for this site” count only if
  the bar is visible, not covered and not transparent, with the same checks as for the
  inline menu. Otherwise it says: “The bar was covered or transparent. Kennwort saved
  nothing.”
- **Saving works as in the web app**: encrypted, signed and bound to entry, vault and
  version, through the same code (`packages/client`).

When is the sign-in complete? If the page loads a new page afterwards, the extension asks there.
If the page stays (sign-in by script), it asks as soon as the submitted password field
disappears or is hidden; if the field stays, that counts as a failed sign-in, and
the extension does not ask. If you sign in within a frame of the same origin, it asks only
when the page around it reloads. In Firefox and Safari the bar, like the menu, cannot
check whether it is visible; there it does not save and points to the web app.

## Phishing warning { #phishing-warnung }

If you type the saved password of an entry on a page that does not match its
website exactly – for example `portal-weber-haustechnik.test` instead of `portal.weber-haustechnik.test` –, the extension
warns as soon as you leave the field, press Enter or submit the form. At the top right
the bar appears with **Is this really portal.weber-haustechnik.test?**, the entry the
password belongs to, and the host of the page you are on right now:

- **Change password** opens the page for changing the password on the real website
  (`/.well-known/change-password`). If you have already submitted the password, change it there.
- **Open entry** shows the entry in the web app.
- **This isn't … – continue anyway** closes the warning, for example if you deliberately use the same password
  here too. On the same page, the extension then does not warn
  again for this password until you lock the extension.

The warning does not block the page; you can keep typing and clicking. It does not appear if the
page is exactly the website of an entry with this password (the same rule as when filling in),
for a password that Kennwort does not know, and as long as Kennwort is locked. On a page
whose host is itself a public suffix, such as a bucket under `s3.amazonaws.com`, it always
warns: no entry can be saved for such a host.

What the extension ensures here:

- **No password travels in plaintext**: as long as Kennwort is unlocked, the extension holds for every
  saved password with a website only a short, salted, slowly computed hash of four
  bytes (Argon2id) and hashes of the hosts, in the browser's memory (`chrome.storage.session`).
  The content script in the page knows no saved passwords; it computes the same short
  hash from what you typed and passes only that to the service worker, never the value and
  never on every key press. None of this goes to the server.
- **Only what you type yourself**: only a value that you typed or pasted counts,
  in a field that the page shows. If a page puts a value into the field itself, including through
  `execCommand`, or changes it after you typed, the extension checks nothing; this way
  a page cannot try out which passwords you have saved.
- **Only when unlocked**: on locking, after the lock time and when the browser closes, the hashes
  disappear along with the keys. They are created anew as soon as the popup, inline menu or bar loads the
  entries, each time with a new salt.
- **The page cannot cover it up**: like the bar for saving, the warning is a page of the
  extension in a closed shadow DOM. If the page puts something over it, hides it or
  makes it transparent, the extension brings it back to the top after a quarter of a second at the
  latest. “Continue anyway” counts only if the warning is visible, not covered and not
  transparent, with the same checks as for saving; otherwise it says: “The warning was
  covered or transparent.”

As with the bar for saving, Firefox and Safari cannot confirm that the warning is visible; there
it stays until you leave the page. How exactly the hashes are formed and what they
reveal is described in the [security design](sicherheitsdesign.md#p-17-ausfullen).

## Passkeys { #passkeys }

If a website wants to create a passkey (“Register with a passkey”) or sign you in with one,
Kennwort asks at the top right in the same bar as when saving:

- **Save a passkey in Kennwort?** – with the website (`for weber-haustechnik.test`) and your
  username there. **Save passkey** creates an entry of the kind “Passkey”; if you may write to
  several vaults, you choose the vault first. If there is already a passkey for this account
  in Kennwort, the bar says so.
- **Sign in with a passkey?** – one button **Sign in as …** for each passkey for exactly this website.
- **Use another device** hands over to the browser's window: a passkey on the device
  itself, a phone or a security key.
- **Close** (×) cancels; the website only learns that it did not work.

If Kennwort is locked, the bar does not appear, and the browser asks as it would without Kennwort. If there is
no matching passkey in it, the bar appears anyway, at the same size, and says so; “Use another
device” then hands over to the browser. This way the website cannot tell from the bar whether Kennwort has
a passkey for it. A passkey is an entry like any other: encrypted,
synced to all your devices and shareable with everyone who reads the vault. It has no
address, so neither the popup under “For &lt;host&gt;” nor the inline menu offers it for filling in;
search finds it. A new one can only be created from the website.

What the extension ensures here:

- **Only after your click**: saving and signing in count only with the same checks as
  saving a login – click delivered by the browser, bar visible, not covered and not
  transparent. Otherwise it says: “The bar was covered or transparent. Kennwort signed
  nothing.” The website gets an answer only once you have clicked.
- **Only for the right website**: a page may create and use a passkey only for its own host or
  a parent domain that is not a public suffix –
  `portal.weber-haustechnik.test` for `weber-haustechnik.test`, but never
  `portal-weber-haustechnik.test` for `weber-haustechnik.test`, never `co.uk` or `github.io`.
  This is checked with `tldts` against the Public Suffix List, as when filling in, and with the address of the
  frame from the browser's frame tree, not with what the page claims.
- **Never in third-party frames**: only the page itself or a frame of the same origin is served,
  never a document in a sandbox, not even under the website's address (such as an attachment that
  it shows in an `<iframe sandbox>`): that goes to the browser, which rejects it.
  If an embedded third-party form wants a passkey, the browser itself asks and checks
  whether the page allowed it with `allow="publickey-credentials-get"` (or `-create`).
- **The page cannot look inside**: a small script in the context of the page places itself in front of
  `navigator.credentials` and passes the request on to the content script; it knows no
  passkeys and decides nothing. The website learns only what you confirmed: the new passkey
  or the sign-in. It does not learn whether Kennwort has a passkey for it.
- **The key stays in the entry**: the private key (ES256 on P-256, format F-12) is
  only encrypted in the entry and, for signing, briefly in the bar's memory, never in the service
  worker, in the content script, in the page or in a storage area of the browser.
- **No counter**: as with passkeys from Apple, Google and Bitwarden, the counter stays 0, because
  a passkey is on several devices. So a sign-in does not change the entry, and readers
  of a vault can sign in too.

Also answered by the browser rather than by Kennwort are passkeys in the page's autofill menu
(`mediation: "conditional"`), pages without HTTPS (except `localhost`) and websites that do not accept
ES256. In Firefox and Safari the bar, as with saving, cannot check whether it is visible; there
it does not sign and points to another device. How exactly the checks work is described in the
[security design](sicherheitsdesign.md#p-17-ausfullen).

## Where the keys are kept { #wo-die-schlussel-liegen }

Unlocked keys are only in `chrome.storage.session`: in the browser's memory, gone
as soon as the browser closes, and out of reach for scripts on websites. It holds the following:

| Item | Content | Gone |
| --- | --- | --- |
| `kennwort-keys` | Account Key and session token | on locking, after the lock time and when the browser closes |
| `kennwort-device` | server, account ID, Secret Key and the device ID for the device list | on “Another account” and when the browser closes; the copy on disk (below) stays |
| `kennwort-settings` | your setting “Copy the one-time code after filling in”; not a secret | when the browser closes |
| `kennwort-alert` | for the phishing warning, per password a hash of four bytes and hashes of its hosts, under one salt per unlock; no password and no host in plaintext | on locking, after the lock time and when the browser closes |

When you open the popup again, the Account Key opens the key block and the account state anew from the
server's ciphertexts. Decrypted entries live only in the popup, in the inline menu and in the bar
for saving, and are gone when these close.

### What is on disk { #festplatte }

Two items, neither of them an unlocked key:

| Item | Content | Gone |
| --- | --- | --- |
| `kennwort-remembered`, a database of the extension (IndexedDB) | server, account ID, Secret Key and the device ID, in plaintext | on “Another account” and when the extension is removed; connecting another account replaces it |
| `kennwort-state` in `chrome.storage.local` | the account state as the extension last saw or wrote it, encrypted under the Account Key, and its counter | on “Another account”, when the extension is removed and when you connect another account |

The account state is the extension's memory: what it has already verified of the server's data, such as the
key of your company and how far the vaults had got. It is a ciphertext like the one the server
has anyway; without the Account Key, which never gets onto the disk, nobody opens it. Also encrypted in
it is what else belongs to the account state: the list “Never for this site”, for
owners the company's private root key and, if your account has several companies, the access
to the additional ones. On
every unlock, the extension merges it into the account state that the server delivers. If the
server plays back an older one after a browser restart, the extension thus does not forget what it has already
checked.

This has limits: if the item is gone (extension reinstalled, another profile; “Clear browsing
data” leaves it in place in Chrome, Edge and Firefox) or if someone with access to your disk has reset it to an older state,
the extension is like a new device towards a server that delivers an older account state to
match. This is described in more detail in the
[security design](sicherheitsdesign.md#p-03-entsperren).

The Secret Key is on disk so that after a browser restart the passphrase is enough, as in the web app.
Whoever can read your browser profile – on a stolen device without disk encryption, for example – has it
too, and then only your passphrase protects the account: choose a strong one, encrypt the disk, and
[renew the keys](konto.md#schlussel-erneuern) if a device gets lost. The passphrase, the Account Key, the
session token and your private keys never get onto the disk in plaintext. The database belongs to the extension alone:
scripts on websites, including the extension's own script in the pages, cannot reach it, which is not
so for `chrome.storage.local` in every browser.

**Automatic locking**: after the company's lock time (otherwise ten minutes) without a click or
key press in the popup, the extension locks. Because the popup is usually closed, the lock time is an alarm
of the browser: when it goes off, the service worker deletes the keys. If a popup finds keys without
a running alarm, it locks as well.

Otherwise the extension puts nothing into any storage that goes to disk – neither
`chrome.storage.local` nor `chrome.storage.sync`, `localStorage` or IndexedDB. A test fails
as soon as its code uses one of them, and every build checks the finished bundle including the packages
it pulls in. The two exceptions are one file each: `src/disk-state.ts` names `chrome.storage.local`
exactly once and accepts only the item `kennwort-state`, `src/device-disk.ts` names the database exactly
once and accepts only the four values above; the test and the build check that too.
That is why the language and light and dark follow the browser and the system; the extension does not remember a choice
of your own. Its settings (one so far, above) are in `chrome.storage.session` and
apply only until the browser closes.

## Loading it unpacked { #entpackt-laden }

For development, you build the extension and load the folder directly into the browser:

```sh
bun install
bun run --cwd apps/extension build:chrome    # or build:firefox, build:safari, or build for all
```

- **Chrome, Edge**: open `chrome://extensions` (Edge: `edge://extensions`), turn on
  developer mode, choose **Load unpacked** and `apps/extension/dist/chrome`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and
  the file `apps/extension/dist/firefox/manifest.json`. Firefox removes the add-on again at the
  next restart. `build:firefox` then checks the build with Mozilla's `addons-linter`
  (the checker behind `web-ext lint` and addons.mozilla.org); an error aborts the build.
- **Firefox for Android**: on the computer, `npx web-ext run -t firefox-android
  --source-dir apps/extension/dist/firefox --android-device <device>` with a phone connected by USB
  on which Firefox (or Firefox Nightly) is running and
  **Remote debugging via USB** is turned on in the settings (`adb devices` shows the device). It is
  published through addons.mozilla.org, for desktop and Android with the same file.
- **Safari** (macOS with Xcode, steps for a person): convert the folder `apps/extension/dist/safari` with
  `xcrun safari-web-extension-converter apps/extension/dist/safari --project-location <folder>
  --app-name Kennwort --bundle-identifier <team-bundle-id> --no-open` into an Xcode project
  that puts a small app for macOS and iOS around the extension. In Xcode, choose your own team under
  **Signing & Capabilities** and start the app once. Then turn on Kennwort in Safari
  under **Settings → Extensions** and allow access to
  websites. Without a signature this works only with **Settings → Developer → Allow
  unsigned extensions** (show the tab with “Show features for web developers” under **Settings → Advanced**); Safari forgets this when you
  quit it. On iOS and iPadOS the extension is turned on under **Settings → Apps → Safari →
  Extensions**. For the App Store, a person signs with the team's
  certificate and submits the app through App Store Connect. The automated checks build and check only the folder:
  Xcode, signature and App Store need a Mac.

After a change, you build again and reload the extension in the browser.

The build is reproducible (K-408): the same commit produces the same bytes in every browser
folder, no matter when, where and in which time zone it is built. `bun run reproducible` in the root folder builds
everything twice and names every file that differs. CI does this for every pull request. An
unpacked store package can be compared file by file with the rebuild; files that the
store adds itself (for Chrome, `_metadata/`) are not part of the build. How to rebuild a release of the web app
and compare it with its signed manifest is described in the
[security design](sicherheitsdesign.md#nachbauen-und-vergleichen-k-408).

The texts, pictures and answers for the Chrome Web Store and addons.mozilla.org, with the steps to
submit, are in
[`apps/extension/store`](https://github.com/Speicherstadt/kennwort/blob/main/apps/extension/store/README.md).

The name, the description and the text of the toolbar button are in
`apps/extension/public/_locales`, because browsers and stores read them themselves. All other texts
come, as in the web app, from `messages/de.json` and `messages/en.json`, translated by a
Paraglide runtime of its own without `localStorage` (`apps/extension/paraglide`, generated by
`bun run i18n`, which `bun install` already calls); the language follows the browser.

For the end-to-end tests, `bun run --cwd apps/extension build:e2e` builds a version into `dist/e2e`
that may additionally read the addresses of the test pages under `.test`: `activeTab` releases the address
only after a real click on the icon, and Playwright cannot make one. A release
never carries this permission. Every build also checks its finished manifest
(`apps/extension/build/manifest-rules.ts`): the same permissions in every browser, no
key that only another browser reads (such as `use_dynamic_url` only for Chrome,
`browser_specific_settings.gecko` only for Firefox), no host that only the test build may have, and exactly
one keyboard shortcut, which only opens the popup. The inline menu tests (`e2e/extension-fill.spec.ts`) fill in on
test pages and replay the attacks: phishing domain, third-party iframe, covered and
transparent menu. The tests for saving (`e2e/extension-save.spec.ts`) sign in on
test pages, save and update, and check that the same password, a hidden
password field, a submission by script, a page on the list “Never for this site” and a
covered bar save nothing. The phishing warning tests (`e2e/extension-alert.spec.ts`)
type the portal's password on a similar-looking domain and check that the
warning appears and cannot be covered up, but not on the portal itself, not with a
different password, a hidden field, a value that the page sets itself (including through
`execCommand`) or swaps after typing, and not when locked; on a page under
`s3.amazonaws.com` it appears. The one-time code tests (`e2e/extension-totp.spec.ts`) fill in a
sign-in in two steps, first the login, then the code, and check the code against RFC 6238;
a page that focuses the field itself and fakes clicks and keys, a similar-looking
domain, a subdomain, the parent domain, a third-party iframe, the page itself
in a third-party frame and a transparent menu get no code; copying happens only on a
click, after filling in only with the setting, and also on a page that forbids itself the
clipboard. `e2e/extension-shortcut.spec.ts` really presses the keyboard shortcut: in
a Chromium with a window on an X server of its own (Xvfb), because the browser handles a shortcut
itself before a page sees it; without Xvfb the test is skipped. The passkey tests (`e2e/extension-passkey.spec.ts`) create a
passkey on a test page that checks with SimpleWebAuthn's server, and sign in with
it; a similar-looking domain that claims the portal's rpId gets `SecurityError`,
a third-party iframe, “Use another device” and a locked Kennwort go to a virtual
authenticator of the browser, and a covered bar signs nothing.

## Tests in Firefox and Safari { #tests-in-firefox-und-safari }

Playwright loads extensions only in Chromium. That is why the tests under `e2e/engines`
(`bun run e2e:engines`, configuration `playwright.engines.config.ts`) run in
Playwright's Firefox and WebKit, which stands in for Safari, and each take the build for that browser:

- **Popup** (`e2e/engines/popup.spec.ts`): the built popup from `dist/firefox` in Firefox and from
  `dist/safari` in WebKit connects to the test server, unlocks, shows the entry for the
  exact host, puts the keys only into the session area, sets the lock alarm and locks
  again; opened anew it knows the account from the engine's own IndexedDB. The test mimics the browser's interfaces (session area, alarms, tabs), in
  Firefox as on Android without `windows` and without `setAccessLevel`.
- **Filling in** (`e2e/engines/fill.spec.ts`, with `apps/extension/harness/engine-harness.ts`): the
  code of the content script and the service worker in the engine itself. The menu opens only on
  a real click, only the exact host and a frame of the same origin are filled in, never a
  third-party frame, nothing with a covered or transparent menu and nothing into a hidden field.
  The same applies to the one-time code in a field that the page marks for it. Only the path of the
  messages between the frames is mimicked.

The same run checks one part of the web app that every engine does in its own way: that a long list
keeps its rows and the scroll position in place (`e2e/engines/long-list.spec.ts`).

In CI both engines run side by side. What works only in the real browser – installing the
extension, the menu and bar as real extension pages, the keyboard shortcut in Firefox and Safari,
Firefox on an Android device, Safari on a Mac – is not checked by these tests; that remains
manual work before a release.
