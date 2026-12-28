---
title: Cryptography
description: >-
  How Kennwort encrypts, explained in plain language: post-quantum protection with X-Wing,
  XChaCha20-Poly1305, Argon2id with a Secret Key, signed memberships, a comparison with
  Bitwarden, 1Password and Passbolt, and the limits.
---

# Cryptography { #kryptografie }

This page explains what is special about Kennwort's encryption, and why. It summarizes the
[security design](sicherheitsdesign.md), which defines the formats and protocols
authoritatively; where an identifier such as F-02 or P-06 appears here, you find the details there.

!!! warning "Not yet externally audited"
    The releases so far are for trying out, and no independent audit has examined the code. An
    external audit is planned before the public release. Everything below describes how Kennwort is built
    and how it checks itself, not the verdict of an auditor. Scope and risks for such an audit are in the
    [overview for auditors](pruefung.md).

## The guiding idea: the server is not trusted { #die-leitidee-der-server-ist-nicht-vertrauenswurdig }

Most password managers encrypt end-to-end. But the study by ETH Zurich and USI
(Scarlata, Torrisi, Backendal, Paterson: “Zero Knowledge (About) Encryption”, USENIX Security 2026)
has shown that this alone is not enough: with Bitwarden, LastPass, Dashlane and 1Password, a hacked or
malicious server could still substitute keys, add members,
swap fields or force old, weaker algorithms
([report at iTnews](https://www.itnews.com.au/news/researchers-find-critical-vulnerabilities-in-cloud-based-password-managers-623661)).

Kennwort has been built against exactly this server from the start. It stores entries and vaults
only encrypted and signed, plus public keys and the signed names of the company and its members, which it can
read; everything that decides about access is checked by your device
itself. The study and Kennwort's own features led to a catalog of 27 attacks
(E-01 to E-27), and each of them runs as a test against a test server that lies on purpose
([Attacks as tests](sicherheitsdesign.md#angriffe-als-tests)).

## The algorithms { #die-verfahren }

Only standardized algorithms, nothing invented here:

| What for | Algorithm | Standard |
| --- | --- | --- |
| Encrypting entries and keys | XChaCha20-Poly1305 (256-bit key, 192-bit nonce) | RFC 8439, draft-irtf-cfrg-xchacha |
| Wrapping keys to people | X-Wing: X25519 and ML-KEM-768 together | draft-connolly-cfrg-xwing-kem, FIPS 203 |
| Signing | Ed25519, verified strictly according to RFC 8032 | RFC 8032 |
| Deriving from the passphrase | Argon2id (64 MiB, 3 passes), plus the Secret Key | RFC 9106 |
| Deriving keys | HKDF-SHA-512 | RFC 5869 |
| Hashes | SHA-512, SHA-512/256 | FIPS 180-4 |
| Passkeys for websites | ECDSA P-256 (ES256), deterministic according to RFC 6979 | FIPS 186-5, WebAuthn Level 3 |

All of them come from the `@noble` libraries by Paul Miller (`@noble/ciphers`, `@noble/curves`,
`@noble/hashes`, `@noble/post-quantum`): pure TypeScript without further dependencies. Kennwort has
no implementation of its own of any algorithm ([Building blocks](sicherheitsdesign.md#bausteine)).

## What is good about it { #was-daran-gut-ist }

### Post-quantum protection against “store now, decrypt later” { #post-quanten-schutz-gegen-jetzt-speichern-spater-entschlusseln }

Whoever records encrypted data or steals a database today can keep it until there is
a quantum computer that breaks X25519 or RSA. For a password manager this is not a
thought experiment: many logins stay valid for years.

Kennwort wraps every vault key and every key it gives to a person with
**X-Wing**, a combination of the proven X25519 and the post-quantum algorithm
**ML-KEM-768** (FIPS 203). The wrapping is as secure as the stronger of the two parts: if
ML-KEM turns out to be attackable one day after all, X25519 still protects, and against a quantum computer
ML-KEM protects ([F-02](sicherheitsdesign.md#f-02-an-einen-offentlichen-schlussel-verpackt-v1)). Symmetric
encryption with 256-bit keys is considered sufficiently quantum-safe anyway.

The signatures (Ed25519) are not quantum-safe: a future quantum computer could forge
signatures, but could not retroactively read any data that is encrypted today. The latter is the danger
that “store now, decrypt later” is about.

### XChaCha20-Poly1305 bound to its place (AAD) { #xchacha20-poly1305-mit-bindung-an-den-ort-aad }

Every ciphertext is authenticated: whoever changes a bit gets an error instead of altered
data. The long nonce of XChaCha20 (192 bits) can safely be chosen at random. In addition,
every ciphertext includes its place in the check, the **AAD**: for an entry, the vault, entry and
version. If the server moves a ciphertext to another entry, another vault or to
an old version, it cannot be opened there
([F-01](sicherheitsdesign.md#f-01-geheimtext-v1), [P-09](sicherheitsdesign.md#p-09-eintrage-speichern-und-lesen)).

All fields of an entry, including title and address, are in **one** ciphertext. There is no
field that the server could read individually or swap for another, and no address in
plaintext that it could redirect to its own domain (E-11, E-14).

### Argon2id and the Secret Key { #argon2id-und-der-secret-key }

From your passphrase, Kennwort derives a key with **Argon2id** and then mixes in the
**Secret Key**, one per account, the same on all your devices: 128 random bits that are only on your devices and on the recovery
kit, never on the server ([F-05](sicherheitsdesign.md#f-05-ableitung-aus-der-passphrase-v1)). Whoever steals the
database therefore has to guess not only the passphrase but also 128 bits of randomness, which is
practically impossible. The method follows the idea that 1Password introduced as “Two-Secret Key
Derivation”.

The parameters of Argon2id are a fixed part of the format version and are not in the database. So a
server cannot secretly lower them to make guessing easier (E-18), unlike in
the ETH study with products that let the server tell them the number of iterations.

When you sign in, the server gets neither the passphrase nor the Secret Key nor a key derived from them, only
a signature with a separate sign-in key (E-24).

### Signed memberships { #unterschriebene-mitgliedschaften }

Who is in a vault is recorded in a **membership log**: a hash chain in which every
entry is signed by a manager with Ed25519. On every fetch, your device checks the
whole chain: without gaps, in the right order, every signature valid, every signer a manager
at that point in time ([P-06](sicherheitsdesign.md#p-06-mitgliedschafts-log)). The server
therefore cannot secretly add anyone, leave out an entry or show different members
different states without it being noticed (E-06, E-07, E-08).

Kennwort never takes public keys raw from the server, but only from a certificate signed by the
**company root key**. This way the server cannot substitute its own
key when something is shared (E-05, E-10;
[P-07](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate)). A device learns the root key
on first contact (TOFU); all members confirm a later change with
a comparison code.

### No rollback to old states { #kein-zuruckspielen-alter-stande }

A server that cannot forge could try to show an old, genuine state: a
password from before the change, a log from before a colleague left. Against this, every
device remembers the account state last seen, with the position of every membership log, and, as long as it
is open, the highest version of each entry; it rejects anything older. The web app also keeps the entry
versions in its offline copy, so they count after a reload too; the extension and the command line forget them on
closing (E-07, E-13, E-15;
[P-21](sicherheitsdesign.md#p-21-sync), [P-22](sicherheitsdesign.md#p-22-offline-kopie)). The
web app itself, too, only accepts a release newer than the one it has already checked.

To be honest: the server can withhold a completely new entry, one that a device has never seen, from that
device; no client can notice that.

### No backward compatibility that weakens { #keine-ruckwartskompatibilitat-die-schwacht }

Every format starts with a version number, and a client never falls back to an older one
because the server demands it. An unknown version is an error, not an invitation to fall back
(E-17, E-19; [Formats](sicherheitsdesign.md#formate)).

### Signed, rebuildable web app { #signierte-nachbaubare-web-app }

A web app has a basic problem: the server you do not trust also delivers the code. Kennwort
reduces this with a service worker: every release has a manifest with the SHA-256 of every file,
signed with the release key. The service worker activates an update only if the
signature and all hashes are right and the release is newer than the current one. A malicious server can
still replace the service worker itself, and the first visit is unchecked
([P-16](sicherheitsdesign.md#p-16-ausgelieferter-code), [Updates](updates.md)). The build is
reproducible: anyone can rebuild a commit and compare it byte for byte with
the published manifest using `bun run reproducible`. The extension and the app bring their code in the
signed package anyway.

### Unlocking with a passkey (PRF) { #entsperren-mit-passkey-prf }

In the web app, a passkey can unlock instead of the passphrase. For this, Kennwort uses the
**PRF extension** of WebAuthn Level 3: for a random salt, the passkey delivers a secret
value from which your device derives the key that protects your account key
([P-03](sicherheitsdesign.md#p-03-entsperren)). The server gets only the account key encrypted this way
and the ID of the passkey, never the PRF value. Passphrase and Secret Key keep working
alongside it ([Account and unlocking](konto.md)).

### Few, audited building blocks and strict tests { #wenige-geprufte-bausteine-und-strenge-tests }

- **Only `@noble/*`** in `packages/crypto`. `@noble/ciphers`, `@noble/curves` and `@noble/hashes`
  were audited by Cure53 and others; according to its README, Argon2 in `@noble/hashes` was outside
  the scope of the audit, and `@noble/post-quantum` has, by its own account, not been independently
  audited yet. That is why ML-KEM is combined with X25519 and not used alone.
- **Test vectors** that are created independently of the code under test: for example with libsodium and
  `node:crypto`, X-Wing against the vectors of the draft, Ed25519 against RFC 8032.
- **Property tests** that play through random inputs (for example: what was wrapped unwraps
  again; every change to the ciphertext fails).
- **Mutation tests with a threshold of 100%** for `packages/crypto` and `packages/core` (Stryker, nightly): every
  small change to the code that no test notices makes the run fail.
- **27 attacks as tests**, and a test fails if one is missing from the catalog.

## In comparison { #im-vergleich }

The others are mature, widely used products with external audits; Kennwort does not have one yet.
The comparison is based on their public documents (as of 23 November 2026) and concerns only the
cryptography.

| | Kennwort | Bitwarden | 1Password | Passbolt |
| --- | --- | --- | --- | --- |
| Symmetric | XChaCha20-Poly1305 | AES-256-CBC with HMAC-SHA256 | AES-256-GCM | OpenPGP |
| Keys to people | X-Wing (X25519 + ML-KEM-768) | RSA-2048 | RSA | OpenPGP (RSA or ECC) |
| Post-quantum protection of the data | yes, for every shared key | no statement found | hybrid ML-KEM in the TLS transport, not for the vault keys | no statement found |
| Passphrase | Argon2id and 128-bit Secret Key | PBKDF2-SHA256 (default) or Argon2id | PBKDF2-HMAC-SHA256 and 128-bit Secret Key | OpenPGP passphrase of the private key |
| Malicious server (ETH study) | all 27 attacks of its own catalog as tests | attacks found | attacks found | not examined |
| External audit | none yet | yes, regularly | yes, regularly | yes (Cure53) |

- **Bitwarden** encrypts with AES-256-CBC and HMAC, derives with PBKDF2 by default
  (Argon2id on request) and shares organization keys through RSA-2048
  ([Encryption at Bitwarden](https://bitwarden.com/help/what-encryption-is-used/),
  [white paper](https://bitwarden.com/help/bitwarden-security-white-paper/)). Equivalent: end-to-end,
  open source, can be self-hosted. The ETH study found the most attacks by a
  malicious server with Bitwarden.
- **1Password** invented the Secret Key, which has the same name here; on this point Kennwort is level with it, not better
  ([Security Design](https://agilebits.github.io/security-design/1Password_Security_Design.pdf)).
  Since 2026, 1Password has protected the connection with hybrid ML-KEM
  ([blog](https://1password.com/blog/post-quantum-cryptography)) and offers ML-DSA passkeys
  ([blog](https://1password.com/blog/post-quantum-passkeys)). 1Password is not open source and
  cannot be self-hosted.
- **Passbolt** relies on OpenPGP, since version 5 also for encrypted metadata
  ([white paper v5.10](https://www.passbolt.com/docs/files/security_white_paper_-_passbolt_pro_edition_v5.10_-_(march_2026_-_rev10).pdf),
  [encrypted metadata](https://www.passbolt.com/docs/development/resources/v5-encrypted-metadata/)).
  OpenPGP is old and proven, but large and with many variants; Kennwort uses few, modern
  algorithms with fixed parameters. Passbolt is open source, can be self-hosted and is externally audited.

## Limits { #grenzen }

- **No external audit.** Until then, please do not rely on it for real passwords; if you already do, keep a second copy.
- **The app for the phone is at an early stage.** The Android app builds on an alpha of Tauri 3, has no
  release yet, and the iOS app has not been built ([Phone and app](handy.md)).
- **Signatures are not quantum-safe** (Ed25519), see above.
- **The web app comes from the server:** the first visit is unchecked, and a malicious server can replace the
  service worker ([P-16](sicherheitsdesign.md#p-16-ausgelieferter-code)).
- **First contact (TOFU):** A device learns the company root key on first contact with the
  server.
- **Names from before this version:** The company key signs a member's name together with
  their keys ([F-06 v2](sicherheitsdesign.md#f-06-schlusselbundel-und-zertifikat-v1-und-v2)),
  so that the server cannot give it to any other account. Accounts that were confirmed earlier do not have
  a signed name yet; they appear everywhere with “(name unconfirmed)” until an owner or
  admin adds the name under [Team → Members](team.md#mitglieder). Kennwort does not detect
  letters from different scripts that look the same; it rejects invisible characters and characters
  that change the writing direction.
- **Withholding new entries:** The server can conceal what a device has never seen.
- **Replaying an earlier certificate:** The server can show a device that does not know the newer
  one the earlier certificate of an account, that is, its earlier signed name or its earlier role,
  never the name of another account ([P-07](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate),
  residual risks).
- **Signing in with a passphrase is slowed down per origin:** After five failed attempts in 15 minutes, only
  whoever made them has to wait (their address, with IPv6 their /64), not the account. Whoever has many addresses
  gets correspondingly more attempts; even so, the sign-in key cannot be guessed without the Secret
  Key (128 bits). A new device can be locked out for 15 minutes by someone who shares its address,
  for example in the same office network; a device that was already signed in cannot
  ([P-02](sicherheitsdesign.md#p-02-anmelden)).
- **Outside the model:** Malware on the unlocked device, an attacker holding the
  unlocked device, a compromised browser or a compromised
  operating system ([Threat model](sicherheitsdesign.md#bedrohungsmodell)).
- **Release key:** Until the real signing keys have been generated, the builds sign with a test key.
