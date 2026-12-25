---
title: Import and export
description: >-
  How to import your logins from another password manager, browser, spreadsheet or authenticator
  app – vendors, preview, duplicates, weak passwords, one-time codes to the matching login –, which
  export files Kennwort reads, what becomes of them and how the file stays on the device; and how
  owners and admins export as Kennwort export (encrypted), KDBX or CSV.
---

# Import and export { #import-und-export }

When you switch to Kennwort, you take your logins with you: logins, notes, cards, identities, Wi-Fi
and SSH keys, plus one-time codes, several addresses, custom fields, folders, favorites and, where
the file has them, earlier passwords.

Kennwort reads the export file on your device only. It is never uploaded; as always, the server gets
only the entries already encrypted.

## How to import { #so-importierst-du }

Under **Settings → Import**:

1. **Choose the vendor**: every manager, browser and authenticator app from the table below, or
   “Other spreadsheet (CSV)”; the most common ones come first. Kennwort shows right away where to find the
   export there. If a vendor has several exports, **Format of the export file** starts with the one that brings
   the most along, and you can choose another.
2. **Choose the file**: Kennwort reads it on the device; a vendor's ZIP (1Password's 1PUX,
   Dashlane, Proton Pass) you choose as it is, without unzipping it. You open a KeePass database
   (`.kdbx`) with its master password and, if it has one, its key file
   (see [KeePass databases](#keepass-datenbanken-kdbx)). If a Bitwarden export is
   password protected, Kennwort then asks for its export password (see
   [Bitwarden's encrypted export](#bitwardens-verschlusselter-export)). If the file does not fit,
   Kennwort says why – for example “This file is encrypted – export it unencrypted” or that
   it belongs to another vendor. With Google Authenticator there is no file but
   QR codes; how that works is described under [Authenticator apps](#authenticator-apps).
3. **Map the columns** (only for “Other spreadsheet”): for title, username, password, address,
   one-time code, notes, folder and tags you choose the column; Kennwort already suggests a mapping
   based on the names of the columns. The spreadsheet needs a header row and commas between the
   columns.
4. **Preview**: how many entries of which type are in the file, and every entry with title,
   username and address – the preview never shows passwords and other secret fields. You
   choose the vault (only vaults you may write in right now) and whether the other
   manager's folders become tags.
    - **Duplicate** is an entry that already exists in the chosen vault or already appears further
      up in the file: same type, same title and the same values in all fields, passwords and one-time codes
      included. For title, username and address, upper and lower case, a missing `https://` and a `/` at the end do
      not matter; in passwords every letter counts.
      Two cards with the same name but different numbers are both imported. A duplicate is skipped unless you tick “Import
      anyway”.
    - **Weak** is a password by the same rule as under “To change” (see
      [Entries](eintraege.md)).
    - **One-time codes from an authenticator app**: the preview suggests the matching login in the
      chosen vault, “Add to “DATEV” (jonas@…)”, or creating a login of its own
      (see [Matching codes to the right login](#codes-dem-passenden-login-zuordnen)).
5. **Import**: Kennwort encrypts and signs every entry like one created by hand
   and writes them in batches, showing progress. Offline, or as long as a key change is
   due in the vault, the import writes nothing. If it stops, it says how many entries
   are already saved; Kennwort does not send what did not arrive later on its own either.
6. **Afterwards**: Delete the export file, from Downloads and the trash too – it holds every
   password in plaintext. **See the entries** opens the vault you imported into. You find weak passwords through the link right there under “To change”.

The plaintext of the file stays in memory only as long as mapping and preview need it:
after the import, or when you leave the page, it is gone, and Kennwort overwrites the bytes it read
with zeros.

## Formats { #formate }

| From | File | What comes along |
| --- | --- | --- |
| Kennwort | encrypted export (`.json` or `.kennwort`) from “Export”, with its passphrase | everything as it was: all types and fields, history, tags, favorites, one-time codes, passkeys and, from a `.kennwort` file, attached files; the name of the vault becomes the folder (see [Export](#export)) |
| Bitwarden / Vaultwarden | JSON (vault or organization), unencrypted or password protected with its export password | all types (login, note, card, identity, SSH key), custom fields, folders or collections, favorites, earlier passwords |
| Bitwarden | ZIP with attachments (`.zip (with attachments)`, own vault only), as downloaded | everything from `data.json` in it (see previous row) and [attached files](#dateien-beim-import) |
| Bitwarden / Vaultwarden | CSV (vault or organization) | logins and notes, custom fields, several addresses, folders or collections, favorites |
| LastPass | CSV from the web vault | logins, secure notes, credit cards, addresses as an identity, other kinds of notes with their fields, folders and shared folders, favorites |
| 1Password | 1PUX (1Password 8) | all categories: logins, passwords, servers and databases as a login, cards, identities, Wi-Fi routers, API credentials, SSH keys, everything else as a note with its fields; sections as custom fields, one-time codes, several addresses, vaults as folders, tags, favorites, earlier passwords, archived entries, [attached files](#dateien-beim-import) and documents; checkboxes from sign-in forms stay out |
| 1Password | CSV (1Password 8) | logins with one-time code, tags, favorites |
| KeePass / KeePassXC / Passbolt | KDBX 4, the database itself, with master password and optionally a key file | everything as with the KeePass 2 XML (next row) |
| KeePass / KeePassXC | KeePass 2 XML | groups as folders, protected fields as secret fields, one-time codes (KeePassXC and KeePass 2.47+; a second one of an entry becomes a field of its own), further addresses, tags, earlier passwords, the expiry date as [Expires on](eintraege.md#ablaufdatum) (the day in UTC); the trash stays out. For attached files take the KDBX: KeePassXC leaves them out of the XML of a KDBX 4 database |
| KeePassXC | CSV | groups as folders, one-time codes; the trash stays out |
| KeePass 2 | CSV | logins with notes |
| Passbolt | CSV (KeePass layout) | folders, one-time codes |
| Dashlane | ZIP of the CSV export, as downloaded | everything from the CSV files in it (see next row); a CSV file of a type Kennwort does not know stays out |
| Dashlane | CSV (each file from the ZIP on its own) | credentials with one-time code and category, secure notes, cards and bank accounts, IDs and personal information |
| Proton Pass | ZIP export without PGP encryption, as downloaded | everything from `Proton Pass/data.json` in it (see next row) and [attached files](#dateien-beim-import), if you included them in the export |
| Proton Pass | JSON (`data.json` from the ZIP) | all types (login, alias, card, note, identity, SSH key, Wi-Fi), custom fields and sections, vaults as folders, pinned items as favorites; the trash stays out |
| Keeper | CSV | folders and shared folders, custom fields, one-time code |
| NordPass | CSV | logins with several addresses and custom fields, cards, identities, notes, folders |
| Enpass | JSON | logins, cards, notes, identities, all fields, folders with subfolders, favorites; the trash stays out |
| Team Password Manager | CSV (all passwords or one project) | logins with access information, e-mail, notes, tags, the ten custom fields and the expiry date; projects as folders (see [Team Password Manager](#team-password-manager)) |
| Any manager with FIDO Credential Exchange | CXF as unencrypted JSON | all types (login, one-time code, note, card, Wi-Fi, SSH key, API key, address and name as an identity, IDs with their fields), custom fields, addresses, tags, favorites, collections as folders, passkeys with an ES256 key; attachments stay out (see [CXF](#fido-credential-exchange-cxf)) |
| Chrome, Edge, Brave, Opera | CSV | logins with note |
| Firefox | CSV | logins; the title is the address |
| Safari / Apple Passwords | CSV | logins with note and one-time code |
| Any spreadsheet | CSV | you map the columns: title, username, password, address, one-time code, notes, folder, tags |
| Google Authenticator | export QR codes (“Transfer accounts”), scanned or pasted as a link | one-time codes (TOTP) with issuer, account, algorithm and digits |
| Aegis | JSON, unencrypted | one-time codes (TOTP) with all settings, note, favorite, groups as folders |
| 2FAS | backup file (.2fas), without a password | one-time codes (TOTP) with all settings, groups as folders |

Not included yet and planned as parts of their own:

- **Proton Pass's PGP export**: Kennwort recognizes it and says that it is encrypted.
- **CXP**, the encrypted transfer between two managers on one device: Kennwort reads
  the CXF file you saved.
- **Microsoft Authenticator** has no export: its backup goes only to Microsoft's cloud and
  can only be restored in Microsoft Authenticator. Set up the one-time codes anew with the
  services – in the account's security settings, with the QR code the service
  then shows (see [Entries](eintraege.md)). If Microsoft offers an export, Kennwort will read it.

## Team Password Manager { #team-password-manager }

As an admin, you export all passwords in Team Password Manager under **Passwords → Export**,
as an IT user those you have access to; within a project, **Export** exports only
its passwords. In Kennwort, choose “Team Password Manager” and the downloaded file. Kennwort
reads the columns by their place, as [Team Password Manager's export docs](https://teampasswordmanager.com/docs/export/)
name them; the wording of the header row may differ by version and language.

| Column in the export | In Kennwort |
| --- | --- |
| Project name | Folder, optionally a tag in the preview |
| Name | Title |
| Access information | Address if it has no spaces (link, host, IP address); otherwise a custom field “Access” (such as “Control panel in the hallway”) |
| Username | Username |
| E-mail | custom field “Email”; without a username it becomes the username |
| Password | Password |
| Notes | Notes |
| Tags | Tags (separated by commas) |
| Names of the custom fields | the names of custom fields 1 to 10, separated by commas |
| Custom field 1 to 10 | custom fields under their name (without a name “Custom 1” and so on), **secret** |
| Expiry date (mm-dd-yyyy) | [Expires on](eintraege.md#ablaufdatum); a date Kennwort cannot read becomes the custom field “Expiry date”, as it is written |

The export does not say which custom fields were encrypted in Team Password Manager; that is why
Kennwort keeps all of them secret. An entry with only notes becomes a note. Projects do not become
vaults of their own: all entries go into the vault you choose in the preview. If you want one vault
per project, export the projects one by one and import each into its vault.

## FIDO Credential Exchange (CXF) { #fido-credential-exchange-cxf }

The FIDO Alliance's Credential Exchange Format is a common format with which
password managers pass on credentials including passkeys. It has been a
Proposed Standard since 14 August 2025 (version 1.0, errata of 9 March 2026). Kennwort reads a CXF
file as unencrypted JSON that you saved in the other manager: choose “FIDO Credential Exchange”
and take the file. Kennwort does not read the encrypted transfer between two apps
(CXP).

| In the file | In Kennwort |
| --- | --- |
| Collection (`collections`), nested ones too | Folder, `Office/Banks`; an entry in two collections gets both |
| `basic-auth` | Login with username and password |
| `totp` | One-time code of the login; its account becomes the username if no login names one |
| `note` | Notes |
| `credit-card` | Card: cardholder, number, expiry (MM/YYYY), security code, PIN; card type and “valid from” as custom fields |
| `wifi` | Wi-Fi: SSID, password, security; “hidden” as a custom field |
| `ssh-key` | SSH key, the private key as PEM; type, comment and dates as custom fields |
| `api-key` | API key with endpoint and username |
| `address`, `person-name` | Identity with address, phone and name |
| `drivers-license`, `passport`, `identity-document` | Identity, each field as a custom field under its label |
| `custom-fields` | custom fields; concealed ones (`concealed-string`) stay secret |
| `generated-password` | custom, secret field |
| `scope.urls`, Android apps | Addresses; the app identifier as a custom field |
| `passkey` | a passkey entry of its own (see below) |
| `file`, `item-reference` | stay out |

**Passkeys**: A passkey arrives as an entry of the type “Passkey” with rpId, username, display name,
user ID, credential ID and private key, with the title, favorite, tags and folders of its
entry; the counter starts at 0, as CXF requires. Kennwort signs in only with ES256 (P-256,
[F-12](sicherheitsdesign.md#f-12-passkey-schlussel-v1)). That is why it takes over a passkey only if
its key is a P-256 key in PKCS#8 format, the scalar is in the valid range and
a public key supplied with it is exactly the one the scalar yields. It leaves out a passkey with an
Ed25519, P-384 or RSA key or with a missing rpId, credential ID or user ID,
and also one whose rpId is not a plain hostname (with scheme, port, path or
username), because the extension compares it exactly with the hostname of the page; Kennwort writes
capital letters in lower case. The preview says how many passkeys are left out. Sign in there with the password and create a
new passkey. It likewise counts one-time codes that Kennwort cannot compute.

A file with a major version newer than 1 ends with a message; Kennwort skips fields and types it
does not know, as the specification requires. Like the file, the private key of a passkey also
stays on the device until it is in the encrypted entry.

## Authenticator apps { #authenticator-apps }

You take your one-time codes with you from Google Authenticator, Aegis and 2FAS. Every account
becomes a login: the title is the service (the issuer), the username is the account, and the
one-time code is stored as an otpauth link in the field “One-time code” – with key, algorithm (SHA-1, SHA-256 or SHA-512),
six to eight digits and period. Notes and favorites from Aegis come along, groups become
folders and optionally tags.

- **Google Authenticator**: In the app, choose “Transfer accounts” → “Export accounts”. The app
  shows a QR code, or with many accounts several in a row. Under **Import** you scan
  each of them with the camera or choose a screenshot; Kennwort keeps count (“1 of 2 QR codes
  read”). Instead of scanning, you can also paste the links (`otpauth-migration://offline?data=…`),
  one per line. If a QR code of an export is missing, Kennwort says so and imports
  nothing; the same QR code twice counts once, and two exports at once work too.
- **Aegis**: “Settings” → “Import & Export” → “Export”, format “Aegis (.JSON)”,
  “Encrypt the vault” off.
- **2FAS**: “Settings” → “2FAS Backup” → “Export to file”, without a password.

An encrypted export from Aegis or a 2FAS backup with a password ends with “This file is
encrypted”. Kennwort computes time-based one-time codes (TOTP). It does not take over codes of
another kind – HOTP with a counter, Steam, mOTP, Yandex – and codes with settings outside these
limits; the preview says how many there are, so that you can set them up anew with the service.

Kennwort reads the content of Google's QR codes itself, without a further library: it is a
Protocol Buffers record (`MigrationPayload`, as documented by Aegis) that a small reader
decodes in one pass without recursion, checking every length. Like the export file,
the QR codes and links stay on the device too; delete the screenshots afterwards.

### Matching codes to the right login { #codes-dem-passenden-login-zuordnen }

If you already have a login for a service in Kennwort, the one-time code usually belongs there and
not in a second login. So for every code from Google Authenticator,
Aegis or 2FAS – that is, a login with a one-time code but without password and address – the preview
looks for the logins in the chosen vault with the same service and the same username:

- **Same service**: The title is the same, ignoring upper and lower case, spaces,
  punctuation and special characters (“Großhandel-Portal” like “GROSSHANDEL PORTAL”); or an address
  of the login has the code's issuer as its host – as the host (`datev.de` for the issuer
  `datev.de`) or as the name before the ending (`www.datev.de` for “DATEV”). `www.`, a port and
  a dot at the end do not count, and Kennwort compares international domains in both
  spellings.
- **Same username**: exactly the same, an e-mail address ignoring upper and lower case. A
  code without an account matches no login.

What happens then depends on what the preview finds:

| Found | Preview | Default |
| --- | --- | --- |
| no login | a login of its own as before | login of its own |
| one login without a one-time code | “Add to “Title” (username)” or “Create a login of its own” | add |
| several logins | each as “Add to “Title” (username)” and “Create a login of its own” | login of its own – which login is up to you |
| one login with another one-time code | “other code”: Kennwort does not overwrite it | login of its own |
| one login with exactly this code | “duplicate”: it is skipped | skipped |

A code is the same if key, algorithm, digits and period are the same, even if
one is stored as an otpauth link and the other as a bare key. The import never replaces an existing
one-time code; if you want to swap it, you change the login by hand afterwards.

If you add the code, it goes into the login's “One-time code” field – Kennwort fills an empty
field, otherwise the field is added. This is a new version of the login, encrypted and
signed like a change by hand and in the same batch as the new entries; offline or
as long as a key change is due, the import writes nothing here either. Kennwort builds the
new version only when writing, from the login as it is then: if it has a
different code by now, it stays as it is, and the code counts as not saved. If two codes
in the file are meant for the same login, only the first goes in; the second gets a login of its own. The preview never shows a key, and it says how many
codes go into existing logins.

## What becomes of an entry { #was-aus-einem-eintrag-wird }

- **Fields**: Username, password, address and one-time code end up in the fields of the type, a
  card number in “Card number”, an SSH key in “Private key”. What the type does not
  know becomes a custom field with the name from the file; what the other manager kept secret
  stays secret. A second and third address become further address fields.
- **Notes** go into a multi-line field at the end. A login that consists only of a note
  becomes a note.
- **Title**: If it is missing (Firefox), Kennwort takes the address of the website, otherwise the username.
- **Folders and collections** are remembered by the import for every entry, with `/` between the
  levels; in the preview they optionally become tags (`Tech/Remote maintenance`). All entries of a file
  go into one vault; the import does not create new vaults from folders.
- **Tags** and **favorites** are kept, earlier passwords go into the history of the
  entry, the ten most recent per field.
- Kennwort leaves out empty fields, and line breaks from Windows files are made uniform.

## Broken files { #kaputte-dateien }

A file that does not fit stops the import with a clear message: not text (not
UTF-8), a quote without an end, not valid JSON or XML, columns other than those of the
chosen vendor, an encrypted export, missing QR codes of an export, a ZIP that is damaged, packed in a form
Kennwort does not read, or larger than any export, or a KeePass database that
the password or key file does not match, that is damaged or too old or whose
key derivation exceeds the limits, or a Bitwarden export that is account restricted, that
the export password does not match or that was changed. There are no crashes or hangs: the readers
work in one pass without recursion, reject XML with a document type so that no entity
can grow, and are tested with random and randomly damaged files.

### Attached files { #dateien-beim-import }

Files come along from KeePass (KDBX), 1Password (1PUX), Bitwarden (ZIP), Proton Pass (ZIP) and Kennwort's own
export; CSV and every other format bring none. The preview says how many there are and how large. Kennwort encrypts one
file after the other on the device and uploads it, then saves its entry; keep the page open meanwhile.

An entry arrives even if a file of it cannot. At the end the page names every missing file and the reason: larger than
25 MiB, damaged, no room left in the company's storage, not in the export, or beyond the 10,000 files and 1 GiB one
import takes. An entry you skip as a duplicate takes its files with it.

- **Bitwarden** puts files into folders named after the entry, not after its ID. If two entries share a name and only one
  has files, the export does not say which; the same goes for a second “Bank” next to an entry called “Bank_1”. Kennwort
  does not guess: it lists all files of such entries, and you attach them yourself. If your company forbids item types in
  Bitwarden (cards, for example), the export leaves those items out but still holds their files. A file of a forbidden
  item can then end up in an entry of the same name, so check the files of such entries after the import.
- **1Password** and **Proton Pass**: a file in the ZIP that no entry names is listed the same way, and so are two
  files under one 1Password ID.
- **KeePass**: files only an earlier version of an entry had stay out, like the rest of that version except its password.
- **KeePass XML** brings files if they are in it. KeePassXC writes only their names there for a KDBX 4 database; Kennwort
  then names them as missing.
- A KDBX file is in memory as a whole, so all its files together are limited by the 64 MiB of the database. The ZIP
  formats are read from the disk piece by piece.

### ZIP files { #zip-dateien }

Kennwort unpacks the ZIP files itself, with the browser's `DecompressionStream` and without a
further library, following PKWARE's specification (APPNOTE.TXT). It unpacks only the files that
the vendor needs, and an attached file only when it is its turn. Kennwort trusts no number in the ZIP:

- **Not read** are ZIP64, ZIPs split across several disks and encrypted ZIPs, as well as
  compression methods other than “stored” and “Deflate”; no vendor packs its export that way.
- **Zip bombs** end before anything is unpacked: at most 10,000 files in the ZIP, at most
  64 MiB unpacked for all the files read together (25 MiB for an attached file), the list of files at
  most 16 MiB, and packed at most 1 : 200 – an export
  with all entries of a team has a few megabytes, and Deflate packs text far less densely.
- **Lengths and checksums**: Every offset must lie within the file, unpacking stops as soon as
  more comes out than stated, and what comes out must have the length and CRC-32 that the ZIP
  names.
- **Names** serve only to find a file, never as a path. Kennwort nevertheless rejects a ZIP with a
  name that leads out of its folder (`..`, `/` at the start, `\`, a drive letter), or with the same
  name twice.

### KeePass databases (KDBX) { #keepass-datenbanken-kdbx }

Kennwort reads the database of KeePass 2 and KeePassXC – and Passbolt's KDBX export –
directly, without the detour through the XML export. You choose the `.kdbx` file, enter the master
password and, if the database has one, choose the key file. If it has only a key file, the
password stays empty.

- **Read** are KDBX 4 (4.0 and 4.1) with AES-256 or ChaCha20, key derivation with
  Argon2d, Argon2id or AES-KDF, compressed or not. Key files work in every form
  KeePass knows: the XML key file (version 1.0 and 2.0, `.keyx`), 32 bytes, 64 hex characters
  or any other file.
- **Not read** are KDBX 3.1 and older, KeePass 1 (`.kdb`), Twofish and a YubiKey as
  part of the key. First switch the database to KDBX 4 in KeePassXC or KeePass, in its
  encryption settings, and save it, or take the XML export.
- **What comes along** is the same as with the XML export: groups as folders, protected fields as
  secret fields, one-time codes, further addresses, tags, earlier passwords and
  attached files; the trash stays out.
- **Checks**: Kennwort reads every length in the header of the file only as far as the file goes,
  checks its SHA-256 checksum and its HMAC and then every HMAC block of the encrypted
  data. It recognizes a wrong password or a wrong key file by the HMAC of the header, and a
  changed or truncated file by the checksum or a block; it decrypts only
  after that.
- **Limits**: The file determines the key derivation, not Kennwort. So that no file keeps the
  device computing for minutes or fills its memory, Kennwort reads only Argon2 with
  at most 1 GiB of memory, at most 100 passes, memory times passes at most 8 GiB
  and at most 256 lanes (parallelism),
  AES-KDF with at most 100 million rounds and at most 64 MiB of unpacked data. The
  defaults of KeePassXC and KeePass are far below that; decrypting then takes
  a few seconds. A database above that ends with a message that names the limits.
- **Password and keys**: The password is in the field only until you choose “Open database”,
  then Kennwort empties the field; it is never stored, logged or uploaded. Kennwort then overwrites
  the bytes of database and key file with zeros. The unpacked database, with the attached files in it, stays in
  memory until the import ends or you leave the page, and is overwritten then.

The building blocks – SHA-256, HMAC-SHA-256, Argon2, AES and ChaCha20, plus Salsa20 for the inner
stream of protected fields – come from the audited `@noble` libraries, wrapped in
`packages/crypto` and checked with test vectors from independent implementations; unpacking is
done by the browser's `DecompressionStream`. The structure of the format follows the reader of
KeePassXC. Tests use databases from KeePassXC 2.7.6 and pykeepass for every combination
of encryption, key derivation and key file, with wrong passwords, changed
bytes and randomly damaged files.

### Bitwarden's encrypted export { #bitwardens-verschlusselter-export }

Bitwarden exports as “.json (Encrypted)” in two ways, and Kennwort recognizes both from the
file itself; you simply choose “Bitwarden”:

- **Password protected** is read by Kennwort. After the file, it asks for the export password that you
  set when exporting in Bitwarden – not for the master password. After that it
  continues as with the unencrypted JSON, with everything that comes along there; this also applies to
  the export of an organization.
- **Account restricted** is encrypted with the key of your Bitwarden account and can
  only be opened in that account, not by Kennwort either. Kennwort says so and asks for a new
  export as “.json (Encrypted)” with the export type “Password protected” or as “.json”.

This is how Kennwort checks the file, following Bitwarden's own code (`bitwarden/clients` and
`bitwarden/sdk-internal`):

- **Keys**: From the export password and the file's salt, PBKDF2-SHA256 or Argon2id
  makes a key, from which HKDF makes one key for AES-256-CBC and one for HMAC-SHA256.
- **Checks**: Kennwort first checks the HMAC of the check value `encKeyValidation_DO_NOT_EDIT` – if
  it does not match, the password is wrong –, then the HMAC of the content; it decrypts only after
  that. Content whose HMAC does not match despite the right password was changed. Kennwort does not
  read encrypted values without an HMAC (Bitwarden's old type 0).
- **Limits**: The file determines the key derivation. Kennwort reads exactly the values that
  Bitwarden itself imports: PBKDF2 with 5,000 to 2,000,000 iterations, Argon2id with 2 to
  10 passes, 16 to 1,024 MiB of memory and 1 to 16 threads. No Bitwarden writes an export
  below that; above it, the file ends before anything is computed, with a message that names the
  limits. Bitwarden's defaults (PBKDF2 with 600,000 iterations, Argon2id with 32 MiB, six
  passes and four threads) take a few seconds.
- **Password**: It is in the field only until you choose “Open export”, and is never stored,
  logged or uploaded; Kennwort then overwrites keys and decrypted bytes
  with zeros.

As with KDBX, the building blocks come from `@noble`, wrapped in `packages/crypto`. Checks use
Bitwarden's own test vectors, exports that an independent script writes following Bitwarden's
method (PBKDF2 and Argon2id), Bitwarden's own sample files of both kinds,
wrong passwords, changed bytes and randomly damaged files.

## Export { #export }

Under **Settings → Export** you take one vault, or all vaults your device
opens, out of Kennwort – as a backup, for a move or for an auditor.

- **Who**: only owners and admins of the company. Members do not see the item; whoever opens the page
  anyway reads that only owners and admins may export.
- **Audit log first**: Before a single entry goes into a file, your device signs an
  event `export` with scope and format into the [audit log](verwaltung.md#protokoll),
  and the server has to accept it; it accepts it only from owners and admins. Without an entry – for
  example offline – there is no export. So every export is in the audit log with who, what and when.
- **Only what is complete**: As long as a chosen vault is not fully loaded, the page names it and the
  export waits. If a vault does not load at all, export the others one by one. What your device loaded
  but could not read, single entries or a whole vault, is missing from the file: the page says so
  before the export and again after it, with the vault and the number of entries. It also says how many
  entries are in the file only in an older version, because your device could not read the newest one.
- **On the device only**: The file is made in the browser and goes straight to the download; Kennwort
  revokes the address of the file right after the click and overwrites the bytes with
  zeros. Nothing goes to the server except the audit event, neither an entry nor the passphrase.
- **Passphrase**: The Kennwort export and the KDBX file are protected by a passphrase of
  at least 12 characters, which you enter twice. Kennwort does not remember it; the fields are
  empty as soon as you choose “Export”. Without it nobody opens the file, not even Kennwort.

### Export formats { #formate-des-exports }

| Format | For | What is in it | Protection |
| --- | --- | --- | --- |
| Kennwort export (encrypted, recommended) | Kennwort itself, as a backup or for another installation | every entry outside the trash, as it is stored, and [attached files](#dateien-im-export) if you like: all types and fields, history, tags, favorites, one-time codes and passkeys; for each vault its name | Argon2id and XChaCha20-Poly1305 ([F-13](sicherheitsdesign.md#f-13-verschlusselter-export-v1), with files [F-18](sicherheitsdesign.md#f-18-verschlusselter-export-mit-dateien-v1)) |
| KeePass (KDBX 4) | KeePass 2, KeePassXC and anything that reads KDBX | one group per vault; title, username, password, address, notes, one-time code (`otp`), further addresses (`KP2A_URL`), every other field under its name, secret fields protected, tags, earlier passwords, the expiry date as the entry's expiry (start of the day in UTC) and [attached files](#dateien-im-export) if you like | Argon2id (64 MiB, 3 passes) and ChaCha20 |
| CSV in Bitwarden's format | other password managers (Bitwarden, Vaultwarden, Proton Pass and all that read Bitwarden's CSV) | columns `folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp`; the folder is the vault, custom fields and the expiry date are in `fields` as `Name: Value` | **none** |

**The CSV file is not encrypted.** Anyone who opens it sees all passwords,
one-time codes and notes; that is why Kennwort warns clearly and wants it confirmed. Load it
into the other manager right away and delete it afterwards, from Downloads and the trash too. Do not
open it in a spreadsheet: Kennwort writes every value as it is, including a
password that starts with `=`, so that it stays the same in the move – a spreadsheet
could read something like that as a formula.

#### Attached files { #dateien-im-export }

The Kennwort export and KDBX take [attached files](eintraege.md#dateien) along unless you switch that off; the page says how
many there are and how large. A Kennwort export is then called `.kennwort` instead of `.json`. Kennwort loads every file from the
server for it, so keep the page open; if you cancel, leave the page or the app locks, no file is written. The
automatic lock counts the time without input as ever, and the page says how long that is: with many files, touch the
app now and then. A file that
is missing on the server or damaged is named at the end, and everything else is in the export. Files you already
removed from an entry do not come along.

One Kennwort export takes up to 1 GiB and 10,000 files. A KDBX file takes up to 48 MiB of files, since KeePass's database
is written and opened in one piece in memory. If there is more, export vault by vault, or without files. **CSV carries no
files**, and KDBX none of entries with a passkey, which it does not hold at all; the page says how many stay behind. For a complete backup of the company take the
[server backup](backup.md).

What CSV and KDBX do not know is lost on the way or changes its form: neither knows
types, so a card or an SSH key becomes a login with custom fields. Bitwarden's CSV knows
only logins and notes, and custom fields only on one line; a field over several lines (a
private key) or with `: ` in its value therefore goes into the notes with its name. KDBX has
no favorites and a history only for the password. Only the Kennwort
export carries passkeys. So for a move to another Kennwort installation, always take that one.

### Importing again { #wieder-importieren }

The Kennwort export is a format like any other under **Import**: choose “Kennwort export”,
the file and its passphrase. Every entry comes back as it was, with all
fields, history, tags and favorites; the name of its vault becomes its folder and optionally a
tag. The export does not take along “To change” marks after someone left; they name people
of the old company. A wrong passphrase ends with “The passphrase does not match this export”,
an export from a newer version of Kennwort with the note to update Kennwort. Kennwort also reads
KDBX and CSV back in, through “KeePass / KeePassXC” and “Bitwarden” with the format “Bitwarden (CSV)”.

Files from a `.kennwort` export are encrypted anew and uploaded while you keep the page open. If the company's storage is
full, a file is too large for this server or damaged, the entry arrives without it and the page names it. If you cancel or
the app locks, what is imported so far stays, and the page says how much that is. Import the same file again for the
rest: Kennwort marks and skips what is already there. An entry with more than ten files may have been saved with the
first of them only; delete it before you import again, or it is skipped as well.

The file of the encrypted export without files is one line of JSON that says what it is and otherwise reveals
nothing in plaintext:

```json
{"kennwort":"export","version":1,"data":"AW0Jv4yYw8HECDKOAwbr…"}
```

`data` is the ciphertext according to [F-13](sicherheitsdesign.md#f-13-verschlusselter-export-v1) in
Base64url. As with the import, Kennwort checks version and length before it computes the key
derivation; a damaged or foreign file ends with a message, never with a crash – the
fuzzing also checks this reader with random and randomly changed files.

Kennwort writes the KDBX file following the structure that KeePassXC reads (`Kdbx4Writer.cpp`), with
the same building blocks from `@noble` as the reader; every export is tested with Kennwort's own
reader and, where installed, with `keepassxc-cli`.
