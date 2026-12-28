---
title: Security design
description: >-
  How Kennwort encrypts: the threat model with a malicious server, the key hierarchy, every
  format with its version and all protocols from account to emergency access – and what the server sees.
---

# Security design { #sicherheitsdesign }

This document defines how Kennwort encrypts, signs and verifies. It is the specification for
`packages/crypto`, `packages/core` and sync: code that deviates from it is a bug, and a
change to a format needs a new format version and new test vectors. The why is in the
[project plan](plan.md); the how is here. Auditors find a short way in under
[Overview for auditors](pruefung.md).

The guiding idea: **the server is not trusted.** It stores and distributes entries
and vaults only encrypted and signed, plus public keys and the signed names of company and members,
which it can read ([P-15](#p-15-was-der-server-sieht)). Everything that decides about access is checked by the client
itself.

### Names in the interface { #namen-in-der-oberflache }

This document and the code use the protocol names. The interface and the guide call the same
things by these names ([Account and unlocking](konto.md#das-recovery-kit)):

| Here | In the interface |
| --- | --- |
| Recovery kit | recovery kit |
| Secret Key | Secret Key: one per account, the same on all devices |
| Recovery Key | Recovery Key |
| Company recovery, the company's recovery key | company recovery and the key for it |
| Company root key | company key |
| Account Key (AK) | only paraphrased: your account's keys |
| Ciphertext | encrypted data |

## Threat model { #bedrohungsmodell }

### Who attacks { #wer-angreift }

| Attacker | Can | Cannot |
| --- | --- | --- |
| **Malicious server** (hacked, coerced or run by a malicious operator) | forge, omit or swap any response, replay old responses, show different things to different clients, create accounts and invitations, ignore waiting times and retrieval limits | read ciphertexts or change them unnoticed, forge signatures, give access to clients with valid keys |
| **Database thief** | read everything the server stores, and guess offline | guess a passphrase without the Secret Key |
| **Network** | read along where TLS is missing | more than the server (TLS is an addition, not load-bearing) |
| **Whoever has the locked device or a copy of its browser profile** | read server, account ID and Secret Key there and try passphrases at the server; with the database, or after planting a server of their own and one attempt to unlock, guess offline | get AK or read an entry without the passphrase ([P-03](#p-03-entsperren)) |
| **Whoever has the locked phone with fingerprint or face turned on** | what the row above says; present a finger or a face to the sensor until Android locks it out | open the box without a strong biometric check that this phone's Keystore accepts ([P-30](#p-30-entsperren-mit-biometrie)) |
| **Phishing page** | ask for filling, cover menus | get anything filled in without an exact host match and a click |
| **Someone else's pairing link** (someone registers a pairing themselves and sends its link or QR code) | open and prefill the “Add device” dialog on the real origin, send the device code along | get AK or Secret Key without the person entering the device code and their passphrase themselves ([P-04](#p-04-neues-gerat)) |
| **Former member** | keep what they have already decrypted | read new entries and new vault keys |
| **Identity provider (OIDC)** | create accounts | decrypt, issue sessions or give access |

Outside the model: malware on the unlocked device, an attacker with the unlocked
device in their hands, a compromised browser or operating system installation, and the first
encounter with the company root key (TOFU, see [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)).

### Attack catalog based on the ETH study { #angriffskatalog-nach-der-eth-studie }

The study by ETH Zurich and USI (Scarlata, Torrisi, Backendal, Paterson: “Zero Knowledge
(About) Encryption”, USENIX Security 2026) shows how a malicious server attacks Bitwarden, LastPass,
Dashlane and 1Password. Its attacks fall into four classes: key escrow
through recovery, organizations and SSO; unchecked public keys when
sharing; weaknesses in the encryption of individual entries (swapped fields, moved
ciphertexts, unprotected metadata); and backward compatibility, through which the server forces old,
weaker schemes.

From this, Kennwort keeps its own catalog of 27 attacks, extended by the attacks that only
become possible through Kennwort's features (device approval, one-time links, OIDC). Each
protocol below names which ones it defends against; the malicious test server (K-206, K-701) replays each one as a
test. The classes and mechanisms follow the published summaries of the study.

| No. | Class | The server's attack |
| --- | --- | --- |
| E-01 | Key escrow | secretly enrolls an account in an account recovery whose key it knows |
| E-02 | Key escrow | enrolls an account in a company or organization it controls and has keys wrapped for itself |
| E-03 | Key escrow | poses as an SSO key service and delivers or receives the Account Key |
| E-04 | Key escrow | grants an attacker emergency access or shortens the waiting time |
| E-05 | Public keys | swaps a member's public key for its own when sharing |
| E-06 | Public keys | secretly adds a member to a vault |
| E-07 | Public keys | omits entries of the membership log, swaps them, inserts unsigned ones or replays an old state |
| E-08 | Public keys | shows different logs to different members (fork) |
| E-09 | Public keys | registers a device of the attacker in the account |
| E-10 | Public keys | swaps the company root key or the company recovery key |
| E-11 | Entries | swaps fields within an entry (password and note, URL and title) |
| E-12 | Entries | moves ciphertexts between entries or vaults |
| E-13 | Entries | replays an old version of an entry |
| E-14 | Entries | reads or changes unprotected metadata, such as the URL, so that filling happens on its domain |
| E-15 | Entries | deletes or hides entries unnoticed |
| E-16 | Entries | slips in an entry key or vault key it knows, so that new data is encrypted with it |
| E-17 | Backward compatibility | forces an old, unauthenticated encryption format |
| E-18 | Backward compatibility | lowers the parameters of the key derivation to make the passphrase easier to guess |
| E-19 | Backward compatibility | forces an old protocol version, such as one without signature checks |
| E-20 | Sharing outside | reads a one-time link or retrieves it more often than allowed |
| E-21 | Sharing outside | slips in entries during import or export, or reads them along the way |
| E-22 | Delivered code | delivers a manipulated web app |
| E-23 | Traceability | forges or truncates the audit log |
| E-24 | Sign-in | captures the passphrase at sign-in, or something with which it can guess it |
| E-25 | Devices | redirects the approval of a new device to its own key |
| E-26 | Leaving | keeps giving a member who has left access to new data |
| E-27 | Sign-in | gains access through claims in the ID token (role, rights) without a manager or certificate |

### Coverage of the project plan { #abdeckung-des-projektplans }

Every row of the threat model and every rule of the cryptography from the project plan has a
protocol here. A test (`scripts/security-design.test.ts`) keeps this table in step with the project
plan.

| From the project plan | Protocols | Attacks |
| --- | --- | --- |
| Database stolen | [P-01](#p-01-konto-anlegen), [P-03](#p-03-entsperren), [P-15](#p-15-was-der-server-sieht) | E-18, E-24 |
| Decrypting later with a quantum computer | [F-02](#f-02-an-einen-offentlichen-schlussel-verpackt-v1), [P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen) | – |
| Server secretly adds someone to a vault | [P-06](#p-06-mitgliedschafts-log) | E-06, E-07, E-08 |
| Server slips in a foreign public key | [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), [P-08](#p-08-einladung) | E-05, E-10 |
| Server swaps entries or replays old states | [P-09](#p-09-eintrage-speichern-und-lesen) | E-11, E-12, E-13, E-14, E-15, E-16 |
| Server delivers a manipulated web app | [P-16](#p-16-ausgelieferter-code) | E-22 |
| Phishing page wants autofill | [P-17](#p-17-ausfullen) | E-14 |
| Clickjacking on the autofill menu (DEF CON 2025) | [P-17](#p-17-ausfullen) | – |
| Supply chain in the client | [P-16](#p-16-ausgelieferter-code) | E-22 |
| SSO account taken over | [P-02](#p-02-anmelden), [P-03](#p-03-entsperren), [P-25](#p-25-anmeldung-uber-openid-connect) | E-03, E-27 |
| Employee leaves the company | [P-11](#p-11-austritt-und-schlusselwechsel) | E-26 |
| Malware on the device | [P-03](#p-03-entsperren) (locking, keys only in memory) | – |
| Someone else opens the phone's fingerprint unlocking | [P-30](#p-30-entsperren-mit-biometrie) | E-01, E-07 |
| Password stays in the clipboard on the phone | [P-17](#p-17-ausfullen) | – |
| Trying out sign-ins | [P-02](#p-02-anmelden) | E-24 |
| Breach check reveals passwords | [P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung) | E-14 |
| AAD | [F-01](#f-01-geheimtext-v1), [P-09](#p-09-eintrage-speichern-und-lesen) | E-11, E-12, E-13 |
| Signed membership log | [P-06](#p-06-mitgliedschafts-log) | E-06, E-07, E-08 |
| Company root key | [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate) | E-02, E-05, E-10 |
| Leaving | [P-11](#p-11-austritt-und-schlusselwechsel) | E-26 |
| New device | [P-04](#p-04-neues-gerat) | E-09, E-25 |
| Login by passkey/SSO | [P-02](#p-02-anmelden), [P-25](#p-25-anmeldung-uber-openid-connect) | E-24, E-27 |
| Symmetric | [F-01](#f-01-geheimtext-v1) | E-17 |
| Wrapping keys | [F-02](#f-02-an-einen-offentlichen-schlussel-verpackt-v1) | E-05, E-16 |
| Signatures | [F-03](#f-03-signatur-v1) | E-07, E-19 |
| Passphrase | [F-05](#f-05-ableitung-aus-der-passphrase-v1), [P-03](#p-03-entsperren) | E-18 |
| Unlocking | [P-03](#p-03-entsperren) | E-03 |
| Derivation | [F-04](#f-04-kodierung-und-ableitung) | – |

### Attacks as tests { #angriffe-als-tests }

A test server that lies on purpose (`packages/core/src/adversary/`) replays the attacks: it
wraps an honest server or `fetch` and changes what that one answers. Each test
names its attack, and the client must reject it and say why.

For each of the 27 attacks, the table names the tests with their path in the repository;
`scripts/security-design.test.ts` fails if an attack is missing or a named path
does not exist.

| No. | Tests | What the client reports |
| --- | --- | --- |
| E-01 | `packages/core/src/adversary/rekey.test.ts`, `packages/core/src/membership/verify-log.rekey.test.ts`, `apps/server/src/account/rekey.test.ts`, `apps/server/src/adversary/recovery-attacks.test.ts` | after a kit in someone else's hands: invalid, not certified, key change due, rollback; a recovery key the server slips in gets no deposit; an AK wrapped by the server does not open |
| E-02 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/invitation.test.ts`, `packages/core/src/membership/members.enrolled.test.ts`, `apps/server/src/adversary/oidc-attacks.test.ts` | MAC does not match; through the identity provider only an account without a certificate until the codes are compared |
| E-03 | `apps/server/src/adversary/oidc-attacks.test.ts`, `e2e/oidc.spec.ts` | no session, no key: the identity provider is not a key service |
| E-04 | `packages/core/src/adversary/emergency.test.ts`, `packages/client/src/emergency/emergency.test.ts` | waiting time running, objected to, not one's own request, replayed |
| E-05 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/root-check.test.ts`, `packages/core/src/adversary/emergency.test.ts`, `apps/server/src/account/emergency.test.ts`, `packages/core/src/adversary/name-swap.test.ts`, `apps/server/src/adversary/name-attacks.test.ts`, `apps/web/src/members/certificate-rollback.test.ts`, `apps/web/src/members/certificate-pin.test.ts`, `apps/web/src/members/certificate-forged-pin.test.ts`, `apps/web/src/members/certificate-renewed-pin.test.ts`, `apps/web/src/members/certificate-old-keys-pin.test.ts`, `apps/web/src/members/enrolled-old-keys-pin.test.ts` | uncertified author, not for me; swapped names: the signed name stays with the key, one that is only claimed is shown as “Name unconfirmed”; an earlier certificate replayed (name, role): invalid |
| E-06 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/account-deletion.test.ts`, `packages/core/src/adversary/handover.test.ts`, `packages/core/src/membership/vault-life.test.ts`, `apps/server/src/adversary/vault-life-attacks.test.ts` | not a manager, wrong signature; also for renaming and deleting a vault |
| E-07 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/account-deletion.test.ts`, `packages/core/src/adversary/handover.test.ts`, `apps/web/src/session/offline-unlock.test.ts`, `apps/extension/src/account/popup-restart.test.ts`, `apps/server/src/adversary/passphrase-attacks.test.ts`, `apps/server/src/adversary/forgotten-passphrase-attacks.test.ts`, `apps/web/src/session/session-passphrase.test.ts`, `packages/core/src/account/change-passphrase.test.ts`, `packages/core/src/account/renew.test.ts`, `apps/web/src/session/recover.known-state.test.ts`, `apps/extension/src/account/popup-account.test.ts`, `apps/cli/src/account.test.ts`, `apps/server/src/adversary/vault-life-attacks.test.ts`, `apps/web/src/vaults/vault-life.test.ts` | gap, rollback, newer or unknown epoch; replayed name, faked or withdrawn deletion of a vault; a retired wrapped AK after a new passphrase: retired, stays locked |
| E-08 | `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/epoch-order.test.ts`, `packages/core/src/adversary/handover.test.ts`, `packages/core/src/account/merge-fork.test.ts` | fork, older epoch, not an editor |
| E-09 | `packages/core/src/adversary/catalog.test.ts`, `apps/web/src/pairing/pairing.test.ts`, `apps/server/src/auth/pairing.test.ts`, `apps/server/src/adversary/pairing-attacks.test.ts`, `apps/web/src/account/add-device-page.test.tsx`, `apps/web/src/recovery/recovery.test.ts` | a device of the server gets no AK: the fingerprint from the QR code does not match, the package does not open without the pairing secret. A device whose link someone sends does not get one either: wrong device code, wrong passphrase, no package before the confirmation. Kennwort has no device keys that anything would be shared to; sharing goes only to certified account keys (E-05) |
| E-10 | `packages/core/src/adversary/eth.test.ts`, `apps/server/src/adversary/root-attacks.test.ts`, `packages/core/src/membership/root-change.test.ts`, `packages/core/src/membership/verify-log.root.test.ts`, `apps/server/src/account/root.test.ts` | uncertified signer, fork, replaced root key |
| E-11 | `packages/core/src/adversary/catalog.test.ts` | wrong signature: all fields are in one ciphertext, there is no field to swap |
| E-12 | `packages/core/src/adversary/eth.test.ts`, `apps/server/src/adversary/http-attacks.test.ts`, `packages/crypto/src/attachment.test.ts`, `apps/server/src/adversary/attachment-attacks.test.ts`, `packages/core/src/sync/attachment.test.ts` | wrong signature, different vault |
| E-13 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/tombstone.test.ts`, `apps/server/src/adversary/http-attacks.test.ts`, `apps/web/src/entries/entry-store-offline.test.ts`, `apps/web/src/entries/entry-store-trash.test.ts`, `packages/client/src/entries/device-merge.test.ts`, `packages/core/src/sync/share.test.ts`, `apps/extension/src/account/popup-restart.test.ts`, `packages/crypto/src/attachment.test.ts` | rollback; a deleted entry that the server replays: rollback or `deleted` |
| E-14 | `packages/core/src/adversary/catalog.test.ts`, `packages/client/src/autofill/matches.test.ts`, `packages/client/src/autofill/choose.test.ts` | on the wire no title, no URL, no name; a changed URL: wrong signature; filling goes only by the URL from the decrypted content |
| E-15 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/tombstone.test.ts`, `apps/server/src/adversary/http-attacks.test.ts`, `apps/web/src/entries/entry-store-offline.test.ts`, `apps/web/src/entries/entry-store-trash.test.ts`, `packages/crypto/src/attachment.test.ts`, `apps/server/src/adversary/attachment-attacks.test.ts` | missing; also a withheld tombstone, an invented one: wrong signature, not an editor |
| E-16 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/emergency.test.ts`, `packages/core/src/membership/emergency-open.test.ts`, `packages/crypto/src/attachment.test.ts` | wrong signature, commitment does not match, not in the log |
| E-17 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/import/bitwarden-protected.test.ts`, `packages/crypto/src/attachment.test.ts`, `packages/core/src/sync/attachment.test.ts` | wrong signature with a different version byte; Bitwarden EncString without HMAC: not supported |
| E-18 | `packages/core/src/adversary/catalog.test.ts`, `packages/crypto/src/passphrase.test.ts` | – the parameters belong to the format version; the client does not read what the server says about them |
| E-19 | `packages/core/src/adversary/eth.test.ts` | wrong signature |
| E-20 | `apps/server/src/adversary/link-attacks.test.ts`, `packages/crypto/src/one-time-link.test.ts`, `apps/server/src/links/links.test.ts` | key and content never at the server; does not match; delivered more often, it still opens – residual risk, see [P-18](#p-18-einmal-links) |
| E-21 | `packages/core/src/adversary/catalog.test.ts`, `apps/web/src/export/export.test.ts` | a slipped-in entry is not certified and does not end up in the export; import and export run only in the client, only the audit event goes to the server |
| E-22 | `apps/web/src/sw/worker.test.ts`, `apps/web/src/sw/worker.review.test.ts`, `apps/web/src/sw/server-paths.test.ts`, `e2e/pwa.spec.ts` | wrong hash, wrong signature, missing file, older release |
| E-23 | `packages/core/src/audit/chain.test.ts`, `packages/core/src/audit/stretch.test.ts`, `packages/core/src/audit/evidence.test.ts`, `packages/core/src/audit/replaced-key.test.ts`, `packages/core/src/account/audit-seen.test.ts`, `apps/server/src/audit/audit.test.ts`, `apps/web/src/audit/audit-page.test.tsx`, `apps/web/src/audit/audit-seen.test.tsx`, `apps/web/src/audit/audit-live.test.tsx` | see [P-20](#p-20-audit-log) |
| E-24 | `packages/core/src/adversary/catalog.test.ts`, `apps/server/src/auth/auth.test.ts` | – the server gets only the account ID and a signature, never the passphrase, the Secret Key or a key derived from them |
| E-25 | `packages/core/src/adversary/catalog.test.ts`, `packages/core/src/account/pairing.test.ts`, `apps/web/src/pairing/pairing.test.ts` | not authentic, different account state, different account |
| E-26 | `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/epoch-order.test.ts`, `packages/core/src/membership/rotation.test.ts`, `apps/server/src/sync/rotation-routes.test.ts`, `apps/web/src/offline/local-copy.test.ts` | key change due, key withheld, newer epoch, not an editor |
| E-27 | `apps/server/src/adversary/oidc-attacks.test.ts` | only an account without a certificate, no vault |

None of the 27 is dropped: features that Kennwort builds differently from the products studied (no
keys per device, no SSO key service, no iteration count from the server) have a test that
shows that the attack comes to nothing. The study numbers its attacks by vendor; the
mapping to this catalog follows the published summaries, because the paper could not be
retrieved in the loop's environment.

While building the test server, it turned out that the client did not check an author's certificate against the
company root key and the log; that has been fixed (E-05).

## Building blocks { #bausteine }

Only standardized schemes from `@noble/*`, nothing home-made:

| Purpose | Scheme | Source | Library |
| --- | --- | --- | --- |
| Symmetric | XChaCha20-Poly1305, 256-bit key, 192-bit nonce | RFC 8439, draft-irtf-cfrg-xchacha | `@noble/ciphers` |
| Hybrid KEM | X-Wing: X25519 + ML-KEM-768 | draft-connolly-cfrg-xwing-kem, FIPS 203 | `@noble/post-quantum` |
| Signatures | Ed25519 | RFC 8032 | `@noble/curves` |
| Passkeys for websites | ECDSA P-256 with SHA-256 (ES256), k per RFC 6979 | FIPS 186-5, RFC 6979, WebAuthn Level 3 | `@noble/curves` |
| Derivation | HKDF-SHA-512 | RFC 5869 | `@noble/hashes` |
| Passphrase, phishing warning, export, one-time links | Argon2id | RFC 9106 | `@noble/hashes` |
| Hash | SHA-512, SHA-512/256; SHA-256 only for release manifests (like Subresource Integrity) | FIPS 180-4 | `@noble/hashes` |
| Breach check | SHA-1, only as the name under which Pwned Passwords lists a password, never for protection ([P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung)) | FIPS 180-4, Have I Been Pwned API v3 | `@noble/hashes/legacy` |
| Randomness | `crypto.getRandomValues` | Web Crypto | via `@noble/hashes/utils` |

## Formats { #formate }

Every format starts with a byte for its version. A client reads only versions it
knows and never falls back to an older one because the server demands it: an unknown or
discontinued version is an error, not an invitation to fall back (E-17, E-19). New versions
come with new test vectors; old ones stay readable until a client converts them to
the new one at the next write.

### F-04 Encoding and derivation { #f-04-kodierung-und-ableitung }

- **Encoding** `enc(t₁, …, tₙ)`: each part as a 4-byte length (big endian) and its bytes.
  Strings as UTF-8 in NFC (only well-formed ones; a lone surrogate is an error), numbers as 8 bytes big endian, IDs as their 16 bytes (UUIDv7).
  This makes every sequence of parts unambiguous, and no part can spill over into another.
- **Context**: every use carries a label `kennwort/<purpose>/v<n>` as its first part;
  the same key used for two purposes never yields the same input.
- **Derivation**: `kdf(ikm, salt, purpose, …) = HKDF-SHA-512(ikm, salt, info = enc(purpose, …), L = 32)`.
- **Fingerprint** of a public key bundle: `SHA-512/256(enc("kennwort/fp/v1", xwingPk, edPk))`;
  shown as a comparison code of 12 groups of 5 digits: the 32 bytes as a number (big endian)
  modulo 10⁶⁰, padded with leading zeros to 60 digits (`comparisonCode` in
  `packages/crypto/src/fingerprint.ts`, test vectors in `packages/crypto/vectors/rekey-v1.json`).
  That is a good 199 bits; whoever searches for a bundle that shows the same code needs about 2¹⁹⁹ attempts,
  unlike with the six digits of the comparison code of a pairing (P-04), which a one-time secret
  protects in addition. For keys that stand alone:
  root key `SHA-512/256(enc("kennwort/fp-root/v1", edPk))`, company recovery key
  `SHA-512/256(enc("kennwort/fp-recovery/v1", xwingPk))`.

### F-01 Ciphertext v1 { #f-01-geheimtext-v1 }

```text
0x01 ‖ nonce (24 bytes, random) ‖ XChaCha20-Poly1305(key, nonce, plaintext, aad) (n + 16 bytes)
aad = enc("kennwort/box/v1", purpose, context₁, …, contextₙ)
```

The context binds the ciphertext to its place: for an entry, vault ID, entry ID and
version; for a wrapped key, the IDs of owner and target. A ciphertext that is moved to a
different place cannot be decrypted there (E-11, E-12, E-13). The version byte
is in the label of the AAD; a rewritten byte fails the check.

Implemented in `packages/crypto/src/box.ts`; the test vectors in `packages/crypto/vectors/box-v1.json`
are computed by libsodium, not by the code they check.

### F-02 Wrapped to a public key v1 { #f-02-an-einen-offentlichen-schlussel-verpackt-v1 }

```text
(ss, ct) = X-Wing.Encaps(pkₓ)                       ct: 1120 bytes, ss: 32 bytes
k        = kdf(ss, empty, "kennwort/wrap/v1", fp(recipient), purpose, context…)
package  = 0x01 ‖ ct ‖ F-01 ciphertext(k, payload, purpose = "wrap", context = fp(recipient), purpose, context…)
```

X-Wing binds the shared secret to ciphertext and public key; the recipient's
fingerprint in derivation and AAD additionally binds the package to the whole key bundle. This
makes the wrapping as secure as the stronger of the two parts: X25519 today, ML-KEM-768 against a
future quantum computer. Whoever wraps takes the public key only from a verified
certificate ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)), never raw from the server (E-05).
Implemented in `packages/crypto/src/wrap.ts`; the test vectors in `packages/crypto/vectors/wrap-v1.json`
are made without the code they check (HKDF from `node:crypto`, AEAD from libsodium, X-Wing checked against the
vectors of the draft).

F-02 says nothing about **who** wrapped: with a public key, anyone, including the
server, can build a valid package. An unwrapped key therefore counts only once it matches a
**commitment** that someone entitled has signed:

```text
commitment(key, purpose, context…) = kdf(key, empty, "kennwort/key-commit/v1", purpose, context…)
```

The commitment does not reveal the key (HKDF is a one-way function) and is in the signed
log entry, in the signed share, in the signed emergency grant (F-09) or in the signed
company recovery deposit (F-08). A package without a matching signed commitment is discarded (E-16).
Two cases check differently:

- **Private keys** (company root key, company recovery key): the public
  key is the commitment to its private one. The client derives it from the unwrapped private
  key and compares it with the pinned root fingerprint from the key block or, respectively,
  with the fingerprint of the recovery key in the policy signed by the root key.
- **The package to a new device** ([P-04](#p-04-neues-gerat)), including that of company recovery
  ([P-13](#p-13-firmen-recovery)): there, the QR code and the comparison code on both devices check
  who wrapped.

### F-03 Signature v1 { #f-03-signatur-v1 }

```text
signature = 0x01 ‖ Ed25519.Sign(sk, enc("kennwort/sig/v1", purpose, field₁, …, fieldₙ))   64 bytes + 1
```

Every signature names its purpose; a signature for a log entry never counts as a certificate or
vice versa. Verification is strict per RFC 8032 (canonical S, no point of small order).

The answer to a server's challenge (P-02, P-12, P-28) and the proofs with a new account and with new
account keys (P-01, P-08, P-12) also name the server they are for:

```text
answer  = F-03(sign-in key, purpose, server address, account ID (Base64url text), challenge (32 bytes))
purpose = "server-login" | "server-login-recovery" | "server-delete-account"
proof   = F-03(sign-in key, "server-enrol", server address, account ID, public sign-in key (32 bytes))
          F-03(new Ed25519 key, "server-account-keys", server address, account ID, public sign-in key)
```

The server address is an origin as the URL standard serializes it: scheme, host in lower case and as
punycode, the port only if it is not the default one, no slash at the end. Implemented in
`packages/core/src/auth/answer.ts`; the test vectors in `packages/crypto/vectors/answer-v2.json` are made
with libsodium. The purposes before it (`login`, `login-recovery`, `delete-account`) named no server;
no client signs them and no server accepts them any more.

### F-05 Derivation from the passphrase v1 { #f-05-ableitung-aus-der-passphrase-v1 }

```text
parameters = Argon2id, m = 64 MiB, t = 3, p = 1, 32 bytes of output       (fixed in v1)
p₁         = Argon2id(NFKC(passphrase), salt = accountSalt (16 bytes, random per account))
unlock     = kdf(p₁, secretKey (16 bytes), "kennwort/unlock-passphrase/v1", account ID)
login      = kdf(p₁, secretKey (16 bytes), "kennwort/login/v1", account ID)
```

The account ID goes in here as its 16 bytes, not as its Base64url text, under which the server
keeps it. Only the signatures of the sign-in and those with the purposes `passphrase-change`,
`unlock-renewal`, `unlock-renewal-account`, `key-block` and `server-delete-account` name the text, just as the
server checks it.

The parameters belong to the format version and are not in the database; the server cannot
lower them (E-18). Stronger parameters are called v2. The salt is exactly 16 bytes, as libsodium
(`crypto_pwhash`) requires; this way the test vectors can be recomputed independently. The
**Secret Key** is 128 random bits that exist only on the devices and in the recovery kit, shown as `K1-` and 26 characters of Crockford Base32
with a check digit. Without it, a stolen database cannot be guessed even with a weak passphrase.

### F-06 Key bundle and certificate v1 and v2 { #f-06-schlusselbundel-und-zertifikat-v1-und-v2 }

```text
bundle         = enc("kennwort/bundle/v1", account ID, xwingPk (1216 bytes), edPk (32 bytes))
certificate v1 = enc(bundle, company ID, role, issued-at) ‖ F-03 signature(root, "certificate", …)
certificate v2 = enc("kennwort/certificate/v2", bundle, company ID, role, issued-at, name)
                 ‖ F-03 signature(root, "certificate", …)
name           = NFC, whitespace collapsed to single spaces and removed at the ends,
                 1 to 64 UTF-16 units, no hidden character
```

v2 signs the member's name together with their bundle: the server cannot give the name to any other
key ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), “Member names”). A
certificate with a name is v2, one without is v1; v1 stays readable and confirms account, keys and
role, but no name. The two never sign the same bytes: v1 four fields, v2 one that
starts with its own label; a signature of one version never counts for the other.

Hidden means: control characters, format characters (bidi marks, embeddings and isolates, zero-width
characters, soft hyphen, tag characters), private-use characters, lone surrogates, line and
paragraph separators, everything that Unicode lists as “Default Ignorable” (variation selectors, fillers),
the blank Braille pattern and code points that Unicode has not assigned yet (categories and
property per UAX #44, bidi characters per UAX #9; NFC is stable only for assigned code points,
UAX #15, section 3). Whoever signs brings the input into this form or rejects it; whoever
verifies accepts a name only if it already stands exactly like that. This is necessary because `enc` writes every
string in NFC (F-04): a name in another form would otherwise carry the same signature.
Implemented in `packages/core/src/membership/member-name.ts` and `certificate.ts`; test vectors in
`packages/crypto/vectors/certificate-v2.json`, computed with libsodium
(`generate-certificate.ts`).

### F-07 Company policy v1 and v2 { #f-07-firmen-richtlinie-v1-und-v2 }

```text
policy v1 = enc("kennwort/policy/v1", company ID, version, lock-after-minutes,
                recovery (0 or 1), fingerprint of the recovery key or empty)
policy v2 = enc("kennwort/policy/v2", company ID, version, lock-after-minutes,
                recovery (0 or 1), fingerprint of the recovery key or empty, name)
signature = F-03(root, "policy", policy)
```

The version counts up from 1; without a policy, the default rule applies (ten minutes,
company recovery off). Locking after 1 to 60 minutes. The fingerprint is there only when recovery is on.

v2 additionally signs the company's name. A policy with a name is v2, one without is v1, byte for
byte as before: existing policies stay valid. The name follows the rule for member names
([F-06](#f-06-schlusselbundel-und-zertifikat-v1-und-v2)): it counts only in its one clean form, because
`enc` writes every string in NFC. If the server removes the name, changes it or puts
one into a v1, the signature no longer matches. A client from before v2 does not know the format and
considers a policy with a name not validly signed; it stays with the last valid one until it
is updated. Implemented in `packages/core/src/membership/policy.ts`; test vectors in
`packages/crypto/vectors/policy-v2.json`, computed with libsodium (`generate-policy.ts`).

### F-08 Company recovery deposit v1 { #f-08-firmen-recovery-hinterlegung-v1 }

```text
package    = F-02(recovery key, AK, purpose "company", context account ID)
commitment = commitment(AK, "company", account ID)
signature  = F-03(account, "company-deposit",
                  enc("kennwort/deposit/v1", company ID, account ID, fp(recovery key), commitment, package))
```

The account's signature covers company, account, the fingerprint of the recovery key, the commitment
and the package itself: a deposit for an earlier key, a package swapped by the server
or a deposit the server invented entirely passes the check neither at the owner nor at the
account itself. Implemented in `packages/crypto/src/company-recovery.ts`; the test vectors in
`packages/crypto/vectors/deposit-v1.json` are made without the code they check (HKDF and
SHA-512/256 from `node:crypto`, AEAD and Ed25519 from libsodium, X-Wing checked against the vectors of the
draft). The two other wrappings of company recovery – the recovery key to an
owner (purpose `company-recovery-key`) and AK to the new device (purpose `recovery-device`) – are
F-02 and have their own vectors in `wrap-v1.json`.

### F-09 Emergency grant v1 { #f-09-notfall-freigabe-v1 }

```text
view:        package    = F-02(grantee, VKₑ, purpose "emergency", context vault ID, epoch, grantor ID, grantee ID)
             commitment = commitment(VKₑ, "vault-key", vault ID, epoch)   (the same as in the log, P-06)
full access: package    = F-02(grantee, AK, purpose "emergency-account", context grantor ID, grantee ID)
             commitment = commitment(AK, "emergency-account", grantor ID)
grant     = enc("kennwort/emergency/v1", company ID, grantor ID, grantee ID, fp(grantee), scope
                ("view" or "full"), waiting time (seconds), time, commitment to AK or empty,
                enc(enc(vault ID, epoch, commitment)…))
signature = F-03(grantor, "emergency", grant)
digest    = SHA-512/256(grant)
statement = F-03(who, purpose, enc("kennwort/emergency-statement/v1", company ID, grantor ID, grantee ID,
                 time of the grant, digest, time))
            purpose: emergency-request (grantee, time of the request), emergency-objection and
            emergency-approval (grantor, time of the request), emergency-revocation (grantor, time of the grant)
```

Every statement names the grant it is about, with its time and its digest; on the wire
it carries both along. This way no statement can be replayed against another grant of the same
pair: a request and an earlier grant to view open no later full access,
and a request that was objected to counts for no new grant. The digest's input starts
with the grant's own label, so the digest never equals a fingerprint (F-04).

The signature covers the commitments, not the packages: this way the grantee checks the grant before the
server hands out the packages, and afterwards each package against its commitment. Grantor and grantee are in the
context of every package; a package for another pair does not open. Implemented in
`packages/crypto/src/emergency.ts`; the test vectors in `packages/crypto/vectors/emergency-v1.json`
are made without the code they check (HKDF and SHA-512/256 from `node:crypto`, AEAD and Ed25519 from
libsodium, X-Wing checked against the vectors of the draft).

### F-10 Phishing warning v1 { #f-10-phishing-warnung-v1 }

```text
parameters = Argon2id, m = 1 MiB, t = 2, p = 1, 4 bytes of output               (fixed in v1)
salt       = 16 random bytes, new at every unlock
tag        = Argon2id(UTF-8(password, as typed), salt)
host tag   = kdf(salt, "", "kennwort/alert-host/v1", host)[0..16)
```

The short hashes with which the extension compares a typed password with the saved
ones without a password moving in plaintext between page and extension
([P-17](#p-17-ausfullen), K-405). The password goes in as it stands in the field, without
normalization: only the same value should match. The host is the exact host from `tldts`; the
host tag is a hash keyed with the salt (HKDF), so that the session area holds no host in
plaintext. Implemented in `packages/crypto/src/password-alert.ts`; the test vectors in
`packages/crypto/vectors/password-alert-v1.json` are made without the code they check (Argon2id
and HKDF from `node:crypto`).

### F-11 Key renewal v1 { #f-11-schlusselerneuerung-v1 }

```text
statement = enc("kennwort/rekey/v1", account ID, account salt, login pk, recovery login pk,
                xwingPk, edPk, key block, account state, counter,
                AK under the passphrase, AK under the Recovery Key,
                enc(enc(vault ID, epoch, wrapped vault key)…))
proof     = F-03(previous ed key, "account-rekey", statement)
```

The statement names every new value that the server replaces ([P-12](#p-12-recovery-kit)), including
every vault key that the device has rewrapped to the new bundle, in the order in
which it sends them. The previous Ed25519 key proves only to the server that the account itself is
renewing; for everyone else it does not attest the new bundle, because whoever has the kit has that key too.
Only a new certificate from the root key does that (P-07). Implemented in
`packages/crypto/src/rekey.ts`; the test vectors in `packages/crypto/vectors/rekey-v1.json`
are computed by libsodium (`generate-rekey.ts`).

### F-12 Passkey key v1 { #f-12-passkey-schlussel-v1 }

```text
key         = 0x01 ‖ d (32 bytes, big endian, 1 ≤ d < n of P-256)
public      = 0x04 ‖ x ‖ y (d·G uncompressed, SEC 1)
signature   = ECDSA-P256-SHA-256(d, authenticatorData ‖ SHA-256(clientDataJSON)), ASN.1 DER,
              low S, k per RFC 6979
entry       = kind "passkey", fields rp-id, username, display-name, user-handle (base64url),
              credential-id (base64url, 16 random bytes), private-key (base64url of the key,
              secret), counter ("0")
```

The private key of a passkey that the extension creates for a website ([P-17](#p-17-ausfullen),
K-406). Every relying party accepts ES256 (COSE −7), so Kennwort creates only this one. The
version byte comes before the scalar; a key of another version, a scalar 0 or ≥ n and
a wrong length are errors. The key exists only as a field in the entry's one ciphertext
(P-09) and, while signing, in the memory of the bar; the bar's copy of the scalar is overwritten with
zeros afterwards. k per RFC 6979 makes the signature deterministic, so that no weak
randomness can reveal d. What the relying party gets is written by `packages/core/src/webauthn` per
WebAuthn Level 3: authenticator data with the flags UP, UV, BE and BS (AT at registration),
counter 0, an AAGUID of zeros, the COSE key in the canonical order of CTAP2 and
attestation “none”. Implemented in `packages/crypto/src/passkey.ts`; the test vectors in
`packages/crypto/vectors/passkey-v1.json` are made without the code they check (public
keys from `node:crypto`, signatures from RFC 6979, appendix A.2.5, checked by `node:crypto`). The
structures are checked in Vitest by the SimpleWebAuthn server, as a relying party would.

A passkey from a CXF file (K-502 part 5, `packages/core/src/import/cxf-passkey.ts`) becomes a key in F-12
only if its PKCS#8 (RFC 5958) names `id-ecPublicKey` with `secp256r1`
(RFC 5480), the `ECPrivateKey` (RFC 5915) carries exactly 32 bytes of scalar, the scalar is in the range
1 ≤ d < n and a public key supplied with it is exactly d·G; every other key
stays out and is counted. The DER reader knows only short lengths and one length byte after
0x81 and checks each against the file.

### F-13 Encrypted export v1 { #f-13-verschlusselter-export-v1 }

```text
parameters = Argon2id, m = 64 MiB, t = 3, p = 1, 32 bytes of output              (fixed in v1)
salt       = 16 random bytes, new at every export
p₁         = Argon2id(NFKC(export passphrase), salt)
key        = kdf(p₁, empty, "kennwort/export/v1")
sealed     = 0x01 ‖ salt ‖ F-01(key, content, purpose "export", context salt)
file       = {"kennwort":"export","version":1,"data":base64url(sealed)}
content    = JSON {version 1, exportedAt, vaults: [{name, entries: [content per P-09 without toChange]}]}
```

Kennwort's own export ([P-19](#p-19-import-und-export), K-504), modeled on Bitwarden's
password-protected export (salt and key derivation next to an AEAD ciphertext), but only from
Kennwort's building blocks. The parameters belong to the version and are not in the file: a file
cannot force a device to do more work than v1 provides for, and nobody can lower them (E-18);
stronger parameters are called v2. As in F-05, the passphrase goes in as NFKC; Kennwort does not write with an empty
or ill-formed one; the app requires at least 12 characters. Only
version 1 is read, and version and length are checked before the key derivation; a wrong
passphrase and every changed byte fail at the tag of XChaCha20-Poly1305, an unknown
version is an error (E-17). Implemented in `packages/crypto/src/export-file.ts`, the file
around it in `packages/core/src/export/kennwort-json.ts`; the test vectors in
`packages/crypto/vectors/export-v1.json` are made without the code they check (Argon2id and
HKDF from `node:crypto`, AEAD from libsodium).

### F-14 New root key v1 { #f-14-neuer-wurzelschlussel-v1 }

```text
statement = enc("kennwort/root-change/v1", company ID, fp(old root key), new edPk, time)
old       = F-03(old root key, "root-change", statement)
new       = F-03(new root key, "root-change-accept", statement)
```

The change of the company root key when an owner or admin leaves
([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), K-307 part f). The old key names
exactly one successor; the new one signs the same statement back, so that nobody names a key as
successor whose private part they do not have. The company and the fingerprint of the old key
(F-04) bind the statement to its place: it counts in no other company and as a step from no
other root key. The time (Unix seconds) limits what certificates of the old key
still count for afterwards. The signatures alone are not enough for any client: whoever has left has the
old key too; a change counts only once a person has compared the comparison code of the new key
with an owner (P-07). Implemented in
`packages/crypto/src/root-change.ts`; the test vectors in `packages/crypto/vectors/root-change-v1.json`
are made without the code they check (Ed25519 from libsodium, SHA-512/256 from `node:crypto`,
`generate-root-change.ts`).

### F-15 One-time link v1 { #f-15-einmal-link-v1 }

```text
secret    = 32 random bytes, new for each link, only in the link's fragment
without passphrase:
  key       = kdf(secret, empty, "kennwort/link/v1", 0x00)
  link      = 0x01 ‖ 0x00 ‖ F-01(key, content, purpose "link", context 0x00)
with passphrase:
  parameters = Argon2id, m = 64 MiB, t = 3, p = 1, 32 bytes of output          (fixed in v1)
  salt      = 16 random bytes
  p₁        = Argon2id(NFKC(passphrase), salt)
  key       = kdf(secret, p₁, "kennwort/link/v1", 0x01, salt)
  link      = 0x01 ‖ 0x01 ‖ salt ‖ F-01(key, content, purpose "link", context 0x01, salt)
content   = JSON {version 1, title, fields: [{label, value, secret}]}, padded with spaces to a
            multiple of 256 bytes
address   = <origin>/s/<retrieval ID>#base64url(secret)
```

The ciphertext of a one-time link ([P-18](#p-18-einmal-links), K-601), modeled on
Bitwarden Send (one key per Send in the fragment, plus an optional password), but only from
Kennwort's building blocks. The second byte says whether a passphrase belongs to it; it is in the
derivation and in the AAD, so a server that rewrites it gets a ciphertext that no
key opens. Without a passphrase, HKDF is enough: the secret has a full 256 bits. With a passphrase,
the passphrase's Argon2id goes into HKDF as the salt; whoever has only the link needs the passphrase,
whoever has only the passphrase needs the secret. The parameters belong to the version and are not in the
link, no server can lower them (E-18). Version, kind and length are checked before any
derivation; a wrong secret, a wrong passphrase and every changed byte fail at the
tag of XChaCha20-Poly1305, an unknown version or kind is an error (E-17). The passphrase goes in
as NFKC; Kennwort does not write with an empty or ill-formed one. The content carries nothing
from the vault (no IDs, no history, no tags), never the key of a one-time code and nothing
from a passkey (its private key would sign strangers in forever); the
recipient reads it only after the schema check. Implemented in
`packages/crypto/src/one-time-link.ts`, the content and the address in `packages/core/src/links/`;
the test vectors in `packages/crypto/vectors/one-time-link-v1.json` are made without the code
they check (Argon2id and HKDF from `node:crypto`, AEAD from libsodium,
`generate-one-time-link.ts`).

### F-16 Attachment v1 { #f-16-anhang-v1 }

```text
key       = 32 random bytes, new for each file
id        = 16 random bytes, new for each file
length    = Padmé(max(size, 4096))                                                   (fixed in v1)
padded    = file ‖ zeros, length bytes together
n         = ⌈length / 1,048,576⌉
partᵢ     = the bytes of padded from i · 1,048,576, at most 1,048,576 of them        (fixed in v1)
chunkᵢ    = F-01(key, partᵢ, purpose "attachment",
                 context 1, vault ID, entry ID, id, i, last)                         i = 0 … n − 1
last      = 1 for i = n − 1, otherwise 0
digest    = SHA-512/256(enc("kennwort/attachment/v1", SHA-512/256(chunk₀), …, SHA-512/256(chunkₙ₋₁)))
reference = JSON {version 1, id, key, digest, type, size}, bytes as base64url
field     = {id: "attachment:" ‖ base64url(id), name: file name, value: reference, kind: "secret"}
```

A file attached to an entry ([P-29](#p-29-anhange), #195). The chunks follow the STREAM construction
(Hoang, Reyhanitabar, Rogaway, Vizár: “Online Authenticated-Encryption and its Nonce-Reuse
Misuse-Resistance”, CRYPTO 2015) as the payload of
[age](https://github.com/C2SP/C2SP/blob/main/age.md#payload) uses it: Every chunk is bound to its number
and to whether it is the last; libsodium's `secretstream` marks the end with `TAG_FINAL` for the same reason. Two things differ from age. Number
and last mark are in the AAD, and the nonce is random, because a chunk is thus an ordinary F-01 ciphertext
and needs no second way to encrypt. And a chunk is 1 MiB instead of 64 KiB, because each one is stored
and transferred on its own: 25 MiB are 25 chunks, and one with its 41 extra bytes fits into a request
(2 MiB, [P-21](#p-21-sync)).

- **Version**: it is only in the reference, and as the `1` in the AAD of every chunk. The server does not
  state a version, so it cannot lower one (E-17); a client opens no reference of a version it does not know.
- **Padding**: Before it is cut into chunks, the file is filled with zeros up to a length by Padmé (Nikitin
  et al.: “Reducing Metadata Leakage from Encrypted Files and Communication with PURBs”, PoPETs 2019):

  ```text
  E = ⌊log₂ L⌋,  S = ⌊log₂ E⌋ + 1,  Padmé(L) = L rounded up to a multiple of 2^(E − S)
  ```

  So only the first few binary digits of the length say anything. From the
  minimum of 4 KiB on it costs at most 6.25 %, and nothing for exactly 1 MiB or 25 MiB. The minimum is larger than the
  256-byte block of an entry (P-09), because with that the length would tell which kind of private key a file
  holds: as PEM (PKCS#8) an Ed25519 key has 119 bytes, one of RSA-2048 1,704 and one of RSA-4096 3,272. Below
  4 KiB they all look alike, as do short lists of recovery codes; larger files such as PDFs or
  certificates with their chain show their class. It is computed in whole numbers without a floating-point logarithm. The true size is
  only in the reference.
- **Digest**: the AEAD alone does not say *who* sealed a chunk. A member who may only read, the recipient
  of a share or someone who left knows the file's key and could, together with the server, put another
  file in its place. The digest of all chunks is in the entry, which only an editor signs, so
  every such chunk is refused, as with the fields themselves (P-09).
- **Order of the checks**: number and length of the chunks against Padmé of `size`, then the digest, then every chunk's tag,
  then that every byte after `size` is zero; only then is the file cut to `size`.
  Memory for the plaintext is taken only once the chunks at hand really have the length that belongs to the
  stated size, so a huge number in the reference costs nothing. `openAttachment` returns the whole file or an error, never a part of it. Whoever
  decrypts chunk by chunk one day for larger files must treat everything as unchecked until the last chunk, the
  digest and the padding have passed.
- **Limit**: a client attaches at most 25 MiB, counted without padding (`MAX_ATTACHMENT_SIZE`); this is a setting, not part of the format.
- **Number of chunks**: it follows from `size` and is not in the reference; a second statement could only
  contradict the first.
- **A key seals once**: ID and key are drawn inside the sealing function. A file never changes in place;
  a new state of it is a new attachment.

Implemented in `packages/crypto/src/attachment.ts`, reference and field in
`packages/core/src/sync/attachment.ts`; the test vectors in `packages/crypto/vectors/attachment-v1.json`
are made without the code they check (AEAD from libsodium, SHA-512/256 from `node:crypto`,
`generate-attachment.ts`).

### F-17 Biometric box v1 { #f-17-biometrie-paket-v1 }

```text
key    = AES-256 key made in the Android Keystore, one per account, not exportable, usable
         once per strong biometric check
typed  = (boot count, time since boot in ms) when the passphrase was last typed
aad    = enc("kennwort/biometric-box/v1", account ID, device ID, boot count, time since boot)
plain  = enc(AK, session token, name of the wrapped AK under the passphrase)
box    = 0x01 ‖ nonce (12 bytes, from the Keystore) ‖ AES-256-GCM(key, nonce, plain, aad) (n + 16 bytes)
```

What the Android app keeps to unlock with fingerprint or face ([P-30](#p-30-entsperren-mit-biometrie)).
The cipher is AES-GCM and not XChaCha20-Poly1305 (F-01), because the key never leaves the Keystore
and the Keystore has no XChaCha20; the Keystore draws the nonce itself and seals exactly once with each
key, since every sealing makes a new one. The device ID is the one from
[P-04](#p-04-neues-gerat) as text, the name of the wrapped AK the one from
[P-03](#p-03-entsperren) (`SHA-512/256(enc("kennwort/retired-unlock/v1", wrapped AK))`, 32 bytes). The
AAD binds the box to account, device, format version and the moment the passphrase was typed: a box of
another account or device, and one whose stored time was edited, does not open. An unknown version is
an error (E-17). Implemented in `packages/core/src/account/biometric-box.ts` (AAD and content) and
`BiometricBox.kt` in the app (key and cipher); the test vectors in
`packages/crypto/vectors/biometric-box-v1.json` are made without the code they check (AES-GCM and
SHA-512/256 from `node:crypto`, `generate-biometric-box.ts`).

### F-18 Encrypted export with files v1 { #f-18-verschlusselter-export-mit-dateien-v1 }

```text
key    = as in F-13, with the label "kennwort/export-archive/v1" and a salt of its own
head   = "kennwort-archive" (16 bytes, ASCII) ‖ 0x01 ‖ salt (16) ‖ length of index (u32, big-endian)
index  = F-01(key, content, purpose "export-archive", context 1, salt)
file   = head ‖ index ‖ chunks of every file (F-16), in the order the index names
place  = vault ID: the salt, entry ID: 16 zero bytes   (AAD of the chunks)
```

The content is the JSON of [F-13](#f-13-verschlusselter-export-v1) plus `files`, the attachment IDs in their order. The
export opens each file and seals it again as [F-16](#f-16-anhang-v1) under an ID and a key made for this export, and
the field of the entry carries the new reference: no key of a file on the server leaves with the export. Nothing
here is a new primitive, and only one file at a time is in memory; F-13 in one JSON would need all of them at once.

- **Swapped, changed or from another export:** the digest in the reference and the salt in the AAD do not match.
- **Cut or appended:** the length of the whole must be exactly the head, the index and what the sizes in it add up to.
- **A lying index** (an ID named twice or without a field, or a field with a reference whose file is not in the order) is
  refused as a whole. A file the export could not load has no such reference: its field says `{}`, and the import names it.

What does not open is never saved; the import names the file and brings its entry without it. The sizes and the
number of files are visible from the length alone only as a sum. Limits, for writing and reading: 1 GiB of files after
padding, 10,000 files, 64 MiB of index, 25 MiB a file. F-13 stays as it is: it is written when no file comes along, and
always read. Implemented in `packages/crypto/src/export-archive.ts` and `packages/core/src/export/archive.ts`, test
vectors in `packages/crypto/vectors/export-archive-v1.json`.

## Key hierarchy { #schlusselhierarchie }

```text
Passkey (PRF) ──────────────┐
Passphrase + Secret Key ────┼─► Account Key AK (256 bits, random)
Recovery kit ───────────────┤        │  encrypts (F-01)
Company recovery (F-02) ────┤        ├─► the user's X-Wing key
Fingerprint or face (F-17) ─┘        │   (F-17: only on the one Android device)
                                     └─► the user's Ed25519 key
Vault key VKₑ (per epoch e) ◄── wrapped for each member to their X-Wing key (F-02)
      │  encrypts (F-01)
Entry key EK ─► entry (all fields in one ciphertext, F-01)
      │  contains
File key ─► chunks of an attached file (F-16)
```

| Key | Created | Stored encrypted | Context (AAD) |
| --- | --- | --- | --- |
| AK | randomly with the account | under each way to unlock | account ID, way (`passkey`, `passphrase`, `recovery`, `company`), for passkeys the credential ID |
| Key block: user keys and fingerprint of the company root key | with the account | under AK | account ID |
| VKₑ | randomly at creation and at every key change | wrapped to each member; its commitment is in the signed log | vault ID, epoch, account ID of the member |
| EK | randomly per entry and anew at every key change | under VKₑ | vault ID, entry ID, epoch |
| Content | – | under EK | vault ID, entry ID, version |
| File key | randomly per attached file | in the content of the entry | – |
| Chunk of an attached file | – | under the file key | format version, vault ID, entry ID, attachment ID, number, last or not ([F-16](#f-16-anhang-v1)) |

Implemented in `packages/crypto/src/account.ts` (AK, key block, ways to unlock),
`vault.ts` (vault and entry keys, content with padding to 256 bytes),
`commitment.ts` (commitments), `company-recovery.ts` (P-13) and `emergency.ts` (P-14).

What a client remembers in order to check the server is in the **account state**: the fingerprint of the
company root key, known key bundles and which accounts had another one before (`rekeyed`,
[P-08](#p-08-einladung)), the latest head of every membership log,
the highest version of every entry shared with the account ([P-10](#p-10-einzelnen-eintrag-teilen)), the invitations that the account has certified, together with the account
for each, per account the issue date of the newest certificate it has seen, and the
highest version of the company policy with its lock time and its company name (`companyName`) and the confirmed changes of the
root key (`retiredRoots`, P-07), plus the name of every wrapped AK that a new passphrase has
retired, changed in the settings ([P-03](#p-03-entsperren)) or set with the Recovery Key
([P-12](#p-12-recovery-kit); `retiredUnlock`); also the length and last hash of the
audit log as the account last checked it, and how often a person has accepted a new state (`auditSeen`, [P-20](#p-20-audit-log)); also the access data for the account's further companies
(`linked`, [P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)); also, not a check but a
setting that should not be on the disk in plaintext on any device: the hosts for which the extension never offers
to save (K-404, P-17). It is an F-01 ciphertext under AK (purpose `account-state`,
context account ID and a counter) on the server; every device loads it when unlocking, merges it
with its own state (the higher state wins; a root key to which no confirmed chain of changes leads, a different
bundle for a known account or a different hash at the same position of a log is an attack) and writes it back with a higher counter. This way every device of an account, including one
that unlocks with passphrase or recovery kit, knows what the first device has checked. P-01 creates the
first account state (counter 0) before the account can be used; if it is missing later, the client warns
and treats that as an attack, not as a new account. If the server replays an older account state,
a new device loses at most states that are newer than that one.

The **fingerprint of the company root key** is additionally in the **key block**, the
ciphertext under AK with the user's private keys. Without the key block, no device can
decrypt anything; so the server cannot omit it, and every device that has AK – through
passkey, passphrase, recovery kit, new device or company recovery – thereby also has the verified
root key.

Unlocked keys are only in memory (in the extension in `chrome.storage.session`), never in plaintext in
`localStorage`, IndexedDB, `chrome.storage.local` or on the server. In IndexedDB, the web app keeps
only its offline copy of ciphertexts ([P-22](#p-22-offline-kopie)). The extension keeps the sealed
account state in `chrome.storage.local` and, in IndexedDB, server, account ID, Secret Key and device ID,
none of which is an unlocked key ([P-03](#p-03-entsperren)).

## Protocols { #protokolle }

Every protocol names which attacks of the catalog it defends against. “Residual risk” states honestly what
remains.

### P-01 Creating an account { #p-01-konto-anlegen }

1. The client generates AK, Secret Key, account salt, X-Wing and Ed25519 keys.
2. It encrypts the key block (private keys and the fingerprint of the
   root key from the invitation, [P-08](#p-08-einladung); for the owner, their own) and the
   first account state under AK (F-01), and AK under each way to unlock
   ([P-03](#p-03-entsperren)).
3. It generates the recovery kit ([P-12](#p-12-recovery-kit)) and has it saved before the account
   can be used.
4. Only these go to the server: account ID, account salt, the ciphertexts (key block, account state,
   wrapped AK), the key bundle (F-06) and the public login key
   ([P-02](#p-02-anmelden)).
5. The server gives the new account a session at once, so the device signs it for the address it is
   connected to ([F-03](#f-03-signatur-v1), `server-enrol`). A server with another address
   (`KENNWORT_PUBLIC_URL`) takes neither a new company nor an accepted invitation, answers
   `other-address` and uses up nothing; without the signature it answers `client-outdated`.
6. That alone does not stop a foreign server: it can enrol the account with a sign-in key of its own,
   sign for it itself and then pass the person's keys on. So wherever an account gets an Ed25519 key,
   with the first keys (`PUT /api/account/keys`) and with a renewal ([P-12](#p-12-recovery-kit)),
   the new key signs the server's address, the account ID and the sign-in key that goes with it
   (`server-account-keys`). The server checks this before it stores anything, the first time against the
   sign-in key it holds.
7. When unlocking, the device refuses an account that the server knows under other public keys than
   those in the opened key block. Otherwise a foreign server could put the person's sealed boxes around
   keys of its own, later give the account their sign-in key and stay signed in.

So a session that a foreign server got when enrolling never belongs to an account with the person's keys.
A later change of the sign-in key (new passphrase, Recovery Key, company recovery) needs no proof of
its own: it changes no Ed25519 key, and needs a session at the genuine server, which a device connected to a foreign one
does not get ([P-02](#p-02-anmelden), [P-04](#p-04-neues-gerat)).

What remains: a foreign server to which someone types the setup code or gives an invitation's token
knows it and can use it for an account with keys of its own, also in the app, where a further company
is joined or created at the connected server ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)). With the code it gets a company of its own, no
existing one, until the operator changes the code; with the token a member without a certificate,
because the MAC needs the secret that never goes to a server (P-08). Joining through an identity
provider needs no proof when enrolling: the ticket reaches only the page at the genuine server's address (P-25).

The first owner creates the company: with the setup code that the operator sets in the
server's settings (`KENNWORT_SETUP_CODE`, at least 16 characters, never in the log). The code
is valid for every new company, so an operator can create many companies (project plan,
decisions); it never opens an existing company: the server rejects a company ID that already
exists. Company ID, account and root key are created on the device; the
private root key is in the owner's account state, further owners get it wrapped
(K-304). The owner signs their own certificate with the new root key. The server accepts
the ciphertexts once and afterwards the account state only with the next counter.

Setup asks for the company's name and one's own. The device signs both with the new
root key: one's own in the certificate (F-06 v2), the company's in the first policy (F-07
v2, version 1, otherwise the default rule). The policy goes to the server with `POST /auth/setup`; the server
creates it together with the company and only if it belongs to this company, has version 1 and no
company recovery, and the root key sent along has signed it. The owner's account state
remembers version 1 right at creation: if the server later says there is no policy,
the client rejects that and signs no second version 1 without a name.

Implemented in `packages/core/src/account/` (creating, account state with merging, unlocking with
passphrase and Recovery Key), `apps/server/src/account/`, `apps/server/src/auth/setup.ts` and in the
web app in `apps/web/src/session/` and `apps/web/src/account/`; web app and extension share signing in and unlocking with the
passphrase and the calls to the server in `packages/client/src/session/`.

**Defends against:** E-10, E-18, E-24.

### P-02 Signing in { #p-02-anmelden }

Signing in (at the server) and unlocking (the keys) are separate; signing in gives access only to
ciphertexts.

- **Passkey** through Better Auth (WebAuthn); the same passkey can also unlock through PRF.
- **OpenID Connect** ([P-25](#p-25-anmeldung-uber-openid-connect)): the identity provider
  only confirms who someone is. It decrypts nothing and gives an existing account no
  session.
- **Passphrase as fallback**: `login` (F-05) becomes an Ed25519 key; the server knows only
  its public part and sends a challenge. The passphrase and `p₁` never leave
  the device; what the server stores cannot be guessed without the Secret Key. A new
  passphrase ([P-03](#p-03-entsperren)) replaces salt and public part; the old key
  no longer signs in afterwards.
- **Recovery Key as fallback** ([P-12](#p-12-recovery-kit)): whoever has forgotten the passphrase does not have
  the key from `login` either. That is why the Recovery Key yields its own Ed25519 key:
  `kdf(recoveryKey, salt = empty, "kennwort/login-recovery/v1", account ID)`. The server knows its
  public part (uploaded with the ciphertexts); the challenge names the way
  (`recovery`), and the signature has its own purpose (`server-login-recovery`), so that it never counts as a
  sign-in with the passphrase and vice versa. Failed attempts count toward the same lockout.
- **For one server only**: the answer names the address of the server ([F-03](#f-03-signatur-v1)), so a
  foreign server to which a device was lured gains nothing by passing on the challenge of the
  genuine one. The device takes the address it is connected to (the page's origin in the web app, the stored
  server in the extension, the mobile app and the CLI), never one the server names. The server checks
  against `KENNWORT_PUBLIC_URL`, never against `Host` or a forwarded header. A signature by the right key
  for another address gets `other-address` (409): no session, no failed attempt, and a line in the
  security log with both addresses. A server that is reachable under several addresses
  therefore signs people in with passphrase or Recovery Key only under the configured one.
- **Older versions**: the challenge says `version: 2`. Without it a client signs nothing and says that the
  server is too old; it never falls back to the signature without an address. An answer without an
  address gets `client-outdated` (400), before anything is checked or counted.
- Rate limits per address for challenge, response, accepting an invitation and Better Auth's
  endpoints (passkeys). The address is that of the connection; behind a reverse proxy
  (`KENNWORT_BEHIND_PROXY=true`), the last entry in `X-Forwarded-For` counts only if the
  connection comes from a loopback or private proxy network (exactly one proxy). IPv4 and
  IPv6 addresses are normalized canonically, so that different spellings do not get a new
  counter. Challenge and response count IPv6 per /64, because every connection has at least that
  many addresses (RFC 6177). The server additionally checks modifying `/api` requests with a cookie header
  against its own origin (`Sec-Fetch-Site`, `Origin`, `Referer`).
- **Lockout per account and source**: after five failed attempts in 15 minutes, signing in to
  this account is locked for this source until the oldest of the five is 15 minutes ago, even for
  the correct key. Nobody locks the account itself: whoever knows only the account ID (all
  colleagues see it) uses up their own source and holds up neither the person nor their
  recovery. The source is, in this order:
    1. a **known device**: the request names a device ID ([P-04](#p-04-neues-gerat)) with
       which this account has signed in and which has not been signed out since. The ID is known to
       the device, the server and the data export of the account itself (P-28);
    2. a **valid session** of this account that the request carries;
    3. otherwise the **address** as with the rate limits (never an `X-Forwarded-For` that was not
       appended by one's own proxy; IPv6 per /64). The server stores only an HMAC of it with
       its secret.

  A known device and a session count on their own: whoever has the same address (NAT in the office, a
  /64, one proxy in front of everyone) does not lock them out, and an invented device ID or the session
  of another account does not lead out of one's own address. A successful sign-in clears
  only the failed attempts of its own source. When a source reaches the limit, the account gets
  the notification `sign-in-failed` ([P-24](#p-24-mitteilungen-und-web-push)). The confirmation when
  deleting the account ([P-28](#p-28-konto-loschen-und-daten-herunterladen)) counts in the same way, for its
  device or its session. The table of failed attempts stays bounded: rows older than 15
  minutes go at the next failed attempt, and beyond 50,000 rows the oldest ones.

  **Residual risk:** The lockout slows down per source, not per account, and the window slides: the server never checks more than
  five responses in 15 minutes for one source, but whoever stays below that
  (four in 15 minutes) is never locked out and triggers no notification. Whoever has many addresses
  gets five attempts in 15 minutes per address; guessing fails at the key from `login`,
  which cannot be guessed without the Secret Key (128 bits). There is deliberately no upper limit per
  account: it would again be a lockout that third parties trigger. A new device without a session can still
  be locked out by whoever shares its address, for 15 minutes; behind a proxy that
  `KENNWORT_BEHIND_PROXY` does not name, everyone shares one address. Whoever learns a device ID (from the
  device itself, from the database, from a data export of the account or as a foreign server the device
  connected to) gets its five
  attempts on top and can lock this device out for 15 minutes. And whoever manages more than 50,000 failed attempts in
  15 minutes displaces the oldest counters; the rate limits per address keep that expensive.
- An unknown account gets a challenge with a constant
  dummy salt, so that accounts cannot be probed. An invitation reveals nothing about
  accounts either: first the valid token, then the question whether the account ID is already taken.
- Anyone gets a challenge, even without an account, and every failed attempt leaves a
  row. The server therefore deletes expired challenges and failed attempts that no longer count toward the lockout
  at startup and every hour after that (`auth/cleanup.ts`); the counter in
  memory forgets addresses that have made no request for the length of a window.
- **Visible** to the operator: every failed attempt (`sign-in-failed`), the lockout
  (`sign-in-locked`), every attempt from a locked source (`sign-in-while-locked`), every signature meant for another
  address (`sign-in-other-address`) and every
  reached limit of a route under `/auth` (`rate-limited`, including Better Auth's own) is a
  `security` log line with this address, for fail2ban
  ([Administration](verwaltung.md#sicherheits-log)); `KENNWORT_LOG_ADDRESSES=false` leaves the address
  out. The line names only what the server itself has chosen or checked: a fixed
  event name, the address from the rule above (never a foreign `X-Forwarded-For`), the ID of an
  account that exists, the path of the route, and an address that this account's own key has signed. What someone sends as an account name is never in it:
  it could be a mistyped passphrase or a forged line. Every log line is one
  line of JSON, including the error messages of Better Auth that name an `Origin` or a `callbackURL`
  from the request; line breaks in a value, including U+0085, U+2028 and U+2029, are
  escaped, and event and address come before everything that a client influences. This way nobody can
  write someone else's address into the log and have it blocked. The sign-in accepts only JSON
  (`Content-Type: application/json`); a browser does not send that to a foreign site unasked,
  so no web page can make its visitors' browser write a failed attempt under their address.
  It can trigger a reached limit that way, which is why the filter in
  [Administration](verwaltung.md#sicherheits-log) counts only `sign-in-failed`.
- **Visible** to owners and admins: the lockout is in the audit log as `sign-in-locked`
  ([P-20](#p-20-audit-log)), at most once per account in 15 minutes and without an address, because the
  chain cannot be shortened later. The window of the lockout slides: if there are four failed attempts
  in it, every further one locks anew; without the limit, every attempt would then write an entry. A wrong passphrase when deleting the account counts too.

Implemented in `apps/server/src/auth/` and `apps/server/src/app.ts` (Better Auth with passkeys,
bearer sessions and the shared baseline values from `@speicherstadt/auth-baseline` – 20/min
rate limiting, blocked `/update-user` and `/change-email`, no implicit account linking,
no stored provider tokens –, `@speicherstadt/auth-security` for client IP,
setup code and origin check, login keys, invitations; `security-events.ts` for
log and audit entry) and `packages/core/src/auth/sign-in.ts` (the device's side).

**Defends against:** E-24, E-27, E-03.

### P-03 Unlocking { #p-03-entsperren }

| Way | Key under which AK is stored |
| --- | --- |
| Passkey | `kdf(prf, credSalt, "kennwort/unlock-passkey/v1", credential ID)`; `prf` is the output of the WebAuthn PRF extension for the random `credSalt` (32 bytes) of this passkey |
| Passphrase | `unlock` from F-05 |
| Recovery kit | the Recovery Key ([P-12](#p-12-recovery-kit)) |
| Company recovery | F-02 to the company recovery key ([P-13](#p-13-firmen-recovery)) |
| Fingerprint or face, only in the Android app and only on the device where it was turned on | a key in the Android Keystore (F-17, [P-30](#p-30-entsperren-mit-biometrie)) |

- **Binding:** The AAD names account and way; a ciphertext of another account or way fails.
- **Which ways exist** the client takes from its last known state. A new way that the server reports counts
  only once an unlocked device has created it (E-01, E-03).
- **One derivation:** Sign-in key and unlock key come from one run of Argon2id (F-05). They stay in memory
  until AK is open or the attempt has failed, then they are overwritten. If the server names another salt or
  account with the ciphertexts than at the sign-in, the client derives them anew.
- **Locking:** After idle time, the client deletes all keys from memory; the web app after ten minutes without
  a keystroke or click, and it overwrites AK. Ten minutes are the default; the company policy (F-07) can set
  1 to 60 minutes instead.
- **Saving while locking:** Locking also overwrites the Ed25519 key that signs entries
  (`packages/client/src/session/closing.ts`). Only a save already under way keeps it, for two seconds at most:
  then, or as soon as the page is left, the client ends the save and its request and overwrites the key. No new
  save begins after locking, and one that began before never goes on under the keys of a later unlock. Signing
  rejects a key of all zeros. If a save from the editor may not have arrived, the app says so after unlocking,
  without naming the entry.
- **A request under way opens nothing after locking**, with one exception: setup, an invitation and recovery
  still open the account they made or recovered, since its new kit has not been shown yet.
- **After locking, nothing more is sealed with AK.** Steps that need AK after waiting for the server or the
  authenticator (account state, key block after a change of the root, passkey, deposit for company recovery,
  new vault) check whether it has been overwritten, and then abort without uploading anything. In addition,
  every function that seals or opens with AK or passes it on (also for invitation, pairing package and
  emergency access) rejects a key of all zeros.
- **On the device** stay account ID and Secret Key (web app: `localStorage`, during a renewal of the keys also
  the new one, [P-12](#p-12-recovery-kit); extension: below), never the
  passphrase and never AK in plaintext. The Android app keeps AK sealed under a Keystore key only if the
  person turns that on ([P-30](#p-30-entsperren-mit-biometrie)); otherwise the mobile app unlocks like the web
  app.
- **Why the Secret Key:** A server that guesses passphrases has only its own data and must also guess these
  128 bits. Whoever has the device still needs the passphrase.
- **Without the server**, the web app unlocks from its offline copy ([P-22](#p-22-offline-kopie)). The
  extension has none and needs the server.

**Extension (K-402).** The popup lives only as long as it is open. AK and the session token are therefore in
`chrome.storage.session` (only for the extension itself, `TRUSTED_CONTEXTS`), and an alarm of the browser
carries the lock time: when it goes off, the service worker deletes both. A new popup takes them only while
the alarm is running, and opens key block and account state anew from the server's ciphertexts. When locking,
the popup overwrites AK in memory. The code is the web app's (`packages/client/src/session/unlock.ts`).

**On the disk** the extension keeps two items. For each, a single source file names the storage, exactly once,
and accepts only that item. The rule against storage on the disk (`apps/extension/build/storage-rules.ts`)
allows nothing else, in the source and in the finished bundle.

| | Account state | Account of this device (issue #269) |
| --- | --- | --- |
| Where | `kennwort-state` in `chrome.storage.local` | database `kennwort-remembered` in the IndexedDB of the extension's origin |
| What | the account state it last saw or wrote, sealed under AK (F-01), and its counter | server, account ID, Secret Key and device ID, **in plaintext**, after a successful unlock |
| Source file | `apps/extension/src/disk-state.ts` | `apps/extension/src/device-disk.ts`; accepts three times 16 bytes and an origin the extension may connect to, so no passphrase, AK, token or private key fits in |
| Purpose | a server that replays an older state does not set the extension back (E-07, E-13) | after a restart of the browser the passphrase is enough |

*Account state.* Format and key are the same as on the server, in the web app's offline copy and in the CLI's
`state.json`. It holds everything listed under [Key hierarchy](#schlusselhierarchie), for the owner also the
company's private root key (P-07) and, with several companies, the access data for the further ones (`linked`,
P-27: account ID, Secret Key and the generated passphrase). None of it opens without AK, that is, without
passphrase and Secret Key. The item survives locking and a restart, AK and session token do not. At every
unlock and every opening of the popup, the extension merges it into the account state that the server delivers
(`packages/client/src/session/kept-state.ts`, like web app and CLI).

By default, the extension's content scripts can read `chrome.storage.local`. At every unlock and
every opening of the popup, before it writes, the extension asks the browser to close it (`setAccessLevel`). Where the browser cannot do that for this area
(Firefox, Chrome and Edge before 140, Safari before 27.2), it stays open, and the item is written all the
same. A content script, or whoever takes over its process, can read, delete or replace the item there with an
older copy; it gets no more than the ciphertext.

*Account of this device.* It is in IndexedDB because a content script that opens a database gets the one of
the web page it runs in, never the extension's ([Chrome, Storage and
cookies](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)). While the
browser runs, a copy for popup, inline menu and bar is in `chrome.storage.session`.

- “Another account” deletes both and says so if the disk does not let go; a popup still unlocking the
  forgotten account in another window does not bring it back.
- Where the browser gives no database (some private windows), the extension forgets the account when the
  browser closes.
- If the Secret Key was changed on another device (renewal, recovery), unlocking fails like a wrong
  passphrase; the popup says that both are possible and offers to enter the new Secret Key.

What this defends against and what it does not:

- **Defended against:** After locking or a restart, the server delivers an older account state, and
  `chrome.storage.local` is as the extension left it. The merging achieves this, not the counter: per field
  the higher state wins, and a contradiction (different root key, different bundle, different hash at the same
  position of a log) is an attack. A lower counter alone is no reason to reject an account state.
- **Merging when writing:** Popup, inline menu and bar merge their state into the existing item, one after the
  other (Web Locks), so that none takes back what another has seen. The same goes for the tabs of the web app
  with their offline copy and the commands of the CLI with `state.json`. Two limits:
    - If locking happens before the server has answered a write, nothing can be merged. The existing item
      stays (without one, nothing is stored, and nothing is sealed under the overwritten key), and the server
      delivers the written state at the next unlock.
    - Without Web Locks (a page without a secure context; two commands of the CLI, which only read and write
      without a pause), of two that write at the same instant, one can replace what the other stored.
- **What the counter achieves:** It is in the AAD: a remembered ciphertext under another counter or from
  another account does not open and counts as none. The server accepts an account state only under the next
  counter, so that two devices do not overwrite each other. It does not prove freshness: ciphertext and
  counter of an older state still match.
- **Not defended against, item gone:** If `kennwort-state` is damaged or deleted (extension reinstalled,
  different profile, “Another account”, another account connected; clearing the browser data leaves an
  extension's storage in place in Chrome, Edge and Firefox), the extension is a new device: if the server then
  delivers an older account state, it loses the newer states.
- **Not defended against, item set back:** Whoever can write to the disk puts an older copy of the item back.
  Together with a server that replays to match, this sets the extension back. A browser has no counter that
  someone with write access to the profile cannot turn back; the same applies to the web app's offline copy
  and the CLI's `state.json`.
- **Not defended against, someone else has the device:** Whoever can read the browser's profile (a stolen
  device without disk encryption, a copy or backup, malware running as the user) reads the Secret Key. After
  that only the passphrase protects the account.
    - At the server, they can try passphrases, slowed down per source ([P-02](#p-02-anmelden)).
    - Offline, only Argon2id slows them down, but they need something to check a guess against: the server's
      data, or the answer to one unlock (next point). `kennwort-state` does not help, it opens only under AK.
    - This is the price of not typing in the Secret Key after every restart, and the same as in the web app
      (`localStorage`) and the CLI (`device.json`). A strong passphrase, disk encryption and [renewing the
      keys](#schlussel-erneuern-nach-einem-kit-in-fremden-handen-k-307-teil-e) after a loss help. Deleted
      values can stay in the browser's files until it overwrites them.
- **Not defended against, a planted server:** Whoever knows the Secret Key and can write to the profile, or
  gets the person to connect the extension to their address, has the extension sign in at a server of theirs.
  The next attempt to unlock there gives them a signature under a salt and a challenge they chose. With the
  Secret Key they can check guesses of the passphrase against it offline, without any data of the real server.
  The passphrase itself is not sent. The only sign is the server's host above the passphrase field. The same
  goes for the server in the CLI's `device.json` and for the one the mobile app keeps. The web app signs in
  only at the origin it was loaded from, and whoever controls that delivers the app's code as well.
- **Visible on the disk:** which server and which account the extension belongs to, the counter (how often the
  account has written its account state) and the size of the ciphertext.

Tested in `apps/extension/src/account/popup-restart.test.ts` (replay after a restart; also records the missing
and the reset item), `apps/extension/src/account/popup-account.test.ts` (popup and menu write at the same
time), `apps/extension/src/disk-state.test.ts`, `apps/extension/src/device-disk.test.ts`,
`apps/extension/src/storage-guard.test.ts`, `apps/extension/src/account/remembered-device.test.ts` (several
popups, a failing database, an old Secret Key) and `e2e/extension-popup.spec.ts` (a real restart of Chromium;
the content script finds only the page's databases); for web app and CLI
`apps/web/src/offline/local-copy.test.ts` and `apps/cli/src/state-file.test.ts`.

**Unlocking with a passkey (K-707).** An unlocked device sets it up under **Settings → Unlock with a
passkey**:

1. It registers the passkey with Better Auth (WebAuthn, attestation “none”) and queries PRF for a new
   `credSalt` (WebAuthn Level 3, `prf.eval.first`; if the registration returns only `enabled`, a second
   ceremony follows).
2. It seals AK (`sealAccountKey`, way `passkey`, the credential ID in the AAD) and overwrites the PRF output.
3. Only the credential ID and the sealed AK go to the server (`PUT /api/account/unlock-passkeys`, 73 bytes,
   only for a passkey of this account and only once). The account state names the passkey with its `credSalt`
   and the date (`passkeys`, with a tombstone on removal like `linked`).
4. The device remembers credential ID and `credSalt` (`kennwort-passkey` in `localStorage`), neither of them a
   secret; the server does not know the `credSalt`.

Signing in (P-02) and unlocking are one ceremony: the lock screen offers **Unlock with passkey** only for the
account that the device knows, and requests exactly this passkey. The account state must name it with exactly
this `credSalt`, also after merging with the state that the device has kept; otherwise the device stays locked
and forgets the passkey (E-01, E-03, E-07). Passphrase and Secret Key remain alongside.

- **What never goes to the server:** the PRF output, AK and everything derived from them. The client writes
  the response to Better Auth itself (`packages/client/src/session/webauthn-json.ts`), with empty
  `clientExtensionResults`: the browser's `toJSON()` would carry the PRF output along.
- **Without PRF** (browser or authenticator), the client aborts before the server has registered anything; the
  passkey remains only on the authenticator and opens nothing. If a later step fails, the client deletes the
  passkey again.
- **Removing:** first from the account state, then on the server
  (`DELETE /api/account/unlock-passkeys/:credentialId`), where the sealed AK goes with the passkey
  (`ON DELETE CASCADE`).
- **New passphrase or new keys:** With a new passphrase, AK stays the same and the passkey keeps unlocking.
  New keys (P-12, `PUT /api/account/rekey`) delete all passkeys of the account and thus every sealed AK; the
  renewing device forgets its passkey, the others at the latest on the next attempt.
- **Origin:** The web app allows WebAuthn only for itself (`Permissions-Policy`), and Better Auth checks
  origin and rpId. The passkey is therefore valid only if the web app comes from the server itself.

Implemented in `packages/core/src/account/passkeys.ts` and `passkey-unlock.ts`,
`packages/client/src/session/passkey-unlock.ts`, `apps/server/src/account/unlock-passkeys.ts` and
`apps/web/src/session/passkey.ts`.

**Residual risk of the passkey:**

- Whoever has device and authenticator at the same time unlocks without a passphrase; that is the purpose, the
  lock time applies as usual.
- A server that replays the sealed AK and the account state from before the removal opens the account with
  this passkey for a device without a kept account state that still knows the `credSalt` – with the real AK,
  not with one slipped in.
- A device that was not paired again after new keys sees old states, as with the passphrase.
- If the extension puts itself in front of the ceremony as a passkey provider (K-406), a passkey saved there
  has no PRF and ends in the message about missing PRF.

**Changing the passphrase (#185).** Under **Settings → Account → Change passphrase**, the unlocked device asks
for the current passphrase and, twice, for the new one. The rule for a new passphrase ([Account and
unlocking](konto.md#passphrase-andern); `apps/web/src/account/passphrase-rule.ts`, with the list of common
passwords that “To change” also checks against, plus a few German ones) applies everywhere one is created:
also in P-01, P-08, P-12, P-13 and P-25.

1. **The device** (`changePassphrase` in `packages/core/src/account/change-passphrase.ts`) opens the server's
   wrapped AK with the current passphrase and accepts it only if it is the AK of the open account. With a new
   account salt it derives `unlock` and `login` from the new passphrase and the existing Secret Key (F-05) and
   wraps AK anew (F-01, way `passphrase`). Into the account state, merged with the server's and with the next
   counter, it writes the name of the retired ciphertext:
   `SHA-512/256(enc("kennwort/retired-unlock/v1", wrapped AK))`.
2. **The proof:** The Ed25519 key from `login` of the *current* passphrase signs
   `sign("passphrase-change", account ID, salt, login pk, wrapped AK, account state, counter)` (F-03). A
   session alone, such as a stolen token, replaces nothing. The purpose separates the signature from every
   sign-in, and it does not count a second time, because the server then holds the new login key.
3. **The server** (`PUT /api/account/passphrase`, `apps/server/src/account/passphrase.ts`) checks the proof
   against the login key it holds. In one transaction it replaces wrapped AK, salt, login key and account
   state, only at the counter it holds (otherwise `409`, the device merges and starts over), and writes
   `passphrase-changed` to the audit log (P-20). The ciphertext under the Recovery Key, the key block, the
   passkeys and the sessions stay: AK is the same.
4. **The devices:** The changing device replaces the wrapped AK in its offline copy (P-22). The others keep
   their session; at the next unlock, the server rejects the old login key, and they ask for the new
   passphrase. A device that stayed open learns of the change with the next account state it writes, and
   fetches the ciphertexts for its offline copy anew (`followingOtherDevices` in
   `apps/web/src/session/state-changes.ts`): otherwise the retired wrapped AK would sit there next to an
   account state that rejects it.
5. **Without an answer** to the replacement, the changing device asks what the server holds: the new wrapped
   AK means changed, a different one means not. If that is not answered either, it says that it is open which
   passphrase applies (`packages/client/src/account/passphrase.ts`).

**Rollback protection.** A server could deliver the retired wrapped AK with the old salt again and accept the
old sign-in, so that the old passphrase keeps opening. `unlockWithPassphrase` therefore opens nothing if the
account state names that ciphertext as retired (`rolled-back`). Every client (web app, extension, command
line) asks again after merging with the account state it has kept (`playedBack` in
`packages/client/src/session/unlock.ts`), in case the server replays the old account state too;
`changePassphrase` likewise asks before it takes a replayed passphrase as the current one. The names only
grow; two states are merged as a union. The device stays locked, says that the passphrase was replaced (E-07)
and overwrites the AK from the replayed ciphertext in memory.

No format of the ciphertexts changes. New are the field `retiredUnlock` in the account state (missing means
empty), the name of a retired ciphertext and the purpose `passphrase-change`; the tests recompute hash and
signature with `node:crypto` (`packages/core/src/account/change-passphrase.test.ts`).

**Residual risk of changing the passphrase:**

- Because AK stays the same, whoever knows the old passphrase and the Secret Key and has the retired
  ciphertext opens it without any client – the server, a thief of the database from before, an offline copy.
  Only renewing the keys (P-12) protects against that.
- A device without a connection since the change opens its offline copy with the old passphrase until it has
  unlocked with the server again. One that stayed open and has learned of the change opens it only with the
  new one; if its connection drops before it has fetched the ciphertexts anew, it opens with neither until it
  unlocks with the server again.
- A device without a kept account state, or one that has neither unlocked nor written the account state since
  the change, does not detect a server that replays ciphertext, salt and account state from before the change
  together.
- After company recovery (P-13) the retired ciphertext is not named in the account state.
- A client from before this version leaves `retiredUnlock` out when it writes the account state back; devices
  that have kept their account state bring it back in.

**The command line (K-606)** holds no key between two invocations: every command signs in, unlocks, checks,
signs the session out at the end and overwrites AK. On the disk are only server, account ID, Secret Key and
device ID (`device.json`) and the account state sealed under AK (`state.json`), both readable only by the
owner (0600). The passphrase comes from the terminal without echo or, with `--passphrase-stdin`, from stdin,
never from an argument or an environment variable.

**Handing fields to a program** (`kennwort run -- <command>`, issue #297). Variables whose whole value is a
reference `kennwort://<vault>/<entry>/<field>` get the field's value, in the environment of this one program.
What the program and its user's other processes do with it is outside what Kennwort can protect; everything
before that is:

1. Before anything is unlocked, the files of `--env-file` and the inherited environment are read and the
   program is looked up. Once the entries are loaded, the session is signed out and AK overwritten, as for
   every command. All references are resolved before anything starts; one that is missing or ambiguous stops
   the command.
2. stderr shows the program with its full path and arguments and, per variable, field, entry, vault and the
   reference with IDs, never a value; then `kennwort` asks once (`--yes` skips only the question).
3. Then `kennwort` **replaces itself** with the program (`execve`, no shell): the operating system discards
   the memory that held the passphrase, the Secret Key and the other entries. A waiting parent process would
   keep them as long as the program runs, because JavaScript cannot overwrite a string. Exit code, signals,
   terminal and stdin are therefore the program's own.

| Attack | Defense |
| --- | --- |
| Another member names an entry so that it deceives in the question (escape sequences, a reversed reading direction, spaces that fake a further line) | Control and direction characters appear as U+FFFD, runs of spaces as one, names are cut after 60 characters, a reference after 200 and the arguments after 300; the number of values and the reference with IDs do not come from the names |
| Another member renames entries or vaults, so that a reference by name leads elsewhere | Two of the same name are refused, not picked. A single one that took over the name is **not** detected: only IDs are safe, and the question shows them |
| The vault or entry of a reference with IDs is gone (access ended, deleted), and another member names one of their own like the ID | A part written like an ID (16 bytes in base64url) counts only as an ID; without a match nothing starts |
| Another member changes a value that a variable hands to a program which runs it as code (`LD_PRELOAD`, `PATH`, `NODE_OPTIONS`, `BASH_ENV`, `GIT_SSH_COMMAND`, …) | A reference in such a variable is refused, whoever may edit the entry (`apps/cli/src/code-variables.ts`) |
| A value contains NUL and would cut off the variable or end up in an error message | Refused before the question, without the value. Line breaks are allowed: a private key needs them |
| Someone else on the computer writes the env file: other references, or `PATH` and `LD_PRELOAD` as plain text | Refused, as ssh does with its configuration, if it belongs to anyone but the user or root or if group or others may write it; checked on the open file, so that it cannot be swapped in between |
| A pipe or script confirms by accident | Only a terminal on stdin can answer; otherwise only `--yes` |
| A value reaches the process list, a file or a message | Values go only into the environment; references among the arguments are not replaced; messages name variable, title and ID |

**Residual risk of `kennwort run`:**

- The program, everything it starts and every process of the same user can read the values as long as it runs
  (on Linux in `/proc/<pid>/environ`), and it can print them; `kennwort` does not mask its output.
- The list of variables that run code cannot be complete: a program may treat any variable of its own that
  way, and whoever may edit an entry decides what address or option a program gets from it.
- Whoever may write an env file legitimately (a shared repository) decides with `--yes` which fields the
  program gets, and can set any variable in plain text.
- Arguments someone types as a secret show up in the overview.
- Windows has no `execve`; `run` refuses to work there.

**Defends against:** E-01, E-03, E-18.

### P-04 New device { #p-04-neues-gerat }

1. The new device generates an ephemeral key pair (X-Wing), registers the public key with the
   server (`POST /auth/pairings`) and gets a pairing ID and a polling token, of which
   the server keeps only a hash. It shows a QR code with the pairing ID, the fingerprint
   of the key – `SHA-512/256(enc("kennwort/fp-device/v1", pk))` – and a random
   pairing secret `r` (32 bytes) that never goes to the server, and the address of the server it is
   connected to (`s`, spelled as in [F-03](#f-03-signatur-v1)). The key itself (1216 bytes)
   does not fit well into a QR code; the fingerprint binds it just as well. Below the QR code is
   the **device code** from `SHA-512/256(enc("kennwort/device-entry/v2", pk, r, s, pairing ID))`, the first
   60 bits as twelve characters of Crockford Base32.
2. An unlocked device scans it and goes on only if `s` is the address it is connected to itself (see
   “Foreign server” below). It loads the key from the server and accepts it only if its
   fingerprint matches the one in the QR code; this way the key gets past the server without the server
   being able to swap it.
3. Before it wraps anything, it demands the person's consent: the dialog says in one
   sentence that the other device gets the whole account and must be in front of them, and demands the
   device code, which they read off the new device and type in, and their passphrase. The unlocked
   device recomputes the code from `pk`, `r`, the pairing ID and its own server address. It checks the passphrase itself: together with the
   device's Secret Key, it must open the sealed AK of the home account, even if a further company
   is open ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten); checked as when
   deleting the account, [P-28](#p-28-konto-loschen-und-daten-herunterladen)); neither it nor a key
   derived from it leaves the device. This applies to every way in which the link gets into the dialog, whether
   opened (`/link#…`) or pasted. Without both, nothing is wrapped and nothing is sent
   (see “Someone else's link” below).
4. Then it wraps AK, account ID, Secret Key and the hash of its current account state
   (`SHA-512/256` over the sealed account state) to the ephemeral key (F-02, purpose `device`,
   context `r`) and sends the package to the server. What is wrapped is the home account, even if a
   further company is open. Because `r` goes into key derivation and AAD,
   the new device opens no package that the server itself wrapped: the server knows the
   ephemeral key but not `r`, and so cannot force a matching comparison code either; the first answer counts, after that the pairing
   no longer changes. The Secret Key travels along so that the new device later unlocks with the
   passphrase like any other.
5. The server keeps the package and, at the next poll, tells the new device only the
   comparison code (state `answered`): `SHA-512/256(enc("kennwort/device/v1", pk, package))`, the
   first four bytes as a number modulo 10⁶, six digits. Both devices show it – a visible
   second check next to `r`, this time from the unlocked to the new device. Only when the unlocked
   device confirms (`POST /api/pairings/:id/confirm`, only the account that answered) does the
   new device's next poll release the package and a session for this account, once;
   after that the pairing is deleted. The new device accepts the package only if it opens with `r` and
   yields the same comparison code as the one the person agreed to: before the
   confirmation, only the server had named the code. It loads the account state and accepts it only if its
   hash matches. A pairing is valid for ten minutes; the server deletes expired ones the next time a
   device is registered, and it accepts only a package of exactly the size of a device package.

**Foreign server.** A new device, such as the mobile app, may be connected to a foreign server that
passes the pairing on to the genuine one, or puts one of its own there. It sees `pk`, the pairing ID and
everything sent to the new device, and it names the comparison code there, so that code does not
stop it. Without the following it would have a session after the confirmation, or even AK and
Secret Key; in a company recovery ([P-13](#p-13-firmen-recovery)) those of the member.

- **The link names the server.** An unlocked device connected to another one sends nothing and says so.
- **The device code binds everything.** It is the one value the person carries from screen to
  screen, and it covers key, secret, server and pairing ID. The new device computes it with its own
  address, the unlocked one with its own, so a relayed pairing or a changed link fails. To replace the
  link by one with a key of its own, an attacker needs the same code: 2⁶⁰ attempts within the ten
  minutes, not ahead of time, because the genuine server draws the pairing ID. A thousand graphics
  cards with 10⁹ attempts per second each get there with a probability of about 1 in 2,000. Without
  `r` they cannot even tell what they are looking for.
- **The QR code leads to no foreign page.** It is a web address only if the page that shows it comes from
  that server itself. Elsewhere, always in the mobile app, it starts with `kennwort:`, which no
  browser opens: a foreign server's page would otherwise read `r` from the camera app and be the page the person
  sees. “Add device” scans the code itself.

Six digits in the code were enough only as long as nobody but the two devices knew `r`. A commitment before
the other side's random value would keep them, but costs further round trips and does not protect
the consent below, for which the person types the code in anyway.

What remains: a page of the foreign server in a browser is not a new device but that server, and it can show the link and
device code of a pairing it announced at the genuine one. Whoever types that code and their passphrase into the genuine
dialog and confirms gives it the account, as below: both codes match, because the pairing is real. The dialog
therefore names, at the field for the device code, the address that a browser showing it must have. A link without a server comes from an older version
and is refused with a message to update; an older unlocked device expects six digits and says that
the device code is wrong.

**Someone else's link (issue #175).** Anyone can register a pairing without a session; whoever does so knows
the ephemeral key, `r` and the polling token. If they send the link or QR code to a member, “Add
device” opens on the real origin, prefilled. Until issue #175, one click
on “Connect” was enough there: the device wrapped AK and Secret Key to the attacker's key, and the
server released the package even before the confirmation; the comparison code came too late and protected
only the session. If the attacker is the server, AK additionally opens the stored
key block. The defenses, in the order in which they take effect:

- **Typing in the device code (step 3).** One click is no longer enough; without the code, nothing leaves
  the device. This also counts against the server as the attacker, because the check happens in the client, before
  the wrapping. The code follows from `pk` and `r`, so it is no secret from whoever made the
  link: they can send it along in their message. On its own, therefore, not enough.
- **The sentence in the dialog.** It is above the form, before anything is sent, and names what the other device
  gets (the whole account), where it must be (in front of the person) and what to do if link or
  code come from someone else (cancel).
- **Passphrase (step 3).** Whoever sends link and code does not have the passphrase, and a
  member who types it in on request would also give it away on a phishing page. It is always
  demanded: a pasted link comes from outside just like a clicked one, and in both cases the code sent
  along does not hold the attacker up. Unlocking beforehand does not count as this
  consent: it is habit, happens without the sentence in the dialog and also works with a
  passkey. Whoever scans with the camera app and comes upon a locked Kennwort therefore enters the
  passphrase twice.
- **No package before `confirm` (step 5).** Against every attacker except the server: even someone who gets the
  person to enter code and passphrase gets nothing before the person additionally chooses “Code matches – add device”,
  and the dialog asks there whether the new device shows the same code. A server that releases the package
  earlier anyway cannot open it (no `r`).

The way in from outside remains: `/link#…` opens from a camera app or a message. “Add device” also scans the
code itself (`apps/web/src/qr/`), but asks for the same there, because it cannot tell a code in front
of the person from a picture someone sent.

Residual risk: whoever sends a member the link and gets them to enter device code and passphrase
themselves and then to confirm the comparison code gets the account – like someone to whom
they dictate passphrase and Secret Key. If the attacker is the server, it already has the package
as soon as code and passphrase are entered. The attack tests are in
`apps/server/src/adversary/pairing-attacks.test.ts` (no package before the confirmation, over HTTP),
`apps/server/src/adversary/pairing-relay.test.ts` (a foreign server passes the pairing on),
`apps/web/src/pairing/pairing.test.ts` (a server that releases every package immediately gets none without
code and passphrase), `apps/web/src/account/add-device-page.test.tsx` and
`e2e/pairing.spec.ts` (the victim opens the link and clicks “Connect”; the victim pastes link and
code).

A device that the server enters without this procedure has no AK; with the account state, a new device also takes over
the verified root key and does not have to trust anyone on first
contact. The device list shows every
device; signing one out revokes its session.

With every request, every device sends a random device ID (16 bytes, base64url, generated once
and kept in `localStorage`) in `x-kennwort-device` and a name from the browser in
`x-kennwort-device-name`. Neither is secret. The server keeps exactly one session per device and
account: a new sign-in deletes the earlier one of the same device. `GET /api/devices` lists the
account's valid sessions with name, sign-in time, last activity (every request with the
session moves it forward) and one's own marked;
`DELETE /api/devices/:id` deletes a session of one's own account, for others it answers 404.
Signing out revokes only the session: the device still knows account ID and Secret Key and can sign in
again with the passphrase. Only leaving and key change (K-307) take access away entirely.
“Sign out this device” additionally deletes account ID and Secret Key from the device.

For each account, the server remembers the device IDs from which it has signed in (`known_devices`),
even beyond the end of the session. If one signs in that it does not know for the account – with
passphrase, Recovery Key, passkey or through a pairing –, it writes the person exactly one
notification `new-device` ([P-24](#p-24-mitteilungen-und-web-push)). A sign-in without a device ID or with
a malformed one counts as new every time; otherwise whoever leaves out the header would go unnoticed. The
first device of a new account (creating a company, invitation, identity provider) is only remembered. If
another device of the account signs one out, the server forgets its device ID again, no matter how it
had signed in: otherwise every further sign-in would stay silent after the person has turned away an unknown
device. If a device signs out itself or an older session of its own, it stays
known.

The device chooses the device ID itself, and it is all by which the server recognizes a known one:
whoever has the ID of a known device signs in as that device. The server therefore gives it out in
no response; the account's data export
([P-28](#p-28-konto-loschen-und-daten-herunterladen)) names only its SHA-256 checksum. The
notification reliably reports only the **first** sign-in of an unknown device, by someone who has
passphrase and Secret Key or the kit. Whoever was signed in once can come back silently,
under their own ID, if they signed themselves out before the person does. Only
[renewing the keys](konto.md#schlussel-erneuern), which the notification advises, shuts them out.

The device that the notification warns about has a session of the account at the same instant and
could otherwise remove the notification itself. A `new-device` notification is therefore **held** for seven
days. Who may mark a held one as read or delete it during this time depends
on the account's **oldest** held notification:

| Session | may remove a held notification |
| --- | --- |
| of a device that the account already knew before the oldest held notification | yes, any |
| of a device that a held notification warns about, or that became known after the oldest one – including one that was signed out by another and has signed in again | no, none, not even those about later devices |
| without a device ID | no, none |
| any, if the notification is older than seven days | yes: it is no longer held |

The oldest held notification ends in two ways: after seven days, so that nobody who has only
a new device left keeps it forever, or when a device from the first row deletes
it – that is the person's word that the new device is theirs; marking it as read is not enough
for that. After that, the next one is the oldest. So a new device counts as known only when
its own notification and every older one is seven days old or deleted in this way; until then it does not
clear away the notifications of later sign-ins either, which it can trigger itself. Notification and
device carry the same point in time, so that a device is never known before its own notification.

Nothing else removes a held notification either: the upper limit of 200 notifications per account
counts held ones separately and never deletes the oldest of them, only the middle ones; the list always
shows the oldest, plus the newest. Otherwise the new device would bury the notification under ones
that it triggers itself (retrievals of its own one-time links, further sign-ins). “Mark all read” leaves
held ones out, and the device shows them with the reason why they stay. Every sign-in of an
unknown device still writes its own notification; they are not combined. A
malicious server can omit the notification (residual risk of P-24).
Implemented in `apps/server/src/auth/devices.ts`, `apps/server/src/notifications/held.ts` and
`apps/web/src/frame/devices-section.tsx`.

What the pages of the web app load from the server (devices, members, policy) is held by
TanStack Query (`apps/web/src/queries.ts`): one cache per opened account, only in memory, without a
persister, cleared when locking. The query keys name only the data, never a token,
a key or a secret; the token comes from the session at load time.

Implemented in `packages/crypto/src/device.ts` (fingerprint, device code, comparison code),
`packages/core/src/account/pairing.ts` (package, first unlock),
`apps/server/src/auth/pairings.ts` and in the web app in `apps/web/src/pairing/` (the consent
in `consent.ts`). The device package (F-02) and the comparison code are the same as before issue #175;
new is only the device code, `kennwort/device-entry/v2` since it names the server (v1 had six digits), with its own test vectors
(`packages/crypto/src/device.test.ts`). In the web app
the QR code is a link to `/link` of the server with ID, fingerprint, `r` and `s` in the fragment: the camera app of the
unlocked device opens it, the app reads the fragment once before the first render and removes
it immediately from address, history and the router's state (`takeStartFragment` in
`apps/web/src/navigation.ts`), and likewise for the link of the recovery kit to `/unlock` and for the
invitation to `/invite` ([P-08](#p-08-einladung)); the link can also be pasted. If someone opens
such a link in the tab that is already on the same page, the browser does not reload the page
and changes only the fragment: the navigation catches that (`popstate` and `hashchange`), takes the
fragment out in the same way before the router loads the address, and gives it to the open page,
which starts over with it (`onFragment`). The new device polls every four seconds.

**Defends against:** E-09, E-10, E-25.

### P-05 Creating a vault and adding members { #p-05-tresor-anlegen-und-mitglieder-aufnehmen }

1. Creating: VK₀ is random; the genesis entry of the membership log
   ([P-06](#p-06-mitgliedschafts-log)) names the creator as manager.
2. Adding: a manager checks the new member's certificate
   ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)), wraps VKₑ to their X-Wing key
   (F-02) and signs a log entry with account, fingerprint, role (read, edit,
   manage), optionally an expiry time, and the commitment to VKₑ. The server stores neither
   an `add` nor a `role` with “manage” for an account that has left the company (400, `left`).
3. The new member unwraps VKₑ and checks the commitment against the signed log entry of their
   epoch; a package that the server built with a key of its own does not match (E-16).
4. Requesting access: the server only stores a request; only a manager carries out step 2.
   Built: `POST /api/vaults/:id/requests` (an account of the company that is not a member), `GET` and
   `DELETE` for the current managers (whoever asked may also withdraw); a stored
   `add` or `role` for the account deletes the request. A member whose time has expired is
   still in the log and requests again; they are approved with `role` without an expiry time, because
   `verifyLog` does not accept a second `add`. The client can approve only for an account whose
   certificate is confirmed by the pinned root key.

This is how it is built: `createVault` and `addMember` in `packages/core/src/membership/vault-ops.ts`
generate the entry and the VKₑ wrapped to the member; `changeAccess` and `removeMember`
sign `role` and `remove`, `openVaultKey` unwraps VKₑ only if the log binds it. The
server stores both (`POST /api/vaults/:id/log` with the entry and, exactly for `create` and
`add`, the wrapped key); `GET /api/vaults` names the vaults in which the account
is a member according to the log, `GET /api/vaults/:id/log` and `/keys` give log and own keys
only to accounts that are currently members; whoever was removed or has expired sees no
new entry any more. They keep their old key nevertheless; only the key change
([P-11](#p-11-austritt-und-schlusselwechsel)) distributes a new VK, which they do not get.

The name of a vault is stored at the server as an F-01 ciphertext with VKₑ:

```text
name = F-01(VKₑ, name in UTF-8 NFC, 1 to 100 characters, purpose = "vault-name", context = vault ID, epoch)
```

Since #177, the membership log binds it: at creation and at every renaming, a
manager signs an entry `rename` ([P-06](#p-06-mitgliedschafts-log)) with
`name-commitment = SHA-512/256(name)`, and the server accepts the ciphertext only together with exactly
this entry (`POST /api/vaults/:id/log` with `name`; the earlier route `PUT …/name` no longer
exists). The client shows only the name whose hash matches the newest commitment of the verified log,
opened with the key of the epoch of this entry (`boundName`, `renameVault` in
`packages/core/src/membership/vault-life.ts`, `sealVaultName`, `openVaultName` in `vault-name.ts`).
If the server delivers a different ciphertext – an earlier name, that of another vault or
none –, the client does not open the vault (`name-rollback`); the same applies to emergency access
([P-14](#p-14-notfallzugriff)). After a key change, the manager's client seals
the name anew and appends `rename` again for it; until then the older key reads it, and
whoever was added only after that sees “Unnamed vault”. There is no renaming as long as a
key change is due.

Residual risk: a vault from the time before #177 has no commitment yet; its name opens as before
with the key of the epoch that the server names, and the server can replay an earlier name
until a manager renames the vault or changes the key. And as with every entry
of the log, the server can show a device that has never seen the newest `rename` the log
before it ([P-06](#p-06-mitgliedschafts-log)).

Web app and extension load every vault through `loadVaults`
(`packages/client/src/vaults/vaults.ts`): check the log with `verifyLog` against the remembered head, accept VKₑ only
with a matching commitment, open only as long as the account is a member according to the log and one's own
clock, remember the new head in the account state.

Adding, changing a role and removing are signed by the manager's client in
`apps/web/src/vaults/vault-members.ts`; it allows adding only accounts whose certificate the
pinned root key confirms, and the signed time is never earlier than that of the last
entry. If the server answers `409`, another device has written first: the client reloads the
log before it tries again.

The web app creates the personal vault only for an account that has never seen a vault
(no logs in the account state): if the server withholds an account's vaults, no new
vault covers that up. Its ID is `kdf(AK, empty, "kennwort/personal-vault/v1", account ID)`, truncated to
16 bytes; two devices of the same account choose the same one, and only the first genesis entry counts.
If the account has renewed its AK ([P-12](#p-12-recovery-kit)), the first ID is in the account state
(`personalVault`) and takes precedence over the derivation.

**Defends against:** E-02, E-05, E-06, E-16, E-27.

### P-06 Membership log { #p-06-mitgliedschafts-log }

One log per vault, a hash chain of signed entries:

```text
entry  = enc("kennwort/log/v1", vault ID, seq, previous-hash, epoch, action, account ID,
             fingerprint, role, valid-until, vk-commitment, time, signer ID, last-seen)
         ‖ F-03 signature(signer, "log", …)
hash   = SHA-512/256(entry)
action ∈ { create, add, remove, role, rotate, rekey }
vk-commitment = commitment(VKₑ, "vault-key", vault ID, epoch)    (F-02; empty for remove, role
                                                                  and rekey)
```

Since #177, two actions have version 2 of the entry: the same fields under a label of their own,
followed by the commitment to the sealed name ([P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen)).

```text
entry₂ = enc("kennwort/log/v2", …the fields of v1…, name-commitment) ‖ F-03 signature(signer, "log", …)
action ∈ { rename, delete }
name-commitment = SHA-512/256(F-01 ciphertext of the name)    (32 bytes for rename, empty for delete)
```

Both name the signer themselves as the account, with an empty role, without expiry time, fingerprint
and `vk-commitment`, in the current epoch; only a manager may sign them. `delete` ends
the log: after it, `verifyLog` accepts no further entry. An entry of version 1 carries no
`name-commitment`; an appended one that its signature does not cover is rejected by `verifyLog`. The
test vectors are in `packages/crypto/vectors/log-v2.json`, computed with libsodium and `node:crypto`.
A client that does not know version 2 does not open a vault with such an entry
(unknown action), instead of skipping over it.

On the wire, the actions are called `create`, `add`, `remove`, `role`, `rotate`, `rekey`, `rename`
and `delete`.
For a member whose account has renewed its keys ([P-12](#p-12-recovery-kit)), `rekey` (since K-307 part e)
names the fingerprint of the new bundle, with the same role
and the same expiry as before; signed by the member themselves with the new key, regardless of
their role, or by a manager. The encoding of the entry remains `kennwort/log/v1`; new is
only the value of the action, which the signature covers like any other.

At every retrieval, the client checks the whole chain from its genesis and compares it with its last head:

- `seq` without gaps, `previous-hash` matching, genesis with `seq = 0` and a zero hash (omitted,
  swapped, inserted: E-07);
- every signature valid, the signer a manager at that point in time, their key and that of the
  member certified by the company (unsigned, foreign: E-06, E-07). The check uses the
  certificate of exactly the bundle that the log names for the signer at this position; for
  `create` and for a member's own `rekey`, the bundle of the entry. A certificate
  of a bundle that the account has replaced ([P-12](#p-12-recovery-kit)) counts only for entries
  whose signed time is before the issue of the next certificate (plus the five minutes of
  clock skew); this way old logs keep verifying, but the old key appends nothing more.
  Likewise, a certificate from a root key that the account has replaced after a confirmed change
  ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)) counts only for entries before the
  change and only if it was issued before it. “At that point in time”
  means at the signed time of the entry; these times never decrease and are at most five
  minutes ahead of the verifier's clock (`CLOCK_SKEW_SECONDS`), because the devices' clocks
  drift apart.
  Residual risk: a manager whose access has expired can still append entries with a time before
  the expiry, as long as nobody has written after it;
- every VKₑ that the client unwraps matches the `vk-commitment` of the entry `create` or
  `rotate` of its epoch (slipped-in vault key: E-16);
- the last head (`seq`, `hash`) is stored; a shorter log or a different hash at a
  known position is an attack, not an update (replayed: E-07);
- a vault counts as deleted only if the verified log ends with `delete`. If the server calls
  a vault deleted whose log does not show that, the client reports `not-deleted` and forgets
  nothing; if it later delivers the log of a deleted vault without the `delete`, that is a
  rollback. The client that deletes remembers the head with its `delete` immediately, so that
  a server that only confirms the deletion and keeps delivering the vault as before is noticed too;
- if the log names for a member a bundle that their account has replaced (`superseded`), or
  if a `rekey` is not yet followed by a `rotate`, a key change is due
  (`rotationDue`): whoever has the old keys knows VKₑ, so nobody writes until then.

Against a fork (E-08), every signed entry and every signed write of an
entry carries the last seen log head; if a client comes across a head that is not in its
chain, it warns. Residual risk: a fork is noticed only when the separated members
see something of each other again.

Implemented in `packages/core/src/membership/` (`verifyLog`, certificates per F-06); like
`packages/crypto`, with mutation tests at a threshold of 100%.

The server keeps the chain only whole, so that an honest server stores nothing that a client
discards: it accepts the genesis entry only from the account that created the vault with `POST /api/vaults`,
so that no colleague occupies a new vault before its creator does. It accepts an
entry only from the signed-in account, with the next `seq` and the hash
of the last one (otherwise `409`), and only if `verifyLog` accepts the stored chain with the new entry
– with the company's root key and the certificates it holds. This makes the same rules apply on the
server as in the client: valid signature, manager at the signed time, `add`
only for non-members, `role` and `remove` only for members, times that never go back
and are at most five minutes ahead of its clock. In addition, the signer must currently be a member by the server's
clock: a manager whose access has expired appends nothing more even with a
backdated time (the residual risk above remains only against a malicious server).
Which rights a current member has is decided by `verifyLog` at the signed time, which never
goes back: a manager any entry, any member their own `rekey`.
On `delete`, the server deletes the vault's ciphertexts in the same transaction: entries with
all versions, shares, wrapped keys, requests and the name. What remains is the vault's
row, so that nobody creates a new one under the same ID, and the log as evidence: whoever was a member
at the deletion gets the vault named in `GET /api/vaults` with `deleted` and may
only still read the log. Keys, entries, shares, requests (new ones too) and the vault's live stream
answer with 404, a further log entry is rejected (403, at an old position
409). Vault keys that are wrapped in an emergency grant ([P-14](#p-14-notfallzugriff))
are no longer delivered by the server for a deleted vault, and the trusted person's client
opens no vault whose log ends with `delete`. The device also removes the entries and
the wrapped keys of the vault from its offline copy ([P-22](#p-22-offline-kopie)). There is no grace period in the trash
for vaults: it would mean that the server keeps ciphertexts and keys of a vault
that a manager has deleted. Residual risk: no client can check whether a malicious server really
deletes; and a device that has never seen the `delete` gets from it the log
before it. If the server simply leaves a vault out of the list, that looks to the device like
a removal from the vault, because whoever was removed no longer gets a log either: the vault
disappears without a notice (as already before #177). The app never calls it deleted in that case; the
notification `vault-deleted` names vault and person only if the device has checked the signed `delete`,
and then the person who signed it, not the one the server names; otherwise it
says that only the server reports it. No client deletes the personal vault: the check is in the client
(`deleteVaultFor` in `packages/client/src/vaults/vault-life.ts`), because the server does not know
which vault is the personal one.

Whoever is removed and added again gets the key wrapped anew. The server accepts a
`rotate` only with the new VK for exactly the members of the log
([P-11](#p-11-austritt-und-schlusselwechsel)). Whether an
entry counts is nevertheless decided by every client with `verifyLog`, regardless of what the server
has let through.

**Defends against:** E-06, E-07, E-08, E-16, E-19.

### P-07 Company root key and certificates { #p-07-firmen-wurzelschlussel-und-zertifikate }

- When the company is created, the owner generates an Ed25519 root key; its private part is
  wrapped to every owner and admin (F-02). The first owner has it in their account state.
  When an owner gives another account a role (`PUT /api/members/:id/role`), their
  client signs a new certificate with this role and, for owners and admins, wraps the private
  root key to the certified bundle (F-02, purpose `root-key`, context company ID and
  account ID); an employee gets none, and the server deletes an earlier one. The recipient's
  client fetches it with `GET /api/account/root-grant` and accepts it only if its public
  part has the pinned fingerprint; it rejects a key that the server wrapped itself.
  After that it is in the account state, for every device of the account. Only an owner gives roles, never to
  an account that has left (409, `left`) and
  never to themselves: so there is always an owner left; for this the server checks the caller once more in
  the same transaction in which it writes. Whoever becomes an employee loses the
  root key on the server, but not a copy they already have; the new
  root key protects against that (below).
- **Remembering certificates.** When a client loads the members, it remembers in the account state, for
  each account, the newest valid certificate it has seen, together with its bundle (`rememberCertificates` in
  `packages/client/src/root/certificates.ts`). The web app does so for the members page, the vaults,
  emergency access, “Add device” and renewing the own keys; the extension and the command line do so with
  the vaults.
    - An older one that the server replays afterwards no longer counts, neither for name and role nor for
      accepting a root key: the account is then invalid, and nobody wraps anything to it.
    - Only a certificate signed by the root key in force is remembered: with a
      replaced one, whoever kept it could displace the real one. For the same reason, once a new root key is
      confirmed, the account state counts every certificate from the change on as seen just before it
      (`capAtRootChange`): a real new one is never earlier than the change. It also notes for good which
      accounts had other keys before (`rekeyed`), so that neither an invitation ([P-08](#p-08-einladung)) nor the
      first confirmation of someone who came through the identity provider
      ([P-25](#p-25-anmeldung-uber-openid-connect)) confirms them again.
    - If the server does not accept the account state, what the device has seen still counts as long as the
      account stays open there, and after that where the device keeps the account state itself (the home
      account's offline copy, extension, command line).
    - A client issues a new certificate later than the one it replaces, whatever its own clock says, and the
      server takes no other. If two owners change the same role at almost the same time, it refuses a
      certificate that is not later than the one it holds, and one signed by a root key that was replaced
      meanwhile (409, `stale`): otherwise the account would be invalid on every device that has seen the
      first one. The second owner's client then loads the members anew and says that someone else was first.
      A first confirmation, too, counts only when the root key of now signed it: one by a replaced root key would
      be valid nowhere and block the next one.
    - The client that gives a role or a name, or confirms renewed keys or someone who came through the
      identity provider, remembers the new certificate as soon as the server has taken it, not before: if the
      upload fails or another owner was first, the server rightly serves another one. If only the answer is
      lost, the next load of the members shows the new one, and the client remembers it then. A server that
      claims a failure although it has stored the new certificate can still show this client the earlier one until
      then, and so can one whose answer finds the app closed; the owner then has no confirmation that the
      change went through. When another device of the account has replaced the root key meanwhile, the client never
      counts the change as taken, whatever the server claims. If the server takes a role or such a confirmation but refuses the account
      state, the app reports a failure too, because only this device knows the new certificate.
    - A client accepts a new bundle for a known account only with a newer certificate; when it merges two
      account states, the bundle of the side wins that has seen the newer certificate, otherwise a different
      bundle remains an attack, except where both count as seen just before a change of the root key: there the
      next certificate decides.
    - The server can still deceive a device that does not know the newer certificate this way; only a signed
      log of the company roles will bring gapless proof.
- **Certificates of replaced bundles.** If an account has renewed its keys ([P-12](#p-12-recovery-kit)),
  the server keeps the certificates of the replaced bundles (table `superseded_certificates`,
  in `GET /api/members` as `previous`), so that the logs and records signed by the old
  keys verify; every client checks these too under the pinned root key and
  accepts only those that are older than the current one. If the server delivers a current one that is not
  correct, or none although the client has seen a newer one than the newest of the previous ones,
  it has hidden or falsified the certificate that limits the previous ones: the account then counts as
  invalid, and the previous ones do not count, instead of the old keys signing without a limit
  again.
- The root key signs the employees' key bundles (F-06) and the
  company policies, among them the company recovery key and whether company recovery is on.
- **Member names (F-06 v2).** Whoever picks someone when sharing or adding picks them by
  name. As the name of an account, a client therefore shows only what is in the checked certificate
  (`checkMembers`, field `name`); what `GET /api/members` gives as a name beside it (the invitation's
  label, the name from the identity provider) is the server's word and appears, wherever
  a person is shown or chosen, only as “… (name unconfirmed)” (`unconfirmedName`), and not at
  all if it contains a hidden character or the account is not trustworthy. If the
  server swaps the names of two confirmed accounts, that changes nothing about signed names; if it swaps
  them in the certificates, or the certificates themselves, both accounts are invalid, and no client
  wraps anything to them.
    - An account gets its name with its first certificate: for an invitation, the one the
      inviter typed in. Their client remembers it for this in the account state
      (`invitationNames`) before the server learns of the invitation, and when confirming signs
      this one, never the label the server delivers. The first owner signs their own during
      setup ([P-01](#p-01-konto-anlegen)). For an account from the identity provider
      ([P-25](#p-25-anmeldung-uber-openid-connect)), the owner or admin enters it in the dialog of the
      code comparison; the name from the identity provider is only the suggestion.
    - A new or changed name is a new certificate for the same bundle and the same
      role, issued later than any the signing client has seen for the account
      (`nameMember`), signed with the root key, which only owners and admins hold.
      `PUT /api/members/:id/name` accepts it only from an owner or admin, only for an account with a
      certificate that is still in the company, only with a name, with a valid signature of the
      root key the server holds, for the same keys and the same role, and later
      than the certificate it replaces; it writes `member-renamed` to the audit log. This is also how an
      owner or admin adds the name of an account whose certificate does not have one yet
      (v1, confirmed before this version), their own included.
    - **Whom the account belongs to** the certificate does not say, only which keys it has. When an
      owner or admin adds a name, the dialog therefore shows the comparison code of the bundle
      (F-04) to which the name is signed, and they compare it with the code that the person
      sees on their own device under “Show my code”. What the server gives as a name
      is shown beside it as the server's word and is never copied into the field: otherwise the
      company key would sign a name that the server had swapped before. For one's own account the
      comparison is not needed; the client signs one's own name only to the keys it holds itself.
      A name that is already signed can be changed without a comparison: it is already bound to these
      keys.
    - A client does not sign the same name for two members who are still in the company
      (compared after NFKC and in lower case): not when adding or changing a name, not with the
      identity provider, and an invitation whose name has been taken in the meantime it confirms
      without a name. The server does not check this.
    - Every certificate a client newly issues takes over the name from the checked one: for
      a new role, a new root key and after a key renewal
      ([P-12](#p-12-recovery-kit), from the newest previous certificate). The server accepts a
      role or a root change only with an unchanged name; only the step above
      changes a name.
    - A name under a root key that the company has replaced (status “Old company
      key”, or the previous certificate of a renewed bundle) counts like the server's
      word: whoever kept the old key can backdate a certificate with any
      name.
    - Residual risks: if the server replays an earlier certificate of an account, a device that does
      not know the newer one shows the earlier signed name or, for a certificate without a name,
      “Name unconfirmed”; never the name of another account. Whoever adds a name without comparing the code
      signs what they believe to be right; as with every comparison code, only the
      comparison protects. Letters of different scripts that look the same (Latin a,
      Cyrillic а) remain possible: only an owner or admin signs a name, and they
      see it as they do. There is no separate signed log of name changes, just as there is none
      of the company roles.
- Clients pin the fingerprint of the root key on first contact (TOFU) and show
  it for comparison. A different root key or a new bundle for a known account
  triggers a clear warning and is not taken over silently.

- The first owner sends the public root key along when creating the company; the server
  returns it under `GET /api/company`. A client accepts it only if its fingerprint equals the
  pinned one, and uses it to check every certificate of the member list (`GET /api/members`):
  a member is confirmed only with a certificate of this root key for exactly their account,
  their keys and their role. If the root key does not match, the client trusts no
  member and says so.
- An owner signs the **company policy** (F-07) with the root key
  (`PUT /api/company/policy`); the server accepts it only from owners, for this company, with a
  valid signature of the root key from the setup and with a higher version, and returns it
  with `GET /api/company`. Every client checks it under the pinned root key, remembers
  the highest version in the account state and no longer accepts an older one, nor “no
  policy” after it has seen one. Its lock time then applies, counted from the last
  use: if the policy arrives only after unlocking, its arrival does not postpone the
  automatic lock, and an account that has already been unused for longer locks at once. A policy that does not
  pass changes nothing: the client stays with the last valid one and shows a warning. For this its
  lock time is in the account state together with the version; even after a reload or on
  another device the server cannot extend it by leaving out the policy.
  The **company name** is in the same policy (F-07 v2). Clients show only this one in the sidebar,
  settings and recovery kit, remembered in the account state, and “Own company” without it;
  there is no word of the server for it. Whoever may sign the policy can change it: an
  owner with the root key. Every new policy (lock time, company recovery, new
  root key) takes over the name from the checked one. The server cannot pass off an earlier name to a
  device that knows the newer version; from one that does not know it, it can withhold it
  like any policy.
  With `recovery = 1` it names the fingerprint of the company recovery key
  ([P-13](#p-13-firmen-recovery)); a client deposits only to this key.
- The pinned fingerprint is in the key block under AK
  ([Key hierarchy](#schlusselhierarchie)), not just on one device: every device of the account
  checks against it, including one that unlocks with passphrase, recovery kit or company recovery.

**New root key (K-307 part f).** If an owner or admin leaves the company or becomes
an employee, they keep a copy of the root key and could, together with a server, certify
bundles or sign a policy. Therefore the client of the owner who
removes or demotes them replaces the root key at once; by hand this works under “Members” →
“Create a new company key” (`replaceRoot` in `packages/client/src/root/root-change.ts`,
`rotateRoot` in `packages/core/src/membership/root-rotation.ts`). In one go it

1. generates a new Ed25519 root key and signs the change with the old and the
   new one (F-14);
2. issues to every member whom the old key confirms and who is still in the company a
   certificate of the new one, for the same bundle and the same role and later than any it
   has seen for the account; whoever has left gets none;
3. wraps the new private key to every owner and admin who stays (F-02, purpose
   `root-key`), including itself: if writing its account state fails afterwards, it gets
   the key back this way;
4. signs the next policy (F-07) with the same lock time, the same company name and
   the same company recovery key under the new root key.

`PUT /api/company/root` accepts this in one transaction, only from an owner, only as a change from
the root key the server holds (otherwise `409`: a second change from the old key does not get
through on an honest server), with a time within the five minutes of clock skew, with
certificates for exactly the accounts that are still in the company and have one, with packages for exactly
the owners and admins among them, and with a policy that names the company recovery key it
holds. It keeps every change in the table `root_changes` (migration `0023_root_changes`) and returns
all of them with `GET /api/company` as `rootChanges`, puts the old certificates into the history
(`superseded_certificates`, `previous` in the member list) and replaces the wrapped
root keys. An account that has left keeps the certificate of the old key.

**Only after confirmation.** Someone who has left can sign the change too. Therefore no client accepts
a change because of its signatures (`rootOf` in `packages/core/src/membership/root-change.ts`):
if a chain of signed changes of this company, whose times never go backwards, leads from the pinned
root key to the one the server delivers, the page “Members” shows the comparison code of the
new key (60 digits, F-04) and asks to compare it with an owner, ideally
in person or on the phone. Everyone sees the code of the key their account has pinned under
“Company key” on the same page. Until the person chooses “Code matches, take it”,
the client trusts no member, checks no policy and opens no vault. After that the new
fingerprint is in the account state, the old key with its successor and the time of the change
in `retiredRoots`, and in the key block under AK, which the client rewrites
(`PUT /api/account/key-block`, only in the size of a key block and only with a signature of the
account's own Ed25519 key over account and key block, purpose `key-block`: the key block holds
the private keys, and a session alone may no more replace it than the ways to unlock). Every device of the account follows
when merging the account state; a key block that still names the old one follows the
confirmed chain when unlocking (`followRoot`). The account state forgets the old private
key; an owner or admin fetches the new one as with a role
(`GET /api/account/root-grant`). The owner who creates the change confirms it themselves with this
action.

**No second change.** The client rejects as a fork (`root-fork`) a change from a key that the account has replaced to one
other than the confirmed successor, and two changes from the same key side by
side; likewise a replaced key that the server keeps delivering as
the current one (`root-retired`). It does not merge two account states with different successors
of the same key.

**Certificates of the old key.** After the change, a certificate of the old
root key counts only if it was issued before the change, and only for log entries whose
signed time is before the change, plus the five minutes of clock skew (`verifyLog`, P-06). In
the member list an account with such a certificate is called “Old company key” (`former`),
never “Confirmed”, and no client wraps anything to its bundle. This way the logs signed by an
admin who has left still verify, but they can append nothing more with the old key. Whoever
stays is certified under the new key in the same go; their old certificate counts only for
what was signed before. This is the limit that K-307 part e drew for replaced bundles: old
certificates until the new certification, not after it. Records without a signed time (P-09)
the client still checks with the bundle that the checked log names.

Residual risks of the new root key:

- A device to which the server never shows the change stays with the old key; for this device
  the person who left can go on certifying bundles together with the server. The owner tells the members
  that there is a new company key, and every device shows the code of its own.
- Whoever chooses “Code matches” without comparing also accepts a change that the person who left
  slips in together with the server; as with every comparison code, only the comparison protects.
- Backdated log entries and certificates of the old key are possible as long as nobody has written in the vault
  since the change and the client does not know a newer certificate for the account
  yet, as with expired managers (P-06) and replaced bundles (P-12).
- If the server rolls a device's key block and account state back to the state before the confirmation,
  it trusts the old key again until it confirms the change anew; the
  web app's offline copy holds the newer account state and merges it back in.
- Company recovery (P-13) and emergency access (P-14) compare the root fingerprint in the
  other account's key block: an account that has not confirmed the change yet cannot be
  recovered until then, and full access to it does not open.
- An admin who stays also holds the new root key (see P-13, “Root key beats
  owner role”).

Residual risk of first contact (TOFU): accounts that come about without an invitation link (OIDC),
mitigated by the comparison code. Whoever is invited by link gets the fingerprint in the
link ([P-08](#p-08-einladung)) and needs TOFU on none of their devices; the owner generates the
root key themselves.

**Defends against:** E-02, E-05, E-10.

### P-08 Invitation { #p-08-einladung }

1. A manager generates an invitation secret `s` (256 bits); the link carries `s` and the
   fingerprint of the company root key in the fragment (`#…`), which never goes to the server.
2. The invited person's client chooses its account ID itself (16 random bytes), derives
   its login key with it ([P-02](#p-02-anmelden)) and on accepting sends only the
   public part; of the invitation token the server keeps only a hash. The client accepts
   the root key only if it matches the fingerprint in the link,
   and checks the company policy with it before it wraps anything to the company recovery key
   ([P-13](#p-13-firmen-recovery)). A substituted root key together with a policy
   with its own recovery key fails here (E-01, E-10).
3. The invited person's client creates the account, signed for this server ([P-01](#p-01-konto-anlegen)), and sends its
   bundle with `HMAC-SHA-512(kdf(s, empty, "kennwort/invite/v1", invitation ID), bundle)`.
4. The manager's client checks the MAC and only then certifies the bundle
   ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)).

Accepting does not ask for the name: it is signed by whoever sent the invitation, namely the one they
typed in themselves ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)). Anything the invited person stated
would arrive only as the server's word and change nothing about it; the page therefore says who gives the
name. Before that it shows who invites and to which company, as the link says it
(`by` and `company`). **These two names prove nothing:** whoever makes or alters a link can
write any name into it, just as they can choose any root key. The page therefore shows them as
what the link says and as not checked, and advises going on only with an invitation one expects.
It takes a name only in the form of a signed one (1 to 64 characters, no control, direction or
invisible characters), shows it as text and otherwise leaves it out; the rest of the link then
works as without a name. Nothing depends on the names: token, `s`, root fingerprint and MAC are used
exactly as before. A link from an older app has no names; an older app ignores them in a
new link. After accepting, the client checks the company policy under the root key from the
link, and the recovery kit names the signed company name. It shows the keys at once; as long as the
check is running, or if it fails, the line with the company is missing on the page and in the PDF.
If the company signed another name than the one in the link, the page says so above the kit: the
company may have been renamed, or someone altered the link. The name is signed by the company the
link leads to, so a foreign company that also calls itself by the expected name goes unnoticed here; only
the way the link came protects against that. The name of who invites is not compared.

A bundle that the server substitutes has no valid MAC; a root key that it
substitutes does not match the link. The invitation is thus checked in both directions.

This is how it is built: the manager's client chooses the invitation ID (16 random bytes) and `s`
itself and stores `s` on the server sealed under its own AK (F-01, purpose
`invite-secret`, context the manager's account ID and the invitation ID). This way it can check the answer
later too, and on another of its devices; the server cannot open `s`. The link
is `/invite/<id>#token=…&s=…&root=…`, with `&by=…&company=…` after the token when they are signed: the name of
whoever invites, from their certificate, and the company's, from its policy
([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)); never a name that only the server states. The invited person's app reads the fragment once, before
it displays or requests anything, and removes it at once from the address, the history and the router's
state, like the links of [P-04](#p-04-neues-gerat) and [P-12](#p-12-recovery-kit); so the
secret is neither in the address bar nor in the history while the page is open or after the
invitation has been accepted. The invited person sends the MAC with their keys
(`PUT /api/account/keys`, field `inviteMac`). `GET /api/members` shows every member of the company the role,
public keys and certificate of every account; the sealed secret and the MAC go
only to the manager who created the invitation, as long as the account has no certificate. To the
invited account itself, and only to it, the list names in its own row who created the
invitation (`invitedBy`, an account ID): with this the app says who still has to confirm, with the
name from the list, as everywhere the signed one or “… (name unconfirmed)”. Who sent the invitation
is the server's word and confirms nothing; a server that lies here only names the wrong
person. Without a certificate the client creates no vault, not even
the personal one: no client accepts a log whose signer has no certificate
(`newVault` in `packages/client/src/vaults/vaults.ts`, [P-06](#p-06-mitgliedschafts-log)). Because no notification
reports the confirmation to it ([P-24](#p-24-mitteilungen-und-web-push)), its client reloads the vaults every ten
seconds (not while the tab is hidden; `apps/web/src/members/own-status.ts`) until it
is there; this load then creates the personal vault (`apps/web/src/vaults/vault-store.ts`).
The manager's client opens `s`, checks the MAC and uploads the certificate with `PUT /api/members/:id/certificate`. The
server accepts it only from owners and admins, only for this account, this company, the uploaded
keys and the role the account has, and only once; with it, it writes `member-certified` to the
audit log. With the account's own keys (`PUT /api/account/keys`) it accepts a certificate only from the first
owner, who created the company with the setup code, and only with the role `owner`; an
invited person thus cannot store a certificate of their own. `GET /api/invitations` shows open invitations (not accepted, not
expired) to the company's owners and admins with label, day and
expiry, never with token hash or sealed secret. The client calls an invitation of its own by
the name from `invitationNames`, never by the label; the label of an invitation that
another account created is the server's word and is shown as “… (name unconfirmed)”.
Otherwise a server that swaps two labels could have one person's link copied for the
other, and the other's account would get the first one's name signed on confirmation
(#190). `DELETE /api/invitations/:id` takes back an
open invitation: the server deletes the row in one statement, only as long as it is open
and only for owners and admins of the same company, and writes `invitation-revoked` to the audit log; the
link's token matches nothing after that, and of taking back and accepting at the same moment
exactly one wins. Only the device that generated the finished link has it, in memory
until it locks; it stores it nowhere. Nobody else knows the token (the server only its
hash), so the link cannot be formed again later, even though `s` is sealed on the
server. There is no comparison code for the way via the link: the MAC under `s` is the
check (step 4). An invitation always makes an employee: the client certifies the role `member`,
no matter what the server claims. Only an owner gives a higher role, in a separate step.
Right after confirming, the manager's app can offer the shared vaults they manage: it gives access with the
same signed log entry as **Team → Vaults** ([P-06](#p-06-mitgliedschafts-log)) and only to the certificate
that the freshly loaded and checked list holds. Nothing is chosen beforehand.
Only someone who has the root key can certify. An invitation certifies exactly one account:
before the client uploads the certificate, it remembers invitation and account in the account state (and
the bundle's fingerprint among the known bundles). In doing so it checks against the account state
that it has just merged with the server's, so also against what other devices of the
account have remembered: if the server shows a second account with the same invitation, for example with someone
who has seen the link, if the account state knows a different bundle for the account, or if the account
had another one before, the client refuses and writes nothing. It calls two
accounts with the same invitation in one list not trustworthy. The name that the
inviter typed in is signed into the certificate by their client when confirming (F-06 v2,
[P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), “Member names”): from its own
account state, not from the label the server keeps. The server sees the name like every
account detail; what it gives as a name itself confirms nothing and is called “Name
unconfirmed” in the client. An invitation from the time before that has no remembered name: its account is confirmed without a
name (v1) and gets one afterwards.

Implemented in `packages/crypto/src/invite.ts` (MAC), `packages/core/src/membership/invitation.ts`
(invitation, checking and certifying), `packages/core/src/membership/members.ts` (checking the member
list, signing names), `packages/core/src/membership/member-name.ts` (form of a name), `packages/core/src/membership/root-grant.ts` (roles, wrapping and accepting the
root key), `packages/core/src/membership/policy.ts` (company policy),
`apps/server/src/account/members.ts`, `apps/server/src/account/member-name.ts`,
`apps/server/src/account/policy.ts` and, in the web app, in `apps/web/src/members/` and `packages/client/src/policy/` (shared with the extension).

**Defends against:** E-01, E-02, E-05, E-10.

### P-09 Saving and reading entries { #p-09-eintrage-speichern-und-lesen }

```text
entry     = { vault ID, entry ID, version, epoch, ek: F-01(VKₑ, EK), content: F-01(EK, json), author, signature }
signature = F-03(author, "entry", vault ID, entry ID, version, epoch, SHA-512/256(enc(ek, content)), last-seen)
```

- **All fields in one ciphertext**: title, URLs, username, password, TOTP, notes, custom
  fields, tags, favorite and previous passwords. Only IDs, version, epoch and
  times are unencrypted. No field can be swapped or read on its own (E-11, E-14).
- **Expiry date**: “Expires on” is a field of the content like any other, with the fixed ID
  `expires`, the kind `text` and a calendar day as `YYYY-MM-DD`; without a day the field is missing. The
  format does not change because of it: an older client shows it as a text field and keeps it. The
  device counts the days until then (`packages/core/src/expiry.ts`); the server does not see the date
  and therefore cannot send a reminder about it either.
- **AAD** with vault ID, entry ID and version (E-12, E-13).
- **Version counter**: the client remembers the highest version of each entry and rejects lower ones
  (E-13).
- **The author's signature**: the client checks that, according to the log, the author was allowed to
  “edit” at the stated epoch; so a read-only member who knows VKₑ cannot slip anything in either.
  What counts is the role as the log stands now.
  The key for this comes only from a certificate that the company root key signed for exactly
  this author and whose fingerprint the log names for them (E-05).
- **Demoting to “read”**: so that the entries of a member who may no longer edit
  stay readable for everyone, the manager's client, before the log entry `role`, rewrites every
  entry whose newest version this member wrote, unchanged and under its own
  signature, as with a key change ([P-11](#p-11-austritt-und-schlusselwechsel)); if
  that fails, it does not sign the role. After that it fetches the vault again: a version that the member
  still got onto the server between the rewriting and the log entry no longer counts;
  from the entry's stored versions the client takes the newest one that counts now and
  rewrites it on top of the rejected one – never one that does not count, not even if it had
  accepted it before. If this breaks off (offline), a manager's client catches up on it after the next
  unlock, as with an incomplete key change (`packages/core/src/sync/resave.ts`,
  `apps/web/src/vaults/demote.ts`). The same applies to a tombstone, with one limit: if
  the member writes a tombstone in this gap, the server had already deleted the earlier versions
  when it accepted it (at that point the member was still allowed to edit according to its log). The clients
  then reject the tombstone as `not-editor` and keep showing the entry as they
  knew it; but there is no version left that could be rewritten, and on top of the tombstone
  the server accepts only a tombstone. The entry remains there as a reported, unchangeable
  remnant until someone who may edit writes a tombstone themselves.
- **Deleting** in two stages. The **trash** is a mark in the content (`trashedAt`, time of
  deletion), written as the next version like any change: the server does not see it, the
  entry keeps everything and comes back when the mark is dropped. Clients show an entry with the
  mark only in the trash, do not fill it in, do not export it and open it neither through
  a share nor in emergency access. When merging ([P-21](#p-21-sync)) the mark counts like
  any value: the side that changed it wins.
- **Deleting for good** is a signed **tombstone** with a new version: the same record with
  empty `ek` and empty `content`, signed like every version (F-03, purpose `entry`). Through the hash the
  signature covers that both are empty; a ciphertext according to F-01 is never empty, so no
  entry looks like a tombstone, and the server cannot make one out of an entry
  (`bad-signature`). The client checks a tombstone like every version: vault, epoch, higher
  version, certified author who may “edit” now. It remembers it (in the web app also
  in the offline copy, [P-22](#p-22-offline-kopie)) and after that accepts only a
  tombstone for the entry: an older version is a rolled-back state (E-13), an entry on top of the
  tombstone is rejected as `deleted`, even if an editor signed it, and a
  tombstone the server no longer shows is missing (E-15). The same applies where records arrive beside
  this fetch: the offline copy replaces a tombstone only with a tombstone, and
  a fetch that began before the device held the tombstone and is answered late does not bring the
  entry back (`packages/client/src/entries/device-merge.ts`). If a known
  entry disappears without a tombstone, the client warns as well (E-15). The client discards a change of its own that meets a
  tombstone; deleting for good from the trash does not happen if another
  device has restored the entry in the meantime, even if it was deleted again afterwards
  (that is a new deletion with its own period). Because a tombstone too counts only as long as
  its author may edit, a key change ([P-11](#p-11-austritt-und-schlusselwechsel))
  and demoting to “read” rewrite it like every entry.
- **Moving** to another vault is a new entry there and a tombstone here, in
  this order (`packages/client/src/entries/entry-move.ts`): the client seals the
  content the device knows of the entry in the old vault (a change still on its way is not part of
  it; `leaving` in `packages/core/src/sync/move.ts`) under a new EK and the
  VKₑ of the target, with a **new entry ID** (an ID does not come back after its tombstone,
  so otherwise an entry could never move back), and writes the tombstone in the old vault only when the
  target's server has accepted it. The change marks according to
  [P-11](#p-11-austritt-und-schlusselwechsel) move along (`moveIn`), and as the next
  write in the old vault would, `leaving` marks the secret fields for everyone who has left it
  and could read the epoch of the known version: what they could read stays “To change”.
  Shares are dropped with the tombstone. Both steps are ordinary writes: the
  server requires the role “edit” in the target as in the source, and it accepts the tombstone only with
  its author's signature. What one of the servers does not accept does not stay in the queue
  (as with deleting): if the first step fails, nothing is deleted and nothing arrives in the target
  later; if the second fails, the client names the entries that are now in both vaults
  and does not write the tombstone later on its own. An entry that another device
  changes in the old vault while this one moves it ends with the tombstone, together with that
  change. If the client finds a tombstone there
  instead of writing it (`settled` of a sync, `packages/core/src/sync/device.ts`), the entry was deleted for good
  or moved elsewhere, or an earlier answer to the client's own tombstone was lost. It cannot tell these
  apart for sure: the devices of an account sign alike, a rotation signs tombstones anew, and a restart or another tab
  knows of no lost answer. The copy in the target may be the only one left, so the client never deletes it but
  names it to the person. Whoever could read the entry in the old vault still knows its content; moving
  into a smaller circle changes no password.
- **Period in the trash**: 30 days after `trashedAt` the web app
  (also as the phone app) of a member who may edit writes the tombstone as soon as it loads the
  vaults the next time, if the server too has had this very version for 30 days
  (`GET /api/vaults/:id/ages`, by the server's clock). `trashedAt` comes from the device that deleted, and
  the comparison from the one that writes; if one of them is off, the entry stays. What the server says here is not
  signed and may only delay: a lying server keeps an entry longer, which it can do anyway, but
  gets none deleted that is not due by the device's clock. Without an answer nothing is deleted. Until the tombstone the
  trash shows the entry and it can be restored (`apps/web/src/app-stores.ts`,
  `packages/client/src/entries/entry-trash.ts`); extension and CLI do not write it. The server
  cannot: it does not see the mark and cannot sign.
- **Keys**: EK and VKₑ are created only in the client. EK stays the same across the versions of an entry,
  new on a key change ([P-11](#p-11-austritt-und-schlusselwechsel)) and on revoking
  a share ([P-10](#p-10-einzelnen-eintrag-teilen)); so a share also opens later
  versions. The format stays the same: every version still carries EK sealed under VKₑ, and the
  client holds EK only in memory. An EK is encrypted under VKₑ, which the
  server does not know; a VKₑ counts only if it matches the signed commitment in the log
  ([P-06](#p-06-mitgliedschafts-log)). So the server cannot substitute a key of its
  own (E-16).

Residual risk: the server can withhold from a client a new entry that this client has never
seen. Likewise a new version, and with it a tombstone: if the server keeps showing a client
the last version it knows, the entry stays visible there until the client has seen the
tombstone once. A device without an offline copy (extension, CLI) forgets on
closing what it has seen, and does not detect an entry replayed after that.

**The history of an entry** (`packages/client/src/entries/entry-versions.ts`): the server keeps
every version, and the web app lists those this device can check. Each passes the checks above that
do not depend on what the device already holds (vault, entry, epoch, certificate, signature, the
role as the log stands now, AAD), and as an entry's epoch never goes back, a version under an older
key than one before it is not listed either. A version that fails is left out; one of an earlier
epoch whose key the device lacks is only counted. The time shown with a version is the server's
`storedAt`: nothing signs it, and nothing is decided by it. So the list can miss versions, and
“current” marks the newest that passed, not necessarily the newest the server holds. **Restoring**
asks for the version anew, requires the very record that was shown (its signature), and writes the
old content only onto the version the device knows: if the entry moved on to a version the device
accepts, nothing is written and nothing is merged. A newer version the device refuses (`not-editor`)
does not count, and the restore is written above it, as every write is. Attached files, the trash mark and the favorite mark stay
as the entry has them. Who may read the history: every member of the vault, readers included, sees
the full content of every earlier version whose epoch key they hold, secrets replaced since too.
The server has always delivered these versions to every member; the history only shows them.

In the web app and extension, `packages/client/src/entries/entry-store.ts` loads the entries of every
open vault with `pull` and `sync` from `packages/core` and checks every record against the
checked log of the vault; unlocked contents are only in memory.

**Checking without holding up the page** (#293): the checks of a large vault take seconds and run on
the thread that also draws the page. Client and copy therefore work in portions of about 20 ms and
give the page a turn after each (`inTurns` in `packages/core/src/sync/turns.ts`). This changes when a
record is checked, not whether or in which order: a fetch still gives its result only when every
record is checked, and nothing of it is shown before. The attack tests run a second time with a turn
before every single record (project `in turns` in `vitest.config.ts`).

- **No Web Worker**: it would need VKₑ of every vault and would hold every opened entry, a second
  place in memory that locking has to empty. The portions reach the same without giving a key to
  another context, and extension and phone app work the same way.
- **Locking in between**: a person can now lock while a fetch is being checked. Before every record
  the client asks whether the account that was open at the start still is (`lockedSince` in
  `packages/client/src/entries/locked.ts`: AK is overwritten when locking, and another company has
  another account ID). If not, the fetch ends, and what it had opened is dropped. The check for the
  offline copy ends the same way and writes nothing. As everywhere, JavaScript cannot overwrite the
  strings it had opened by then; they go with the next garbage collection.
- **Changes in between** go into the device's state as it is when the fetch ends
  (`packages/client/src/entries/device-merge.ts`), so neither a change the person saves meanwhile nor
  one that a live message announces is lost.

**Defends against:** E-11, E-12, E-13, E-14, E-15, E-16, E-17.

### P-10 Sharing a single entry { #p-10-einzelnen-eintrag-teilen }

```text
share      = { vault ID, entry ID, recipient, role, valid-until, commitment, ek: F-02(recipient, EK), sharer, time, signature }
commitment = commitment(EK, "share", vault ID, entry ID)
ek         = F-02(recipient's certified bundle, EK, purpose = "share", context = vault ID, entry ID, recipient ID)
signature  = F-03(sharer, "share", vault ID, entry ID, recipient, role, valid-until, commitment, ek, sharer, time)
```

The sharer wraps EK to the recipient's certified bundle (F-02, purpose `share`, context
vault ID, entry ID and recipient ID, so that a package cannot be passed on to another
recipient) and signs the share with role and optional expiry
(`valid-until` in seconds, 0 for none). For now the role is only “read”; it is already in the
signed format so that “edit” can be added later without a new format. Because EK stays the same across the
versions of an entry ([P-09](#p-09-eintrage-speichern-und-lesen)), a
share also opens later versions. Revoking changes EK and re-encrypts the entry, in
this order (`revokeShare` in `apps/web/src/shares/shares.ts`):

1. The revoker's client fetches the vault again and works only with the newest version that
   it accepts; a rejected or missing version of the entry aborts the revocation.
2. What remains are the shares that `genuineShares` accepts under the EK of this version: signed by a
   certified member with “edit” or “manage” according to the log, for exactly this
   entry and with the commitment of this EK, without the revoked one. A share that the server itself
   puts into the list, or that was already revoked under an older EK, is thus not
   rewrapped.
3. It writes the content unchanged as the next version under a new EK (`rekey` in
   `packages/core/src/sync/device.ts`, even if a version under the old EK comes in between).
   If this version does not replace exactly the checked one, because another device wrote in
   between, it rewraps no share and says so; their recipients get the entry shared
   again.
4. It rewraps the new EK to the remaining recipients (`reshare` in
   `packages/core/src/sync/share.ts`), with the same validity.
5. Only then does the server delete the share. If the new version fails, the share remains
   in place and listed, and nothing of the attempt waits on the device: the
   revocation has not happened and can be repeated as a whole, even after locking; a
   later change does not complete it halfway, without rewrapping the remaining shares.

The server stores no share for an account that has left the company (400, `left`).

The recipient is not a member of the vault; they know neither VKₑ nor the log. Before they
read the entry, their client checks (`openShared` in `packages/core/src/sync/share.ts`):

1. The share is addressed to them and, by their clock, has not expired.
2. The sharer has a certificate signed by the company root key, and its
   key signed the share (E-05).
3. The unwrapped EK matches the commitment `commitment(EK, "share", vault ID, entry ID)` in the
   signed share; so the server cannot substitute a key of its own (E-16).
4. The record belongs to exactly this vault and entry (E-12), and a certified author
   signed it.
5. The record is not older than the highest version of this entry that the recipient has
   already seen (E-13); the web app remembers this version in the encrypted account state
   (`versions`), so across devices and sessions.
6. The content opens with EK (AAD with vault ID, entry ID and version) and is an entry.

Implemented in `packages/crypto/src/share.ts` (wrapping, unwrapping and commitment; test vector in
`packages/crypto/vectors/wrap-v1.json`), `packages/core/src/sync/share.ts` (format, signature and
the recipient's check) and `apps/server/src/sync/share-routes.ts` (table `entry_shares`).
The server stand-in (`packages/core/src/standin/`) answers the same; the shared contract
(`sync/test/share-contract.ts`) shows against both that the recipient can decrypt only this
entry.

Over HTTP (with a session, only within one's own company):

| Route | Purpose |
| --- | --- |
| `PUT /api/vaults/:id/entries/:entry/shares` | store a share; only current members with “edit” or “manage” (otherwise 403), with the signed-in person as sharer, vault and entry as in the path, an existing entry, the recipient a different account of the same company; replaces an earlier share to the same recipient |
| `GET /api/vaults/:id/entries/:entry/shares` | the shares of an entry, for the current members of the vault |
| `DELETE /api/vaults/:id/entries/:entry/shares/:recipient` | delete a share, for members with “edit” or “manage” |
| `GET /api/shared` | one's own shares that have not expired by the server's clock |
| `GET /api/shared/:id/:entry` | the newest version of this entry, only with a valid share of one's own; otherwise 404, the same answer as for an entry that does not exist |

The recipient does not get other entries, versions, the log, keys or the live stream of the vault.

In the web app, **Share** in the entry opens the dialog for this (`apps/web/src/shares/`);
to the recipient, “Shared with me” shows only what `openShared` has accepted, and it does not show a share whose
record no longer opens after a revocation.

Residual risks:

- Without the log the recipient cannot check whether the author of the record may edit the
  vault. But only someone who knows EK can build a record under EK, that is, a member of the vault
  or a recipient of a share; the server alone cannot.
- **Old versions:** if the recipient does not know a shared entry yet, or has lost their
  account state, the server can deliver to them an older version of the entry that is encrypted
  with the same EK; only from the first version seen does their client reject older ones
  (step 5). The server can withhold newer versions from them.
- **Key change:** a key change ([P-11](#p-11-austritt-und-schlusselwechsel))
  gives every entry of the vault a new EK. After it, the manager's client rewraps every
  share that is genuine under the EK of the replaced version (`genuineShares` against the log after
  the exit), as when revoking, with `reshare`; not shares that the person who left signed
  or that went to them. If another device wrote the entry in between,
  its share stays under the old EK and does not open the new version.
- **Sharer leaves the vault:** the server keeps delivering a share even if its
  sharer has since left the vault or may only read; the recipient does not know the
  log and does not notice. Removal is followed by a key change (P-11), which does not rewrap
  their shares; after that they open no new version any more. Until then
  the recipient reads what they could also read before. The members no longer see such a share
  in the dialog, because `genuineShares` accepts only shares of current editors, and therefore cannot
  remove it there; but revoking another share of the entry does not rewrap it
  either, so that this too ends it.
- **Revocation:** a revocation without a new EK takes from the recipient only what the server still
  delivers to them; only the new EK protects later versions. What the recipient read before the revocation
  they still know, the password included; it counts as secure again only after a
  change. A server that shows the revoker a split-off, older state as the newest
  (a fork like E-08 for the log) can make them rewrap a share revoked under the EK of that
  time; only a comparison of the versions across all devices will prevent that. If the
  answer to the new version is lost although the server stored it, the remaining
  shares are not rewrapped and have to be shared again.
- **Account state:** if the server refuses the write of the account state, the recipient remembers the
  version seen only until locking; after that the server can again deliver an older one to them.

**Defends against:** E-05, E-12, E-13, E-16.

### P-11 Exit and key change { #p-11-austritt-und-schlusselwechsel }

Whoever leaves keeps what they have already decrypted, and the vault keys of the epochs in which they
were a member; no protocol protects against that (ETH study, E-26; likewise the whitepapers of Bitwarden,
1Password and Passbolt). The key change makes sure that they read nothing that is written
afterwards, and the change marks make sure that what they could read gets changed.

1. **Removal and key change**: a manager signs the entries the person wrote last anew (see
   **Before the removal** below), then `remove` and right after it
   `rotate` (epoch e + 1) in the log. The entry `rotate` names the
   signer as the account, without fingerprint and role, with the commitment of VKₑ₊₁ (F-02).
2. **New vault key**: the client generates VKₑ₊₁ and wraps it to **every** member that
   the checked log still names after the removal, including one whose time has expired (a
   later `role` lets them back in, and the server gives keys only to current
   members). It wraps only to a bundle whose certificate the company root key signed for
   exactly this account and whose fingerprint the log names for the member; if
   one is missing, the change aborts instead of silently leaving someone out or wrapping to a foreign
   key (E-05).
3. **Re-encrypting**: every entry is written as the next version in epoch e + 1, with a
   new EK under VKₑ₊₁ (EK changes with the epoch, P-09). The member who left knows the
   old EKs; with them they read no later version, nor the changed password.
4. **Change marks**: if the new version replaces one from an epoch whose key
   the person had, the client marks every secret field (kind `secret` or `totp` with a value) that
   still has the value of that version “To change”; a password that a change made since sets
   anew the person has never seen. The mark is in the content of the entry (P-09), so it is encrypted, signed with every
   version and visible to all members; the server cannot remove it
   unnoticed:

   ```text
   toChange = [ { account: account ID (base64url), at: time of the change (Unix seconds),
                  fields: [ IDs of the secret fields ] }, … ]          (missing if empty)
   ```

   A field leaves the mark as soon as its value changes or it is deleted; with the
   last field the mark goes. The marks belong to the core, not to the dialog: a
   change takes over the marks of the version it changes, and a dialog that does not
   know them cannot lose any. When merging (P-21), a mark of the common
   state stays only with the fields that both sides have kept; a new one with the fields that one
   side has marked – but only as long as the merged value is the marked one: a password
   that the other side has changed in the meantime the person has never seen. Because the mark
   is set only when writing, after merging, it also marks a change that
   another member wrote in the old epoch shortly before.
   A restore from the [history](#p-09-eintrage-speichern-und-lesen) brings values back as they were,
   so the marks are made anew: a secret it brings back is marked for whoever left and held the key of
   the restored version's epoch, and keeps the marks that version itself carried (a version the exit
   re-sealed under the new key carries the marks of those who read the same values before).

5. **Exit report**: a pure function on the manager's device (`exitReport`) names for each
   vault the person's role, since when and until when they were a member, and every entry they
   could read, with the names of its secret fields. They could read an entry whose
   newest version is in one of their epochs (from the first `add` to the last `remove`,
   expired or not), or which after the change still carries their mark. The server never sees
   the report.

**What the client checks.** From the log every client knows whether a change is due (`rotationDue`:
a `remove` without a later `rotate`). It accepts a vault key only against the
commitment of its epoch (`openRings`): if the key of the current epoch is missing, the server is holding the
change back (`key-withheld`); an old key passed off as the new one does not match the commitment
(`not-committed`, E-16); a key of an epoch that the log does not show gives away a truncated
log (`no-epoch`, E-07). It keeps older keys only for reading versions that are not yet
re-encrypted; it writes only under the key of the log's current epoch, otherwise
the sync writes nothing (`stale-key`). A record of an epoch that the checked log does not
reach is a withheld change or a replayed log (`newer-epoch`), not an
update. A record that the person still writes with the old key after the exit is
rejected by every client: according to the log they are no longer a member (`not-editor`), no matter whether they were allowed to edit in the
old epoch and which version they state; even a version they
wrote themselves back then is no longer newly accepted by a client after their exit.

**Before the removal.** Because of that rejection, a device that starts with nothing in memory would
lose every entry whose newest version the person wrote, or fall back to an older version with the
old password. So before `remove` the manager's client rewrites, unchanged and under its own
signature, every entry whose newest version the person wrote, as when demoting to “read”
([P-09](#p-09-eintrage-speichern-und-lesen)). Wherever the exit then breaks off, the next start finds
every entry in its last version (test with a cut after every single write,
`apps/web/src/vaults/exit-anew.test.ts`).

- It signs only versions that count by the log of that moment and that it accepts itself. What
  the person still gets onto the server between this and `remove` no longer counts afterwards; the
  client writes the newest version that counts above it.
- If the server cannot be reached, nothing is signed and the person stays in.
- If the vault already owes a key change for someone else, nothing may be written before it. If a limit of the
  server is reached (`versions`, `storage`), only a key change writes beyond it. In both cases the client
  changes the key first, for everyone the log still names, which signs the entries anew; then it removes
  the people and changes the key again.
- Nobody can put off their removal this way: the key change in front happens at most once, and the removal
  follows even if entries stayed unwritten, because the storage is full beyond the ceiling for key changes
  too or because the person keeps writing the same entry
  (`apps/web/src/vaults/exit-limits.test.ts`).

**The epoch of an entry never goes back.** A client accepts no newer version of an
entry whose epoch is older than that of the version it already has (`older-epoch`). An
honest writer seals the next version under the key of the current epoch, and
the server accepts only that; so a newer version in an older epoch was written by someone
from whom the server withheld the change (fork, E-08). It is genuine – signed by a member
who may edit, bound to vault, entry, version and epoch –, but the
person who left can read it with the old key, and it does not carry the marks of the
change. Without the rule it would displace the re-encrypted version together with its
mark on sync; now the version of the newer epoch stays, the sync reports the attack and
writes nothing on top of it. What a member changes before learning of the change is on
its way as content, not as ciphertext: it is sealed only on sync, under
the key of the epoch that the checked log then names, merged with the
re-encrypted version and marked. An already sealed record is never re-encrypted
and carried over. An older version of the same epoch stays readable as long as no newer epoch of the
entry is known: this is how the client reads an entry that the server hid from the rotating
device. If an answer brings several versions of an entry, the client weighs them in the
order of their versions, so that the server's order does not get around the rule. The rule
is in `pull` (`packages/core/src/sync/device.ts`), for the offline copy in `keepRecords`
([P-22](#p-22-offline-kopie)), and where a sync that started from an older state gets into
the state in memory (`newestOf` in `packages/client/src/entries/device-merge.ts`).

**Leaving the company.** `DELETE /api/members/:id` (owners for everyone else, admins only for
employees, never oneself) marks the account as having left (`accounts.left_at`), deletes
at once all its sessions, access requests, shares to it, a
wrapped root key and the open invitations it created (it knows token and
secret), and writes `member-left` to the audit log. After that no session gets it under
`/api` any more, and a live stream it still has open ends before the next message. Keys and certificate stay, because the logs it signed
must remain verifiable; `GET /api/members` names the time of leaving (`leftAt`). Only a manager's client can remove from
the vaults and change the key; what it still
owes is told by `dueExits` from the checked log and the people who have left.

**On the server.** `POST /api/vaults/:id/log` accepts a `rotate` only with
`wrappedKeys`: the new key for exactly the members that the log names after the entry, once
each and in the size of a wrapped key; no other entry carries such a list.
It stores the keys under the new epoch (table `vault_keys`) and on `remove` deletes
all keys of the person for this vault, the old ones too. `PUT /api/vaults/:id/records` accepts
a version only in the epoch of the newest log entry, otherwise `409` with `error: "epoch"` and the
current state: whoever still writes with the old key writes for someone who has
left. The server stand-in answers the same (contract `sync/test/rotation-contract.ts`).

**In the web app** (K-307 part b, `apps/web/src/vaults/exit.ts`):

1. **Remove from vault** first signs anew what the person wrote last (`resaveAll`), then takes the person out, and with them everyone whom the log still names
   and who according to the member list has left the company, so that the new key reaches none of
   them (except in the first of two key changes, see **Before the removal**). It checks every `remove` against the log as it stands afterwards
   (`verifyLog`), then signs the `rotate` (`rotateVaultKey`) and sends both one after the
   other; if the server does not accept an entry, the rest does not go out, and a removal
   without a change is caught up on later by the manager's client. After that it seals the name of the vault
   under VKₑ₊₁; until then every client reads a name with the key of the name's own epoch.
2. It reloads the vault, fetches the entries from the server and rewrites every one that is still in an
   earlier epoch (`rotateEntries`); what is already in the
   current epoch gets no new version.
3. It rewraps the shares of the rewritten entries (P-10), but none from or to
   anyone who has left the vault or the company, even if the server still lists them.
4. **Remove from the company** calls `DELETE /api/members/:id`; after that the client reloads the
   vaults. After every load of the vaults a manager's client catches up on what its vaults owe
   (`dueExits` with the accounts that have left according to the member list): a removal with
   a key change, a key change after a removal that the server kept without one, and entries
   of an earlier epoch, for example because the rewriting failed or the server had hidden them from the
   rotating device. Each vault gets its turn once per state of the log, and
   only one exit at a time, so that a reload in the middle of the exit does not write the same entries
   at the same time.
5. **Every write knows the earlier exits**: the `SyncContext` carries them
   (`exposures`, from the checked log with `pastExposures`: who was removed and has not been
   added again, when, and the epochs of their keys). If a version replaces one from one of
   these epochs, the core marks the secret fields with an unchanged value for this person,
   no matter whether a key change has seen it. An entry that the server hid from the
   rotating device thus gets its mark as soon as someone writes it (test
   against the lying server in `packages/core/src/adversary/exit.test.ts`).
6. **As long as a key change is due** (`rotationDue`), no client writes: the sync aborts
   (`rotation-due`), the web app does not even start a change, offers
   neither creating nor editing and shows the notice that a key change is due in the
   vault. Reading remains possible, also from the offline copy.
7. The marks are under **To change** with the person's name, the day and the fields;
   the **Exit report** (`exitReport`) is in the members beside every person who has
   left and is computed from the vaults the device can open.

Implemented in `packages/core/src/membership/rotation.ts` (`rotateVaultKey`, `removeAndRotate`,
`openRings`, `dueExits`), `membership/exit-report.ts` (`exitReport`, `pastExposures`),
`sync/change-marks.ts`, `sync/device.ts` (`rotateEntries`, older keys for reading,
`exposures`, `newer-epoch`, `older-epoch`, `stale-key`, `rotation-due`), with a mutation test threshold of 100%, in
`apps/server/src/sync/log-routes.ts`, `sync/scope.ts` and `apps/server/src/account/members.ts`
(migration `0019_members_left`), in `packages/client/src/vaults/vaults.ts` (keys of all
epochs via `openRings`), `packages/client/src/entries/entry-rotation.ts` and, in the web app, under
`apps/web/src/vaults/exit.ts` and `apps/web/src/members/member-exit.tsx`.

Residual risks:

- **Exit that broke off although entries stayed unwritten:** if the company's storage is full beyond the ceiling
  for key changes too (twice the limit), or the person keeps writing the same entry, and the exit then breaks off between
  `remove` and the rewritten entry, other devices fall back to the last version that counts. The same applies
  to vaults whose exit broke off before this rule existed: the rejected versions are still on the
  server, but the app offers no way to them.
- **Two key changes in a row:** the key of the first one is also wrapped to those the second one removes. If the
  exit breaks off in between, the vault can be written in again, and together with the server they
  could read what is written until the next manager's client removes them. From an honest server, someone whose
  account is gone gets nothing; someone still active in the company, as before the removal, keeps their access until
  then. These versions get their mark. If the first change fails, for example because someone's renewed keys
  are not confirmed yet, the removal follows all the same.
- **Entry hidden before the change:** `rotateEntries` re-encrypts only the entries that
  the rotating device knows. If the server withholds an entry from this device, it stays in
  the old epoch until a manager's client sees and rewrites it or someone changes it;
  it is then marked either way (step 5). Until then the members read it with the old
  key, which the person who left also has; nothing about it is new to them.
- Until a manager's client makes the change, the server alone decides; until then the person knows
  the key of the current epoch. Therefore no client writes during that time (step 6), and
  a manager's client catches up on the change as soon as it loads the vaults. If no manager goes
  online, the vault stays read-only.
- **Exit on the server's word:** who has left the company is stated by the server's member list
  (`leftAt`), unsigned. If a server claims this wrongly, a
  manager's client removes the person from its vaults and changes the key, but never its own
  account, with which it is signed in. That takes access away
  but gives none; the person can be added again, and the log shows who removed them and
  when. A server can take away access to the server at any time anyway.
- The exit report knows only the vaults that the manager's device can open; a
  vault of which they are not a member is missing from it.
- What the person read before the exit they still know; these passwords count as secure only after
  they have been changed.
- A server can show a member who never remembered the newer state the log from before the
  exit. They then write under the old key, which an honest server rejects;
  as soon as they see a re-encrypted entry, they notice the attack (`newer-epoch`). What they
  write until then the person who left can read. Every member who already has the entry in
  the new epoch rejects these versions (`older-epoch`); a device that has never
  seen the entry cannot know and shows them (like the residual risk in
  [P-09](#p-09-eintrage-speichern-und-lesen)). Its next write nevertheless goes under the new
  key with a new EK and marks what the person could read (step 5); later changes
  they do not read.
- Clients of older versions do not know `toChange` and lose the mark on the next
  write.
- The manager's client rewraps shares of single entries (P-10) after the change; a
  share of an entry that another device wrote in the middle of the change no longer opens the
  new version and has to be shared again.
- If the person was the only manager of a vault, nobody can change the key; only
  company recovery (part c) solves that; emergency access (part d) only allows reading.

**Defends against:** E-26, E-16, E-07.

### P-12 Recovery kit { #p-12-recovery-kit }

A Recovery Key (256 bits) encrypts AK (F-01, method `recovery`). The kit is a sheet,
printed or as a PDF, with company name (F-07 v2, “Own company” without it; the line is missing as long as the device has not checked the policy), server address, account, Secret Key and Recovery Key and QR code. The Recovery Key
is shown as `R1-` and 52 characters of Crockford Base32 in groups of five with a check character (mod 37)
that detects every single typo. It is generated on the device and never uploaded. Whoever uses the kit
creates a new Recovery Key afterwards. Every page that shows a new kit takes it off the screen and out of
the print sheet when the app locks, for good (except an unconfirmed one, #322 below); whoever had not saved it renews the keys (below). If the device
could not store account ID and Secret Key, the kit warns of that before.

Passphrase forgotten: the device signs in with the Recovery Key ([P-02](#p-02-anmelden)), loads
the ciphertexts and opens AK with the Recovery Key. Then the user chooses a new passphrase,
and the device (`renewUnlock` in `packages/core/src/account/renew.ts`) generates a new account salt and
a new Recovery Key, rewraps AK under both and writes the name of the wrapped AK that the new
passphrase retires into the account state (`retiredUnlock`, as in [P-03](#p-03-entsperren)). In one
step (`PUT /api/account/unlock`) it replaces both ciphertexts, the salt, both login keys and the account
state. The server takes all of it in one transaction or nothing:

- only with the proof of the previous recovery login key over every new value,
  `sign("unlock-renewal", account ID, salt, login pk, recovery login pk, AK under the passphrase,
  AK under the Recovery Key, account state, counter)` (F-03; the account ID as its Base64url text,
  F-05): a session alone, such as a stolen token, replaces nothing. A client from before #248 sends and
  signs no account state; the server refuses that (`403`), or the retired ciphertext would stay
  without a name;
- only on the counter of the account state it holds (otherwise `409`; the device loads anew and starts
  over once on the newer state);
- only with ciphertexts in the size of a wrapped AK.

**Lost answer (#322).** The device shows the new kit before it sends anything: if the app is closed or
the answer is lost, the new keys are nowhere else, and the old ones may no longer count. After every answer
but a success it asks for the account's keys again (`sentWithoutAnswer` in
`packages/client/src/account/passphrase.ts`). A refusal proves nothing either: browsers send the `PUT` again by
themselves when the connection breaks, and if the first one counted, the second gets `403`.

- Its own wrapped AK there means the new kit counts, and the account opens.
- Another one after `409` means this change never counts, because the server's counter only rises: the
  device starts over with another new kit.
- In every other case it stays open, also when the server still serves the old one, because the change may
  arrive later. The account stays locked, AK is overwritten, and the page keeps the new kit with the advice to
  keep all of them. Trying again is possible only after the person confirms having kept it. Of several changes on
  their way the server takes one, since the first uses up the Recovery Key that proves them all.

An unconfirmed kit stays until the person leaves the page or tries again, also past the lock time,
because nothing is open that could lock, and without it there may be no way in. The device stores nothing of it.

After that the old passphrase and the old Recovery Key no longer sign in. But AK stays the same,
so that nothing else has to be rewrapped; whoever has kept the old recovery ciphertext –
the server, or whoever recorded an earlier answer – still opens AK with the old Recovery
Key, and `retiredUnlock` does not name that ciphertext. If the kit has fallen into the wrong hands, only the renewal of AK and the
user keys protects (below, K-307 part e).

**Rollback protection (#248).** If a server delivers the retired wrapped AK of the forgotten passphrase
again, no device opens it whose account state names it; this is checked in the same places as after a
change in the settings ([P-03](#p-03-entsperren), E-07), and the residual risks named there apply here too.
What the reset adds:

- The device takes along every name from the account state it kept: after a restored backup the
  server holds an older one.
- It keeps the new state in its offline copy ([P-22](#p-22-offline-kopie)) as it sent it, without asking
  the server again, which could stay silent.
- It cannot check whether the wrapped AK the server delivers is the real one, because the passphrase
  for it is forgotten: a server that lies already then could deliver another one and hold the real one
  back for later. So the device also names the one from its offline copy.

**Residual risk:** The last point helps only if the copy holds the real one. It does not if there is
none, if the passphrase was changed on another device and this one has not unlocked with the new one
since, or if the passphrase never opened the wrapped AK in the copy and the server already lied when it
delivered it. The copy takes what the server delivers after setup, an invitation, company recovery or
pairing (until the first unlock with the passphrase and a connection), after unlocking with a passkey
and after signing in again after unlocking offline. If someone resets the passphrase on such a device
while the server lies again, the real ciphertext does not stand out later. Nor does it if the tab is
closed while the device writes its copy.

A device that knows the account keeps its Secret Key, so that the other devices continue to
work; a foreign device does not know it and generates a new one, which the new kit shows.

If another device has renewed the keys in the meantime (below), the remembered Secret Key is the one from the
stolen kit and must not count again. The device checks this without trusting the server
(`knowsCurrentKey` in `apps/web/src/session/recover.ts`): whether AK was renewed is told by the account
state sealed under it, because since the renewal it holds a `personalVault` that is not derived from this AK
(`isRenewedAccount`). Then the device keeps its Secret Key only if the account state of its offline copy
([P-22](#p-22-offline-kopie)) opens under this AK too: it renewed the keys itself or was connected anew
afterwards and knows the new Secret Key. Otherwise, also without a copy, it makes a new one. The other devices
then need the new kit or a new pairing; with the old Secret Key it would be the same, only the
stolen one would count again as well.

*Limits:* With the Recovery Key from before the renewal, a server that replays all ciphertexts of that time
can show the old account to any device, even one that knows of the renewal: recovery does not
compare AK with the offline copy. If a device already put the old
Secret Key back into use before this check existed, it no longer detects that; renewing the keys once
more helps against it.

The QR code contains only a link to the server's unlock page with account ID and Secret Key in the
fragment (`/unlock#account=…&secret=…`), which the browser does not send to the server; the app reads
it on opening and removes it at once from the address and the history entry, whether or not it is
then used to unlock, and also if the link opens in a tab that is already on `/unlock`
([P-04](#p-04-neues-gerat)). The
Recovery Key is never in the QR code: a photo of the code alone opens no account, it still takes the
passphrase. The web app writes the PDF itself (`apps/web/src/kit/`), without a PDF library; the
QR code is generated by `uqr`.

**Print** prints the same content through the browser's print dialog (`kit-sheet.tsx`): a separate
element beside the app that is visible only in print, and then as the only one, as long as the kit is on the
screen. Its print page has no margin, so that the browser prints neither address nor title with it.
Secret Key and Recovery Key are never in the title, the address or the file name. What the
printer driver or a network printer caches is outside of Kennwort. In the
mobile app the button is missing: `wry` brings no print dialog to the WebViews of Android and iOS.

#### Renewing keys after a kit in the wrong hands (K-307 part e) { #schlussel-erneuern-nach-einem-kit-in-fremden-handen-k-307-teil-e }

The kit carries Secret Key and Recovery Key. Whoever has both and in addition a recovery ciphertext (the
server, a thief of the database, whoever recorded an earlier answer) opens AK and with it the
key block: the private X-Wing and Ed25519 keys. With the X-Wing key they unwrap
every vault key that was ever wrapped to the account and is on the server. A new AK
alone therefore does not help; it takes new user keys and a
key change in every vault of the account. The models are regenerating the Secret Key at 1Password and rotating the
account key at Bitwarden: both encrypt everything under new keys and sign the
other devices out; unlike there, here the old key does not vouch for the new bundle.

1. **New keys** (**Settings → Renew keys**, `renewKeys` in
   `packages/client/src/account/renewal.ts`, `rekeyAccount` in `packages/core/src/account/rekey.ts`):
   the unlocked device asks for the passphrase once more and checks it against the ciphertext on
   the server before it changes anything, because a typo would lock the account forever. Then it
   generates AK′, a new Secret Key, a new account salt, new X-Wing and Ed25519 keys and a
   new Recovery Key; the passphrase stays and is derived anew with the new Secret Key (F-05).
   Key block and account state (merged with the server's, counter one higher) go
   under AK′, AK′ under passphrase and Recovery Key. Every vault key the device holds, of every
   epoch, it wraps to the new bundle (F-02), so that it can go on reading until every vault changes.
   The ID of the personal vault, which was derived from the old AK, is in the
   account state after that (`personalVault`).
   An account nobody has confirmed yet cannot do this: the invitation's MAC (P-08) names its first keys, and
   without it nobody could confirm the account any more. The client checks its own row in the members list
   (`isUnconfirmed`), and the server refuses with `403` while the account never had a certificate.
2. **On the server** (`PUT /api/account/rekey`, `apps/server/src/account/rekey.ts`): replaces in
   one transaction bundle, key block, account state, both ciphertexts of AK, the salt, both
   login keys and the account's wrapped vault keys, only with the proof according to F-11
   by the previous Ed25519 key, only on the counter it holds (otherwise `409`), and only with
   vault keys the account already holds, once each. It puts the previous certificate into the
   history (`superseded_certificates`), keeps the account without a certificate, deletes all other
   sessions (the other devices pair again, P-04), all passkeys of the account (whoever had the kit
   could create one of their own with a session of the old keys) and everything the old keys open or
   have signed: the company recovery deposit, root and
   company recovery keys wrapped to the old bundle, shares and emergency access to the account and from it. Against someone who
   has already copied the old ciphertexts the deletion does not help, only against a later
   theft.
3. **The device** opens the account under AK′ with the same session, remembers the new Secret Key,
   replaces the offline copy ([P-22](#p-22-offline-kopie)) completely, deposits AK′ anew for
   company recovery (P-13), signs `account-rekey` with the new key into the audit log (P-20)
   and shows the new recovery kit with the comparison code of the new bundle (F-04).
   **If the answer never comes:** before the request, the new Secret Key goes to the device with its account
   salt, next to the old one (`kennwort-device-waiting` in `localStorage`,
   `apps/web/src/session/waiting-key.ts`). If the device cannot store it, nothing is sent. After any answer
   other than a yes, the client asks the server what it holds. If that stays unclear, the app says so. The next
   unlock with the passphrase decides: the salt the server names says which Secret Key belongs to it, so a wrong
   passphrase counts as one attempt. **If the salt names none** of them, as after a new passphrase, the device tries
   the given Secret Key and then up to two others it has for this account. A wrong passphrase then costs up to three
   of the five attempts before the server's lock, and as many Argon2id derivations; this only happens while a new
   Secret Key waits here or its kit is missing. A server that names salts of its own learns by it at most how many
   keys there are: it gets signatures, and guessing the passphrase from them still needs the 128 bits of the Secret Key.
   A key is deleted only when another one opened AK with the server, never because of a salt; one just sent not before
   two minutes, because its request may still be on the way. The offline copy and a passkey settle nothing. The renewal page then asks to renew once more, because
   the new kit was never shown. A server that denies having taken the new keys can lock the account out
   that way; it gets no key by it, and it could delete the account just as well.
   If Kennwort locks or another account is opened before the server's answer
   (`apps/web/src/session/renewed.ts`), no account opens by itself: the client overwrites AK′ and the new
   signing key. An account unlocked again with the old keys meanwhile is locked, and an unlock with passphrase,
   passkey or fingerprint that began before does not open the old keys. The server already has the new
   keys, so the device still remembers the new Secret Key and writes the offline copy anew. The passphrase
   unlocks as before, and the page then says that the new kit was not shown.
   **Another account on the device:** it stays the remembered one, and the copy is its own; the new Secret Key
   waits. It has no time limit, because nobody else has it and it opens nothing alone: it goes when an unlock with the
   server shows that it does not count, when the new kit is saved, or when this account is signed out or deleted here.
   The list stays short: a renewal drops the account's earlier keys that the server did not take, except those under
   way for less than two minutes, and an unlock with the server clears it. The same holds if the other account is opened only after the renewal: until someone
   confirms saving the new kit, the device keeps the salt with the remembered Secret Key and puts both with the
   waiting ones before it remembers another account (`setAside`). If the storage does not take that, the other
   account opens without being remembered, and the app says so. The account ID, the passphrase and the Secret Key
   from the old kit lead in, because the device finds the new key itself. Only a device that remembers no account any more
   gets the waiting one back. A tab that still shows the earlier account neither replaces nor signs out the one
   another tab opened since.
   **Signing out this device** deletes everything of the account, the waiting key too, and an answer that comes
   later is not stored. While a key waits or nobody has confirmed saving the new kit (`kitMissing` in
   `kennwort-device`, the account's salt), the app asks first, because the account may be lost with it. Deleting the account
   deletes the same without asking.
4. **New certificate** (`certifyRenewed` in `packages/core/src/membership/members.ts`): the
   member list shows the account as “New keys” (status `renewed`: no certificate, but an
   earlier one of the pinned root key). An owner or admin compares the code with the
   person, ideally in person or on the phone, and only then issues a certificate for the new
   bundle, with the account's role and later than any they have seen for the account; the
   server accepts it only if it is later than every earlier one. If the account itself holds the root key (owner
   or admin), it certifies its new bundle itself at once: it is the same person.
5. **In every vault** (`apps/web/src/vaults/renewals.ts`, `rekeyMember` and `dueRekeys` in
   `packages/core/src/membership/renewal.ts`): as soon as the new certificate is in place, the
   account's client signs a `rekey` with the new key in each of its vaults, no matter
   with which role; for others a manager's client does that. After that a change is due, which
   a manager's client signs as after an exit ([P-11](#p-11-austritt-und-schlusselwechsel)):
   VKₑ₊₁ to every member, so to the new bundle, all entries re-encrypted, shares
   rewrapped. Nothing is marked, because nobody has left. Until both are in the log, nobody writes in the
   vault (`superseded`, `rotationDue`), and every client warns.

**Why `rekey` instead of `remove` and `add`:** if the person is the only
manager of a vault, as always in the personal vault, they cannot remove themselves and then
add themselves again: after the removal nobody is a manager any more. An entry of its own does both in
one step, with the same role and the same expiry, and the member may sign it themselves with the new
key.

**What other clients check.** A client accepts the new bundle only with a newer certificate of the
pinned root key (P-07); a server that keeps delivering the old one as the current one is
exposed as soon as the client has seen the new one once (invalid), and a log with a
`rekey` does not verify without the new certificate. Log entries signed with the old key
count only up to the issuing of the new certificate (P-06), records only as long as the
log names the old bundle, and after that until the change (P-09, without a signed time): what the person
wrote before, a device that did not have it yet must open before the change, otherwise the
change would write an older version over it. Shares and emergency access that the old
key signed no longer count: whoever has the kit can sign arbitrarily backdated ones
with it, and a client that rewrapped them with the new key would vouch for the forgeries.
The person gives them again; the page says so beforehand.

No ciphertext format changes: AK′, key block, vault keys and log entries use
F-01, F-02, F-03 and P-06 as before. New are F-11 with its own test vectors, the comparison code according to
F-04 and the action `rekey` in the log.

Residual risks:

- **Between renewal and new certificate** the old certificate verifies log entries without a
  time limit, because only the server states the end of the old bundle, unsigned. An honest
  server accepts nothing more from the old key, because the old login keys and sessions are
  gone; a malicious server that works with the thief can until then insert log entries in
  the person's name. The vaults write nothing during this time.
- **Records without a time:** until a vault has the change after the `rekey`,
  a client takes a record signed by the old key as the person's. An honest
  server does not accept it (no session, no passkey), and nobody writes in the vault until
  renewal and change are in place.
- **Backdated log entries** of the old key are possible as long as nobody has written in the vault since the new
  certificate and the time is still before the certificate (like the residual risk
  of expired managers in P-06).
- **Other devices** are signed out; their offline copy still opens the old state with the old Secret Key and
  passphrase, nothing newer. “Sign out this device” deletes it.
- **Owners and admins** hold the private root key and, as owners, the
  company recovery key in the account state or wrapped to their bundle; if their kit is in the wrong
  hands, these are compromised too. An owner then replaces the root key with “Create a new
  company key” (P-07), the company recovery key with “Make a new key for it” (P-13).
- **Whoever renews before the thief does:** the thief can renew with the old key themselves and
  lock the person out; but they do not get a new certificate without the comparison with an owner or
  admin, and the person contacts them.

**Defends against:** E-01, E-05, E-07.

### P-13 Company recovery { #p-13-firmen-recovery }

Off at first; an owner switches it on for the company (project plan, decisions). Then whoever has lost passphrase,
recovery kit and devices gets access again through an owner. The models are
“Account Recovery” by Bitwarden (the user's key wrapped to the organization's public
key) and Account Recovery by Passbolt (a request that an admin approves);
unlike there, the clients check every step against the policy signed by the root
key, not against the server's word. The wrapping is F-02 (X-Wing as KEM as in the
base mode of RFC 9180, bound to the recipient).

**Creating the key, switch in the policy.** An owner's client generates an
X-Wing key pair, wraps the private part to every certified owner (F-02, purpose
`company-recovery-key`, context company ID and account ID) and signs the next policy (F-07)
with `recovery = 1` and the key's fingerprint (F-04). `PUT /api/company/recovery-key`
accepts all three in one step, only from an owner, only with packages for exactly the current
owners, only with a newer policy signed by the root key, whose fingerprint the
public key sent along has; `GET /api/company` returns the public part. An
owner accepts their part (`GET /api/account/recovery-grant`) only if its public part has the
fingerprint of the valid policy; they reject a key that the server wrapped
itself. Switching off is a new policy with `recovery = 0` (`PUT /api/company/policy`);
the server then deletes key, packages and all deposits. This route accepts a policy with recovery on
only with the fingerprint of the key the server already holds (for example for a
new lock time). When someone becomes an owner, the client of the owner who gives the role wraps the
private part along with it (`recoveryGrant` to `PUT /api/members/:id/role`); the server requires this as long as
the company has a company recovery key, and deletes the package when someone is no longer an owner or
leaves.

**Depositing (F-08).** Every account keeps its deposit up to date itself on opening: it loads the
policy, checks it under the pinned root key and against the highest version seen
(P-07) and wraps AK only to the public key whose fingerprint the policy names
(`depositFor` in `packages/core/src/membership/recovery-deposit.ts`). If the server delivers a
different key or none, no deposit is created, and the page “Members” says so.
The client checks the deposit the server holds (`GET /api/account/recovery-deposit`)
itself: signed by it, for the fingerprint in force, with the commitment to its AK. It replaces an older one
for an earlier key, one the server made up, or a missing one
(`PUT /api/account/recovery-deposit`; the server checks the signature with the account's Ed25519
key and the fingerprint of the key it holds). The extension does not deposit; the
web app does that at the next unlock. If an account renews its keys (P-12), the server deletes
the old deposit, and the device deposits AK′ anew right afterwards.

**Recovering.** The employee's new device (“Lost everything? Recover through your
company”) starts a pairing as in P-04 and shows the QR code with pairing ID,
fingerprint of the ephemeral key and the pairing secret `r`. The owner opens the link on
“Add device” and chooses the member under “Device for”. Their client

1. accepts the ephemeral key only with the fingerprint from the QR code and, as in P-04, requires
   the owner's consent before it even loads the company recovery key: the device code from the
   member's device and the owner's passphrase; the sentence in the dialog states that the other device gets the member's whole account
   and must be with them. The passphrase is checked against the home account: if the company is an
   additional one of the account ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)),
   its account has a passphrase that the device generated and that the owner never sees,
2. opens its company recovery key (only with the fingerprint of the valid policy),
3. loads the member's deposit, sealed key block and account state
   (`GET /api/members/:id/recovery`, only for owners) and checks: the signature comes from the
   member's certified bundle and names company, account and the fingerprint in force, AK matches
   the commitment, AK opens the key block, whose keys equal the certificate and whose
   root fingerprint equals its own, and AK opens the account state under the delivered
   counter (`approveRecovery`),
4. wraps AK, account ID and the hash of the sealed account state to the ephemeral key
   (F-02, purpose `recovery-device`, context `r`; without the Secret Key, which the owner never knew) and
   answers (`PUT /api/pairings/:id` with `accountId`; the server accepts this only from an owner,
   for a member of their company with a deposit and only in the size of a recovery package).

The server keeps the package and until confirmation gives the new device only the comparison code
from P-04; both devices show it. Company recovery had the same gap as P-04 (issue #175):
whoever registered a pairing and sent its link to an owner got the AK of the member
that the owner selected as early as after “Connect” (attack tests in
`apps/server/src/adversary/pairing-attacks.test.ts` and `apps/web/src/recovery/recovery.test.ts`).
Only after “Code matches” on both does the owner sign the event `recovery` into the audit log (P-20, subject account ID and pairing ID) and
confirm; only whoever answered can confirm, only as long as they are an owner and only once their
event `recovery` for exactly this pairing is in the log (otherwise the server refuses; so there is no
recovery without a trace in the audit log). The next poll gives the new device
the package and a session for the member. The new device opens only a package that is bound to `r`
– an AK that the server itself wraps to the ephemeral key fails. Then it checks: account ID and
hash of the account state match what the server delivers, AK opens key block and
account state, and the company's root key has the fingerprint from the key block and has
certified exactly its keys for this account (`checkRecovered`). After that the
employee chooses a new passphrase; the device generates a new Secret Key and a new Recovery
Key and replaces the ways to unlock as in P-12 (`PUT /api/account/unlock`), but without the account state, proven with the
account's Ed25519 key from the key block (purpose `unlock-renewal-account`), since neither
passphrase nor Recovery Key is there. The new recovery kit is shown. AK stays the same; the
owner knew it anyway (that is the point of the deposit).

**New key when an owner leaves.** They had the private company recovery key and with it every
deposited AK. If an owner removes another owner from the company or takes the role from them,
their client at once generates a new key and a new policy (also by hand: “Make a new
key for it”); the server deletes all packages and deposits of the old one, and every
account deposits anew the next time it is opened. Whoever has copied the old ones opens with them only the
old AKs, which however stay valid: for an account whose AK the person leaving could open, the same applies
as for a kit in the wrong hands (P-12, K-307 part e), if the owner did not leave honestly. The
root key, which they also had, is replaced by the same client before that (P-07, K-307 part f).

Implemented in `packages/crypto/src/company-recovery.ts` (F-08), `packages/core/src/membership/recovery-key.ts`,
`recovery-deposit.ts` and `recovery-wire.ts`, `packages/core/src/account/pairing.ts` (recovery package),
`apps/server/src/account/company-recovery.ts`, `apps/server/src/auth/pairings.ts`,
`packages/client/src/policy/recovery.ts` and, in the web app, in `apps/web/src/recovery/`,
`apps/web/src/policy/recovery-section.tsx` and `apps/web/src/account/recover-company-page.tsx`.

Residual risk: whoever was once an owner can keep the AKs they could open at that time. When recovering, the new
device has nothing of its own to check against: it trusts the
comparison code and the owner to whom it shows the QR code. The client detects a server that deletes or refuses
the deposit and deposits anew, but cannot force it to
keep it.

Further residual risks (review of K-307 part c):

- **Root key beats owner role:** the root key that signs the policy
  is also held by admins. An admin can, together with a malicious server, sign a policy
  that names their own recovery key, and so collect all AKs. Since K-307
  part f they lose this power as soon as they leave or become an employee: the
  owner's client then replaces the root key, and no client that has confirmed the change accepts a policy of the old one
  any more (P-07). As long as they are an admin, only the server enforces the limit between owner
  and admin.
- **Older policy for new members:** an account that has not seen a policy yet
  accepts any older one signed by the root key it has pinned. After a
  change of the root key this applies only under the new one; a policy of the old one, which
  an owner or admin who has left still has, is accepted by no client that has confirmed the change.
- **Renewal can be repeated:** a renewal signed with the account's own Ed25519 key
  is not bound to the current state of the ways to unlock; whoever has a session and
  the recorded request can repeat it.

**Defends against:** E-01, E-02, E-10.

### P-14 Emergency access { #p-14-notfallzugriff }

A trusted person gets to the grantor's entries after a waiting time if something
happens to the grantor. The models are “Emergency Access” by Bitwarden (a trusted person, a waiting time in
which the grantor can object, “View” or “Takeover”) and the Emergency Kit by 1Password; the
wrapping is F-02 (X-Wing as KEM as in the base mode of RFC 9180, bound to the recipient).
Unlike with Bitwarden, the server cannot substitute a key of its own: every key
must match a commitment that the grantor has signed (F-09), for vault keys additionally
the one in the vault's log.

**Granting.** Under **Settings → Emergency access** the grantor chooses a person whose bundle the
pinned root key has certified (E-05), a scope and a waiting time of one to 30
days:

- **View**: selected vaults. Their client wraps the current VKₑ of each vault to the
  person (F-09, purpose `emergency`).
- **Full access**: the whole account. Their client wraps AK to the person (purpose
  `emergency-account`); with AK the person opens the key block and with it every vault of which the
  grantor is a member, the personal one too.

They sign the grant (F-09) over company, both accounts, the fingerprint of the person's bundle,
scope, waiting time, time and the commitments of the keys. `PUT /api/emergency/:person` accepts it only
from the grantor, for another member of the same company, with a valid signature of their
Ed25519 key, for the bundle the server holds for the person, with a package for exactly
every named vault of which the grantor is currently a member, and only with a newer time than
the grant it already holds (there is one per pair). The server stores the packages separately;
`GET /api/emergency` shows both sides the grant without them.

**Requesting, objecting, releasing early.** The person asks with a request that they sign with
their own time (purpose `emergency-request`); the server accepts it only if the time
differs from its own by at most five minutes, and starts the waiting time. It shows the request to the
grantor: on the page and as a notice above every page of the app as long as it is running (loaded on
opening, with the page and every five minutes). Until the end of the waiting time the grantor can
**object** (purpose `emergency-objection`) or **release now** (purpose
`emergency-approval`), both signed and bound to the time of the request. Every statement names
exactly the grant it is about (F-09); the server accepts only statements that name the stored
grant. An objection blocks this request forever; a new request starts a new
waiting time. If the grantor saves a new grant (new terms or a renewal),
a running request ends together with objection and early release: they name the old grant and
do not count for the new one, not even if submitted again; the person requests anew.
**Revoking** deletes the grant; the signed revocation (purpose `emergency-revocation`, bound to the
time of the grant) stays visible to the person.

**Handing out.** `GET /api/emergency/:grantor/release` hands out the packages only when a request
is running, it was not objected to and the waiting time is over by the server's clock or the
grantor has released early; for full access, the grantor's sealed key block as well.
`GET /api/emergency/:grantor/vaults` then returns the named vaults (for full access all of them, with
the grantor's wrapped keys), both only as long as the grantor is a member of them, with log, name
and the newest version of every entry.

**Checking.** The person's client accepts a grant only (`checkGrant`) if it goes to their account and
exactly their bundle, a member of the same company certified by the pinned root key
signed it, and it is not older than the newest grant of this grantor that they have
seen, and not exactly this one after a revocation. What they have seen they remember in the
account state (`emergency`: for each grantor the time of the newest grant, whether it is revoked,
and the newest request that was objected to). They use the packages handed out only
(`checkRelease`) if the request is their own and names exactly the checked grant, it was, according to
what they have seen, not objected to, and the waiting time is over by their own clock
or there is a signed release by the grantor for exactly this request and this grant. Then they check every log with `verifyLog`
and accept a vault key only if it matches the commitment of the grant and the log has signed the same
commitment for the epoch (`openEmergencyVault`; so the grantor passes on only keys
they really have), AK only if it opens the grantor's key block, whose
keys equal the certificate and whose root fingerprint equals their own
(`openEmergencyAccount`, as P-13 checks a deposit). They show the entries only for reading;
they sign every opening as an event `emergency-access` into the audit log.

**After a key change** (P-11), after every load of the vaults the grantor's client renews
every View grant that carries an older VKₑ, with the current keys and the same
terms (`renewGrants`). A vault falls out of the grant only if its log ends with a manager's signed
deletion. If the client does not have one of the named vaults open for any other reason, it leaves the grant
as it is and says so on the page (`waitsForVault`): a server that leaves out a vault for a moment would otherwise
take it from the person for good. After the grantor was removed from a vault it looks the same to their
client, because the server gives the log to members only; they then give the access anew. Like every new grant this ends a running request: the
grantor is evidently there and can release a new request at once. Until then
emergency access opens only what was written before the change. If the grantor or the person leaves the
company, the server deletes grant and revocation, likewise if one of the two renews their
keys ([P-12](#p-12-recovery-kit)): the packages are wrapped to the old bundle or carry the
old AK, the signature the old key. The grantor gives the access anew.

**Audit log** (P-20): the server writes `emergency-granted`, `emergency-revoked`,
`emergency-requested`, `emergency-objected` and `emergency-released` (on early release with the
grantor as the actor, otherwise on the first fetch after the waiting time); the person signs
`emergency-access` themselves.

Implemented in `packages/crypto/src/emergency.ts` (F-09), `packages/core/src/membership/emergency.ts`,
`emergency-open.ts` and `emergency-wire.ts`, `packages/core/src/account/emergency-seen.ts`,
`apps/server/src/account/emergency.ts`, `emergency-store.ts` and `emergency-vaults.ts`,
`packages/client/src/emergency/` and, in the web app, in `apps/web/src/emergency/`.

Residual risks:

- **The server enforces the waiting time.** A malicious server can shorten it or conceal an
  objection that the person has not seen yet, but only in favor of the person
  whom the grantor chose themselves: E-04 is thus limited to the waiting time, never to a
  stranger. An honest client of the person counts the waiting time by its own clock from the time
  it signed itself; a person who works with the server gets around that.
- **A revocation the person has never seen** the server can conceal, and keep handing out the old
  grant. Whoever wants to be safe changes the keys of the
  vaults after the revocation (P-11): the old VKₑ then opens nothing new any more. For full access this does not help
  against a person who already has AK; the change of AK is there for that (P-12, part e).
- **Full access hands out AK.** Whoever has AK can sign in the grantor's name; the server lets
  the person only read, but after the release that is a promise, not a limit. That is why
  full access is shown in the interface as “the whole account”.

**Defends against:** E-04, E-05, E-16.

### P-15 What the server sees { #p-15-was-der-server-sieht }

| The server sees | It does not see |
| --- | --- |
| Accounts, companies, devices (random ID and a name: browser and system; in Firefox the extension says them only with the person's consent), sessions, sign-in times, IP addresses | Passphrase, Secret Key, PRF output, AK, private keys |
| Vault IDs, members, roles (in the signed log) | Vault names and descriptions (encrypted with VKₑ) |
| Entry IDs, versions, sizes, times, author; that an entry was deleted for good (tombstone, [P-09](#p-09-eintrage-speichern-und-lesen)) | Titles, URLs, usernames, passwords, TOTP, notes, tags, favorites; whether an entry is in the trash |
| Public keys, certificates with the names of the members, company policy with the name of the company, fingerprints | Recovery Key, invitation secret, keys of one-time links |
| Attached files ([P-29](#p-29-anhange)): attachment ID, a class of sizes (padded length), number of chunks, vault and entry, who uploaded them, when an entry first named them and when it no longer did; who fetches them and when (seen, not stored in the database) | Their content, name, type, key and exact size |
| Audit events (who, what, when) | Contents of the events that concern entries |
| With OpenID Connect: issuer, `sub` and the person's name at the identity provider ([P-25](#p-25-anmeldung-uber-openid-connect)) | The identity provider's tokens (not stored); the identity provider never gives a key |
| Notifications: kind, IDs, time, read; push addresses of the devices ([P-24](#p-24-mitteilungen-und-web-push)) | Names of vaults and entries in notifications; there is no content in pushes |
| Several companies in one account: a separate account per company; that they belong to one person, only from device ID, address and time ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)) | The credentials for the additional accounts (sealed in the account state of the home account), the names the person gives the additional companies |
| After an account is deleted: account ID, company, role, time of leaving, public keys and certificates, audit events with the account ID ([P-28](#p-28-konto-loschen-und-daten-herunterladen)) | Everything else of the account: deleted |
| Only with the breach check switched on: the first 5 hex characters of SHA-1 per password, from which account ([P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung)) | Passwords, their full hashes, matches; the choice itself is sealed in the account state (it only sees whether requests come) |

One server can carry many companies (project plan, decisions). They are strictly separated there:
every route under `/api` reads only through the scope of the company to which the session belongs
(`apps/server/src/tenancy/`), and one test per endpoint checks that none delivers data of another
company. The separation protects against mistakes and curious employees of other companies; against a
malicious server, as everywhere, only the check in the client protects.

The size of the ciphertexts reveals the approximate length of an entry; contents are padded to a
multiple of 256 bytes before encryption. An attached file is padded by Padmé ([F-16](#f-16-anhang-v1)): the
server sees one of 339 lengths up to 25 MiB. All files up to 4 KiB look the same; at 1 MiB a class spans
32 KiB, from 16 MiB on 512 KiB. A file that is publicly known can thus be ruled out by its size, but rarely
recognized for sure.

**Defends against:** E-14, E-24.

### P-16 Delivered code { #p-16-ausgelieferter-code }

- **PWA**: every version has a signed release manifest. The service worker has known the public key since
  installation and activates an update only when the signature and all hashes are correct.
- **Extension**: plaintext interface in the extension, reproducible build per browser. Planned, not built yet:
  the extension checks the web app.
- **Dependencies**: few runtime packages on a list with reasons (K-102), pinned exactly, no install scripts.
- **Compression**: the server sends the web app's text files with gzip. Answers under `/api` and `/auth` stay
  uncompressed: the length of a compressed answer can give away a secret in it (BREACH).

#### Signed releases of the PWA { #signierte-releases-der-pwa }

Beside the files with a hash in their name, the build (`apps/web`, `bun run build`) puts three files with a
fixed name:

```text
release.json  = { format: 1, version, sequence, files: { "/path": sha256-hex, … } }
release.sig   = hex(sign(release-sk, "release", bytes of release.json))        F-03 (Ed25519)
sw.js         = the service worker, with the public release key built in
```

- `files` names every file of the build except these three, including `index.html`, the web app manifest and
  the icons.
- `version` is the first 16 hex characters of the SHA-256 over the list of hashes: the same content gives the
  same version.
- `sequence` is `SOURCE_DATE_EPOCH`, otherwise it follows the commit time along the history
  (`git log --first-parent --reverse --format=%ct`): every commit gets its commit time, but at least one more
  than the commit before it; outside a Git checkout the build time, each in seconds. The commit time alone can
  stand still or go backwards (two commits in one second, a clock running slow, an older commit merged later).
  Then the service worker would never accept the new release, and one freshly installed on the new one would
  accept the old one as an update. This way the number grows with every commit on `main`, and a full clone
  gives the same number for the same commit.
- Exactly the bytes of `release.json` are signed; the service worker checks the signature before it reads the
  file at all.
- `sw.js` is built by Bun outside of Vite and without a hash in its name. It stays the same byte for byte as
  long as its code and the key do not change; the browser then never replaces it, and every new version of the
  app comes through the check below.

Sequence of steps:

1. **Installation**: the service worker fetches `release.json` and `release.sig` past the HTTP cache, checks
   the signature, fetches every named file and checks its hash. Only then does it put the checked bytes into a
   cache named after the version. If anything fails, the installation fails, and nothing comes from the
   service worker. It remembers the highest `sequence` it has ever checked; a new `sw.js` installs no release
   older than this one.
2. **Serving**: every navigation gets the `index.html` of the current version, every other file comes from the
   checked caches: first the current version, then the one before, then any that is still there. As long as a
   version is in force, none of this goes to the network: what no checked cache has is answered with an error
   (404, for a navigation 503). A tab that is several versions behind then has to reload instead of getting
   unchecked code. This is rare: once idle after the first page, every tab loads all files of its version and
   holds them until it is closed.
3. **Paths of the server**: requests of the app to `/api` and `/auth` go to the server unchanged. A navigation
   there (a link in an email), and every navigation that is not a GET (a form submitted by a foreign page),
   would otherwise run as an unchecked document under the app's origin, with access to its storage and caches.
   The service worker therefore passes on redirects unchanged and every other answer only as text in a sandbox
   (`Content-Type: text/plain`, `Content-Security-Policy: sandbox`, `nosniff`). A sign-in flow via `/auth`
   ([P-25](#p-25-anmeldung-uber-openid-connect)) must therefore end with a redirect into the app, not with a
   page of its own.
4. **Update**: the page asks for a check on loading, when it becomes visible again, and hourly; the service
   worker checks one after the other. Only a release with a higher `sequence` than the highest ever checked
   counts, so the server cannot replay an old, correctly signed one. The checked files go into a new cache,
   and the service worker reports “A new version is ready”. The version becomes active only on the next
   navigation, never under a running page; the version before it stays for open tabs, older caches are
   deleted. If a check fails, everything stays as it was, and nothing is reported as ready.
5. **Concurrency**: the state (current, ready and previous version, highest `sequence`) is in memory and
   behind that in Cache Storage. Every change applies at once and completely to the state as it is then, so a
   check that waits a long time for the server does not undo a navigation in the meantime. No cleanup deletes
   a cache that a check is currently filling.

Keys: without `KENNWORT_RELEASE_KEY` (Ed25519 seed, hex) the build signs with the loop's test key, whose seed
is public in the repository, and says so. The service worker trusts `KENNWORT_RELEASE_PUBLIC_KEY`, otherwise
the public half of the signing key. The loop signs with the test key; the real one is generated and kept by a
human and comes with the public release.

Residual risk:

- The first installation: what the server delivers on the first visit, including `sw.js` with its key, the
  browser accepts unchecked. The same applies when the browser clears the site's storage; then the highest
  `sequence` is forgotten too.
- A changed `sw.js`: the browser compares `sw.js` with the server on every navigation and installs a different
  version without asking. A service worker cannot prevent its own replacement. The check therefore protects
  against altered files of the app, not against a server that deliberately replaces the service worker. The
  planned check by the extension is meant to help against that.
- Documents that a foreign page embeds: an `<object>` or `<embed>` pointing to an address of the server is a
  request of the foreign page, which Kennwort's service worker never sees. An HTML document in the answer
  would run under the app's origin; only headers of the server, which Kennwort does not trust, can prevent
  that. An honest server sends them (`frame-ancestors 'none'`, `X-Frame-Options`,
  `Cross-Origin-Resource-Policy`, the sandbox for its own answers, next section).
- The PWA on the phone without the extension.

#### CSP and security headers { #csp-und-sicherheits-kopfzeilen }

The web app runs under a strict Content Security Policy. It does not help against a malicious server, which
sends the headers itself, but against everything that gets under the app's origin through an honest one:
injected HTML in an entry, an import or a name, a foreign page that loads the app in a frame, a link with a
secret in the fragment whose address leaks as a referrer. Server and service worker take the headers from the
same table (`packages/core/src/headers/security-headers.ts`).

- **The server** sets them when it serves the built web app itself
  (`KENNWORT_WEB_ROOT=<path to apps/web/dist>`), on every file of the build and every page of the app (every
  path without a file extension, such as `/entries/…` or `/s/<id>`, gets `index.html`). Its own answers
  (`/api`, `/auth`, `/health`, errors and redirects too) get the same headers, but the policy
  `default-src 'none'; frame-ancestors 'none'; sandbox`: opened as a page, nothing runs in them. The same holds
  for `/operator`, which exists only if `KENNWORT_OPERATOR_TOKEN` is set
  ([Operator status](verwaltung.md#betreiber-auskunft)); otherwise it answers 404. `/assets/…` (named by
  content) may stay in the cache for a year, everything else, including `sw.js`, `release.json` and
  `release.sig`, only with `no-cache`.
- **The service worker** sets them on every answer from its caches, which hold only the checked bytes, not the
  network's headers. The headers are thus part of `sw.js`, not of the release manifest. It does not set HSTS,
  browsers accept that only from the network.

The app's policy, every directive with its reason:

| Directive | Reason |
| --- | --- |
| `default-src 'none'` | everything not listed below is forbidden: frames, media addresses, plugins, prefetch |
| `script-src 'self'` | only the built scripts; no inline script, no `eval`, no `'wasm-unsafe-eval'`, because Argon2id from `@noble/hashes` is pure JavaScript and nothing else needs WASM. Zod would try out `new Function` when creating a schema; the web app switches that off before any schema (`jitless`), otherwise every attempt would report a violation |
| `style-src 'self'` | only the built CSS file from Tailwind. No `'unsafe-inline'`: Solid sets `style` values (anchors of the popovers and menus) through the CSSOM (`style.setProperty`), which `style-src` does not govern, and the templates contain no `style` attributes |
| `img-src 'self'` | icons and manifest images; QR codes are SVG elements, QR images that are read go through `createImageBitmap`, so neither `data:` nor `blob:` |
| `font-src 'self'` | Geist and Geist Mono are in the build (`@fontsource-variable`), nothing from Google Fonts |
| `connect-src 'self'` | only its own server (`/api`, `/auth`, live sync, `release.json`) |
| `manifest-src 'self'`, `worker-src 'self'` | the web app manifest and `sw.js` |
| `object-src 'none'`, `base-uri 'none'` | no plugin, no injected `<base>` that redirects relative addresses |
| `form-action 'self'` | an injected form sends nothing to a foreign address |
| `frame-ancestors 'none'` | no foreign page puts the app in a frame (clickjacking) |
| `upgrade-insecure-requests` | only behind https (`KENNWORT_PUBLIC_URL` with `https://`, in the service worker an https origin); over http on `localhost` (development, E2E) it would break every request |

These need no directive: the camera of the QR scanner (K-306), whose picture comes through `srcObject`, not an
address; saving (recovery kit, export) through a `blob:` link with `download`, which the policy does not
govern; attached files ([P-29](#p-29-anhange)), which come from the API as encrypted chunks and never become a
document: the app shows an image as pixels on a canvas and plain text as a text node.

Not in the policy: `require-trusted-types-for 'script'`. Solid builds every template through `innerHTML` of a
`<template>`, and the registration of the service worker passes a string; under Trusted Types the app renders
nothing (tried with `e2e/csp.spec.ts`). A default policy that lets every string through would only pretend to
protect.

The other headers, on every answer:

| Header | Value and reason |
| --- | --- |
| `X-Content-Type-Options` | `nosniff`: the browser takes the type the server states; the server states it explicitly for every file |
| `Referrer-Policy` | `no-referrer`: no address of the app goes to another site, not even `/s/<id>` (P-18) |
| `Cross-Origin-Opener-Policy` | `same-origin`: a window that opens the app or that it opens gets no handle on it |
| `Cross-Origin-Resource-Policy` | `same-origin`: foreign pages embed no file of the app and no answer of the server; the extension calls the API with CORS, which is not affected by this |
| `X-Frame-Options` | `DENY`, for browsers without `frame-ancestors` |
| `Permissions-Policy` | everything forbidden except `camera=(self)` for the QR scanner, `clipboard-write=(self)` for copying and for clearing the clipboard (`clipboard-read` stays forbidden, the web app clears without reading and only in a user gesture), `autoplay=(self)` for the muted camera picture, which starts only after the camera has been allowed, often long after the click, and `publickey-credentials-get=(self)` and `-create=(self)` for unlocking with a passkey (K-707); a frame of another origin gets no WebAuthn |
| `Strict-Transport-Security` | `max-age=31536000`, only if `KENNWORT_PUBLIC_URL` starts with `https://`; without `includeSubDomains`, because other hosts under the operator's domain may not have https |

**For operators.** The simplest way is for the server to serve the web app itself (`KENNWORT_WEB_ROOT`) and
for the reverse proxy to pass everything on and set none of these headers a second time: two CSP headers both
apply, and two `Strict-Transport-Security` are an error.
[Installation](installation.md#caddy-und-die-sicherheits-kopfzeilen) shows this for Caddy with
`docker/Caddyfile`.

- With `KENNWORT_PUBLIC_URL=https://…` the server sets HSTS and `upgrade-insecure-requests` itself. Whoever
  wants `includeSubDomains` or `preload` replaces HSTS in the proxy
  (`header Strict-Transport-Security "max-age=31536000; includeSubDomains"`).
- If the proxy serves the web app instead of the server, it must send exactly the headers of the tables above.
  For this there is `docker/Caddyfile.static` (K-703); a test compares every value with the table in the code.
- Vite's development server (port 5175) sends no policy, because it loads scripts and styles inline.

Checked in CI: every header on `/`, a deep path, `/s/<id>`, the files of the build and the server's answers
(`apps/server/src/web/web.test.ts`); the answers of the service worker (`apps/web/src/sw/worker.test.ts`); and
`e2e/csp.spec.ts` (desktop and `@phone`), which creates a company, writes an entry, unlocks again and opens a
one-time link without a single violation (`securitypolicyviolation`) or console error, while an injected
inline script does not run. All other E2E tests run against the build and thus under the policy too.

Residual risk:

- The policy comes from the server and, after installation, from `sw.js`, so from the same source as the code;
  it does not help against a malicious server.
- Without Trusted Types the browser does not check what ends up in `innerHTML`. The app never sets the user's
  text as HTML (Solid writes text as text nodes); a mistake there would be caught by `script-src 'self'`.
- Firefox and Safari know the `Permissions-Policy` only in part; there, what the browser allows on its own
  applies.
- The first request over http, before HSTS applies, is unprotected as long as the domain is not in the preload
  list.

#### Rebuilding and comparing (K-408) { #nachbauen-und-vergleichen-k-408 }

The same commit gives the same files byte for byte, no matter when, in which folder, in which time zone and
with which locale. So anyone can check, without trusting the server or us, whether a signed release comes from
the public source code:

```sh
git clone https://github.com/Speicherstadt/kennwort && cd kennwort
git checkout <commit of the release>
bun install --frozen-lockfile          # the same Bun version as in package.json, packageManager
curl -o published.json https://<server>/release.json
bun run reproducible --release published.json
```

`bun run reproducible` builds twice from a clean state, the second time with other values for `TZ` and
`LC_ALL`, hashes every file with SHA-256 and aborts with the list of differing files, for text with the first
differing line. With `--release` it then compares the web app with a published `release.json`: `version` and
the hash of every file, but not `sequence` and the signature, because the rebuild signs with the test key.
Whoever wants to check the signature itself takes `release.sig` and the public release key (F-03, purpose
`release`). `version` is the hash over the lines `<sha256>  <path>` in sorted order, the format of
`sha256sum`.

Everything that `bun run build` builds is compared:

| Output | Reproducible |
| --- | --- |
| `apps/web/dist` with `release.json`, `release.sig` and `sw.js` | yes |
| `apps/extension/dist/chrome`, `firefox`, `safari` | yes; the build makes no ZIP files, `release.yml` packs one per browser from these folders for the release, and the comparison does not cover the ZIP files |
| `apps/server/dist/kennwort-server` (`bun build --compile`) | yes, with the same Bun version and platform; the binary contains Bun's runtime |
| `apps/cli/dist/kennwort` (`bun build --compile`) | yes, under the same conditions |

What else could vary is ruled out: the sequence number comes from the history instead of the clock; Ed25519
signs without randomness (RFC 8032), so the same manifest and key give the same `release.sig`; `release.json`
sorts the files; Vite and Bun name files by their content and write no absolute paths and no build time. In
the `unit` job, CI builds a second time and compares (`bun run reproducible --reuse`); a build that deviates
does not get onto `main`.

Residual risk: the rebuild proves that the source code of this commit gives exactly these files, not that the
source code and its dependencies (`bun.lock`) are benign; the checks under “Dependencies” above and an audit
help against that.

**Defends against:** E-22, E-17.

### P-17 Filling in { #p-17-ausfullen }

Menu, bar and content script share a few checks, named here once:

- **Allowed frame:** only the topmost frame, or a frame of the same origin as every frame above it. The
  service worker reads this from the browser's frame tree (`webNavigation`) on every request, not from what a
  page or message claims, and takes the frame's address and host from there. What it sends goes only to the
  one checked document (`frameId`, `documentId`); a frame that has navigated in the meantime gets nothing.
- **Shown field:** displayed, not `visibility: hidden`, with all opacities up to the root together at least
  0.2, at least 4 × 4 pixels in size and not to the left of or above the page.
- **Real click:** a click or Enter that the browser delivers (`isTrusted`, never an event that a script of the
  page creates) while the guard against clickjacking (below) holds.

**Filling in:**

- Only after a real click on an entry in the inline menu, never when a page loads.
- Only when the host matches exactly: The frame's address, as it is at the moment of filling in, is normalized
  with the URL parser and read with `tldts` against the Public Suffix List. It must be exactly the host of one
  of the entry's saved addresses, without parent domains or subdomains, and a public suffix (`co.uk`,
  `github.io`) is never a website. A password saved for https does not go into a page that arrives over http.
  The addresses come from the encrypted entry, not from the server (E-14). Popup, menu and service worker use
  the same function.
- Only into an allowed frame, never into one of another origin.
- Only into shown fields: The menu opens only on a shown login field, and fields that are no longer shown when
  filling in stay empty. Otherwise the page's script could read a password from a hidden field that the user
  never saw go in.
- The inline menu is an iframe of the extension in an element of its own with a closed shadow root, in the top
  layer. The page can neither look inside nor read the menu's address. Websites may load only the pages of
  menu and bar, in Chrome only under an address that changes with every browser session (`use_dynamic_url`;
  other browsers: “Per browser” below). Every menu carries a random nonce (128 bits) that only the content
  script and its menu frame know; the service worker has exactly one content script confirm that it opened the
  menu with this nonce, and the content script fills only for its own nonce.
- The menu opens the account that the popup unlocked, but never postpones the lock time: Otherwise a page
  would keep the extension open by focusing a login field again and again. The content script holds no keys
  and no saved entries, and reads no storage area.
- The extension's popup (K-402) shows entries by the same rule and copies only on a click; it cannot fill in.
  It sees the tab's address only through `activeTab`, that is, after a click on the icon.
- The keyboard shortcut (`commands`, `_execute_action`) only opens the popup. A command of its own that fills
  in does not exist, and the build rule does not allow it.

**Guard against clickjacking** (DOM-based clickjacking of extension menus, Marek Tóth, DEF CON 33, 2025):

- A click counts only if the browser has reported the menu as visible for 500 ms without interruption
  (IntersectionObserver v2, `trackVisibility`: not covered, fully in view) and still does 300 ms after the
  click.
- Before writing, the content script checks from the page's side: menu open in the top layer and fully in
  view; neither the element nor an ancestor transparent, filtered, clipped or masked; no element has entered
  the top layer after the menu (only there can something lie above it, even with `pointer-events: none`); the
  page's hit test meets the menu in the middle and near every corner. Chromium's v2 detects covers, but no
  opacity that the page sets; this check does.
- Firefox and Safari do not know v2; there menu and bar do not fill in, save or sign, and say so (“Per
  browser” below).
- Residual risk: a cover that lies there only for less than about 100 ms around the click, and covers in a
  closed shadow root of the page with `pointer-events: none`, which v2 reports only after its delay.

**One-time codes (TOTP)** are treated like the password, with the same path and the same checks:

- Popup and menu compute the code on the device from the key in the decrypted entry, with the same function as
  the web app and the CLI (RFC 6238). The key leaves these pages in no message, only the code of the moment
  does, in a message of its own that carries only six to eight digits, never with the login.
- Only what the page itself marks with `autocomplete="one-time-code"` counts as a field for the code; there is
  no guessing, and nothing else is written into it.
- “Copy” in the menu needs a real click too. After filling in, the menu copies the code only if the user has
  switched this on (off by default), and only after service worker and content script have accepted the
  filling in. The setting is in `chrome.storage.session` (`kennwort-settings`) and is not a secret.
- For copying, the menu's iframe may write to the clipboard (`allow="clipboard-write *"`; `*`, because Chrome
  loads the menu under the changing address and the document's origin is a different one). This gives a
  document in this frame nothing that the page does not have itself, and the menu cannot read the clipboard.
- Residual risk: A code copied in the menu stays on the clipboard until something else is copied (the menu
  closes before it could clear it); it is valid for one step, usually 30 seconds, and for as long beyond that
  as the service tolerates.

**Clipboard:** On the phone, Kennwort copies only on a tap; the app clears the clipboard after 30 seconds and
marks it as sensitive. The web app never reads the clipboard (`clipboard-read=()`,
[P-16](#p-16-ausgelieferter-code)) and may write only in a user gesture. It therefore clears without
comparing: after 30 seconds if a gesture is still valid, otherwise with the next click or key press in
Kennwort, unless something else has been copied from Kennwort in the same window since. This also hits something copied
elsewhere; without a return to Kennwort the copy stays. Only the time is remembered (`sessionStorage`, in the
extension only in memory), never the value ([Phone and app](handy.md#zwischenablage-und-bildschirmschutz)).

**Saving and updating (K-404).** After a sign-in, the extension offers to save a new login or to update a
changed password:

- **What counts as a submission:** one that the browser delivers (`isTrusted`), at most one second after a
  click or key press of the user that the browser delivered too, on the login itself: in its form or on a button of this form, on the
  button of a login without a form, in the field in which Enter was pressed. `form.submit()` (without an
  event) and `requestSubmit()` of a script capture nothing, not even directly after a click elsewhere (such as
  on a cookie banner) or on a label that the page ties to the form's button. Only shown fields in an allowed
  frame are read.
- **Where the login is:** The content script hands username and password to the service worker at once; the
  password never enters the page's DOM. The service worker holds the login only in memory, in no
  storage area, per tab the newest one. It offers it once to the topmost frame of the tab that asks for it within
  30 seconds, and gives it once to the bar whose nonce this frame confirms; after that and after one minute at
  the latest it no longer has it, likewise if the browser terminates it.
- **Limit: the content script keeps the login for up to ten seconds.** Once the service worker has accepted
  it, the content script holds username and password in its own memory, in no storage area, to recognize the
  same login submitted twice and to notice the end of the sign-in. It drops them earlier when the password
  field is gone or hidden (checked every 250 ms), when the page is left or when another login is captured.
  Until then, whoever can read the memory of the page's process finds the password there
  (`apps/extension/src/content/save-watch.ts`).
- **The bar** is a page of the extension, embedded like the menu, with its own nonce. It opens invisibly,
  opens the account that the popup unlocked (without postponing the lock time), compares with the entries for
  the exact host and appears only if there is something to offer. Decrypted entries thus exist only in pages
  of the extension, never in the service worker or content script.
- **Saving, updating and “Never for this site”** take a real click. Logins are written through the web app's
  entry store (P-09): readers and vaults with an outstanding key change (P-11) write nothing. When updating,
  the old password goes into the entry's history.
- **“Never for this site”** is a list of exact hosts in the account state (`neverSave`), encrypted under AK;
  two devices merge their lists (union). It applies only after unlocking: While locked, the bar offers “Unlock
  and save” and closes after unlocking if the host is on the list.
- **Residual risk:** A failed sign-in after which the site loads a new page offers the wrong password; when
  updating, the right one then stays in the history.

**Phishing warning (K-405).** If someone types or pastes a saved password on a page whose host matches no
entry with this password, the extension warns; matching the address when filling in does not cover this case.
The model is Google's Password Alert (`google/password-alert`: a salted SHA-1 of which 37 bits remain); unlike
there, the content script sends no keystrokes to the service worker.

- **The alert list** is created by the pages of the extension that have decrypted the entries (popup, inline
  menu, bar): for each entry with password and website, the F-10 tag of the password and the host tags of its
  websites, under a salt that is new with every unlock. It is only in `chrome.storage.session`
  (`kennwort-alert`) and only as long as keys are there: Whoever writes it checks this before and after;
  locking, the alarm of the lock time and the service worker on every request remove it when there are no
  keys. Neither service worker nor content script sees a saved password.
- **What counts as input:** only a value that the user entered themselves, in a shown password field in an
  allowed frame. `isTrusted` alone is not enough: In Chromium, `document.execCommand("insertText")` triggers a
  trusted `input` without any action of the user. Typing, pasting and dragging announce their change with a
  trusted `beforeinput`, `execCommand` does not. An `input` therefore counts only directly after a
  `beforeinput` in the same field whose dispatch has ended (not written from inside the page's handler) and
  which the page did not cancel. If the page changes the value afterwards, nothing is checked.
- **When it is checked:** Only when the user leaves the field, presses Enter or submits the form does the
  content script compute the tag and send only its four bytes. It fetches the salt on focus, so that a
  submission that navigates away is still checked. Until then it holds the value in memory, like the field
  itself, and afterwards no longer; the same field checks again only after new input.
- **When it warns:** The service worker takes the host from the frame tree, even one that is itself a public
  suffix, such as `s3.amazonaws.com`, or only one label: no entry is saved for it, so a phishing page in a
  bucket there triggers the warning. It warns only if the tag matches and none of the matching entries is
  saved for exactly this host; once per tab, host and password, as long as unlocked. It holds the warning
  (host, address, IDs of the entries, no secret) in memory and offers it to the bar of the topmost frame; the
  bar checks the exact host once more and only then appears. The login submitted on a page with a warning is
  not offered for saving.
- **Staying on top:** If something of the page lies above the bar in the top layer, or if the page has closed
  the popover or restyled its element, the content script brings it back to the top every 250 ms and resets
  its style. “Continue anyway” and × need a real click. The page stays usable.
- **What the tags reveal:** Four bytes separate a typed password from a few hundred saved ones well enough (a
  false alarm about once in ten million checks, and even then only on another site), but leave about
  2^(entropy − 32) passwords for each tag: A tag alone confirms no guessed password, and a generated password
  with 60 bits and more stays entirely open. A weak password from a dictionary with fewer than 2^32 entries
  could be narrowed down with list and salt; Argon2id costs 1 MiB and a few milliseconds per attempt, and
  whoever can read the session area has the account key there anyway.
- **What the page learns:** only that the typed password, which it already has, is stored in Kennwort for
  another website. It cannot try out passwords: values that it inserts or changes itself are not checked, and
  for each input of the user there is at most one check. A page that intercepts a key press and rewrites the
  value in its own `beforeinput` handler, before the browser inserts the key, gets in this way at most one
  guessed value per key press.

Residual risk of the warning:

- A page that targets Kennwort can take the warning's element out of the DOM (it cannot read or forge it), or
  cover it again and again so that the warning flickers; “continue anyway” does not count then.
- A password that someone types and submits before the alert list has been created (right after unlocking) is
  not checked.
- It does not cover earlier passwords and entries without a website, nor forms in a foreign frame.
- As long as it is kept on top, the inline menu does not fill in on this page (it reports that it is covered).
- In browsers without v2 it cannot be clicked away; it goes away with the page.

**Passkeys (K-406).** The extension is a WebAuthn authenticator for websites: It creates passkeys as entries
(F-12) and signs in with them. The model is Bitwarden's extension (`bitwarden/clients`,
`apps/browser/src/autofill/fido2`), which replaces `navigator.credentials` in the page and otherwise hands
over to the browser; the code is Kennwort's own.

1. **Page script:** A script in the page's main world (`world: "MAIN"`, `document_start`, in every http(s)
   frame) steps in front of `navigator.credentials.create` and `get`. It takes only `publicKey` ceremonies
   without `mediation: "conditional"` and sends them with a new `MessageChannel` to its own window, where only
   the content script of the same frame accepts them (`event.source`). What this script can do, the page can
   do too: It decides nothing, holds nothing and does not reach the extension itself. A page that sends the
   message itself gets as far as with `navigator.credentials` and no further.
2. **Content script:** It checks form and sizes (`user.id` at most 64 bytes, at most 64 credential IDs,
   timeout at most ten minutes).
3. **Service worker, origin:** It accepts a ceremony only from an allowed frame and takes the origin from the
   frame tree. Where the browser names the document's own origin (Chrome: `sender.origin`), it must be the
   same: A document in a sandbox (`<iframe sandbox>` or CSP `sandbox`, the way websites show attachments) has
   an opaque origin under the same address, and the browser's WebAuthn rejects it. The content script checks
   the same against `window.origin`.
4. **Service worker, rpId:** It must be the frame's host or a registrable suffix of it, read with `tldts`
   against the Public Suffix List including its private part: `portal.example.test` may claim `example.test`,
   but never `test`, `co.uk`, `github.io` or the domain of another website; otherwise the ceremony ends in
   `SecurityError` without anything appearing.
5. **Left to the browser's WebAuthn** are a foreign frame, a page without a secure context (https, http only
   on `localhost`), an IP address and a registration without ES256. For foreign frames the browser itself
   checks the permissions policy (`publickey-credentials-get`/`-create`).
6. **Waiting:** The service worker holds the checked ceremony only in memory, one per tab; a new one ends the
   older one with `NotAllowedError`. It has the topmost frame open the bar with a new nonce and gives it the
   ceremony once. If no bar takes it within ten seconds, the browser takes over; after the page's timeout
   (otherwise five minutes) it ends with `NotAllowedError`, an abort by the page (`AbortSignal`) ends it at
   once. The page gets an answer only once the bar has answered.
7. **The bar:** If locked or without loaded entries, it hands over to the browser invisibly; the page thus
   learns only that Kennwort is locked. Otherwise it offers “Save passkey” with the choice of vault or “Sign
   in as …” for each passkey for exactly this rpId (with `allowCredentials` only among the allowed credential
   IDs), and always “Use another device” (browser) and × (`NotAllowedError`). If a passkey from
   `excludeCredentials` is already in Kennwort, it says so and offers only “Use another device”.
8. **Saving and signing in** take a real click. User verified (UV) therefore means: unlocked and this click;
   `userVerification` of every level is satisfied with it.
    - When saving, key and credential ID are created in the bar; the passkey goes through the entry store of
      P-09 into the chosen vault (with the same limits as a login), and only after that does the page get the
      registration.
    - When signing in, the bar checks the entry's rpId once more, signs with the key from the decrypted entry
      and overwrites its copy. The counter stays 0, so signing in writes nothing.
    - No private key gets into the service worker, the content script, the page or a storage area.

If no passkey matches, the bar appears anyway and says so: The page sees whether the bar appears and how big
its frame is, and would otherwise learn before any consent whether Kennwort holds a passkey for a credential
ID that it is trying out (WebAuthn Level 3, §14.5.2). For this reason the bar also always has the same height
and scrolls what does not fit.

Residual risk: A page can call the browser's functions through `CredentialsContainer.prototype` itself and so
bypass Kennwort; this only costs it the passkey from Kennwort. A page can start a ceremony without the user
having done anything; the bar then appears, but signs nothing without a click. `excludeCredentials` detects
only passkeys in vaults that the user can read.

**Tested** with Playwright and the loaded extension against test pages:

| File | Works | Does nothing |
| --- | --- | --- |
| `e2e/extension-fill.spec.ts` | the exact host, by click and by Enter | phishing domain (hyphen instead of dot), forced request of the menu, foreign iframe, menu page embedded by a page, covered menu (opaque or `pointer-events: none`), almost transparent menu or page (the same click without a trick fills), password field outside the page, transparent or one pixel in size |
| `e2e/extension-totp.spec.ts` | sign-in in two steps, code as in RFC 6238 | page that focuses the field and fakes clicks and keys, hidden field, similar-looking domain, subdomain, parent domain, forced request, foreign iframe, own page in a foreign frame, transparent menu; clipboard untouched while the setting is off |
| `e2e/extension-shortcut.spec.ts` | a real key press opens the popup | filling in |
| `e2e/extension-save.spec.ts` | saving a new login, updating a changed password with the old one in the history | same password, hidden field, `form.submit()` and `requestSubmit()` (also after a click on a cookie banner or label), “Never for this site”, covered bar; no password or host in plaintext in `chrome.storage.local` or the session area |
| `e2e/extension-alert.spec.ts` | warning on a similar-looking domain and under `s3.amazonaws.com`; it comes back to the top when covered or transparent | the portal itself, another password, hidden field, value that the page inserts (also through `execCommand`) or swaps, while locked; “continue anyway” while covered; no password or host in plaintext in the session area, no alert list after locking |
| `e2e/extension-passkey.spec.ts` | saving and signing in, checked by SimpleWebAuthn's server; foreign frame, “Use another device” and locked go to the browser's WebAuthn (a virtual authenticator) | similar-looking domain with the portal's rpId (`SecurityError`, no bar), covered bar; nothing of the passkey in any storage area |

Vitest tests next to the code check the rules themselves (`apps/extension/src/fill`, `save`, `alert`,
`content`, `menu`, `prompt`, `page`, `passkey`, the matching in `packages/client/src/autofill`), along with
the test vectors of F-10 and F-12.

**Per browser (K-407):** One manifest from `apps/extension/src/manifest.ts` for three builds (`dist/chrome`
for Chrome and Edge, `dist/firefox` for Firefox on the desktop and Android, `dist/safari` for Safari on macOS
and iOS). Every property above holds in every browser or is replaced by something equivalent; where not, the
residual risk is stated here.

| Property | Chrome, Edge | Firefox (desktop, Android) | Safari (macOS, iOS) |
| --- | --- | --- | --- |
| Unlocked keys only in `storage.session` | yes, `setAccessLevel(TRUSTED_CONTEXTS)` | yes; `setAccessLevel` is missing, but the area is closed to content scripts anyway and cannot be opened | yes, `setAccessLevel` from Safari 17.1 |
| Account state on disk (`storage.local`) closed to content scripts ([P-03](#p-03-entsperren)) | from Chrome and Edge 140, before that `setAccessLevel` knows only the session area and the area stays open | no, `setAccessLevel` is missing | from Safari 27.2, open before that |
| Remembered account (IndexedDB) closed to content scripts ([P-03](#p-03-entsperren)) | yes, they get the page's databases | yes, likewise | yes, likewise; when the extension's address changes at a start, Safari moves its databases along |
| Lock alarm | `alarms`, service worker | `alarms`, background page (event page) | `alarms`, service worker |
| Address of menu and bar | changes per browser session (`use_dynamic_url`) | random UUID per profile, fixed until reinstallation | changes with every start of Safari |
| Click only with a visible menu (IntersectionObserver v2) | yes | missing: no filling in, saving, signing | missing: no filling in, saving, signing |
| Exact host, no foreign frame, only on a click, only visible fields | yes | yes | yes |
| Only one document (`documentId`) | yes | from Firefox 153, before that only `frameId` | from Safari 18.4, before that only `frameId` |
| Keyboard shortcut only opens the popup (`_execute_action`) | yes | yes; Firefox for Android knows no commands | yes |

- **No filling in without v2.** The content script's check alone misses covers in a closed shadow root of the
  page with `pointer-events: none`. Therefore menu and bar in Firefox and Safari do not fill in, do not save
  and sign no passkey (the bar points to another device); the popup copies, and the phishing warning appears.
  The checks of content script and service worker run in both engines all the same and are tested there
  (`e2e/engines/fill.spec.ts`), for the day a browser adds v2.
- **Fixed address in Firefox.** Firefox does not read `use_dynamic_url`; it gives every installation a random
  UUID (`moz-extension://<uuid>`) that only a reinstallation changes. Residual risk: If a page knows this
  address, it can embed the menu or bar page itself and detects that Kennwort is installed. Such a frame
  cannot fill in, save or sign anything: Without the nonce of a content script the service worker answers none
  of its messages (`unknown-frame`). The pages load nothing from websites; only the company's server sees the
  address as the origin of their requests.
- **One document only from Firefox 153 and Safari 18.4.** Before that, the frame tree reports no `documentId`;
  the service worker then sends to `frameId` and checks the frame's address immediately beforehand. Residual
  risk: a frame that navigates to another page exactly between check and delivery; but its new document has no
  menu with this nonce and writes nothing.
- **Server and origin.** The server answers CORS for `chrome-extension://<id>`, `moz-extension://<uuid>` and
  `safari-web-extension://<uuid>` (the UUID in any letter case, Safari writes it in upper case), only on
  `/api` and the login key and never with cookies: Every request carries its token itself, so a foreign
  extension gets nothing that it would not already have. The service worker accepts messages of its own menu
  and bar page under all three schemes, always only with its own extension ID.
- **Without windows.** Firefox for Android and Safari on iOS have no `windows` API: The popup finds the page
  as the active tab of the last used window, and “Open to unlock” opens it in a tab where `action.openPopup`
  does not work. Neither changes what the extension may read (`activeTab` after a click).
- **Check per build.** Every build checks its finished manifest (`apps/extension/build/manifest-rules.ts`):
  the same four permissions in every browser, no optional permissions, no hosts, no `<all_urls>`, no popup
  page that websites can load, `use_dynamic_url` only in Chrome, `gecko` and `gecko_android` only in Firefox,
  Safari's minimum version only in Safari. Mozilla's `addons-linter` also checks the Firefox build. What only
  a real browser shows – Firefox on an Android device, Safari on the Mac – is checked by a person before a
  release.

**In the app on Android (K-802):** The app's autofill service (`KennwortAutofillService`,
`apps/mobile/src-tauri/gen/android`, package `app.kennwort.autofill`) keeps to the same rules:

- **Only after an action of the person:** The service gives Android a single suggestion (“Fill with Kennwort”)
  that carries no value, only an authentication activity. Android fills in only when this activity returns a
  dataset, and it does that only on the app's answer for exactly the open request (a random UUID per request,
  `PendingFills.kt`); another answer, an older request or a cancellation fills nothing in. The app lists the
  entries only in the opened account and fills in only after a tap on an entry.
- **Only when the target matches exactly:** The service recognizes a website by the web domain that a known
  browser reports (`FillTarget.kt`), and only if the app is signed with this browser's certificate (SHA-256 of
  the signing certificates from the `PackageManager`, `Signers.kt`, against the list in `FillTarget.kt`).
  Every other app gets its own package as the target, even with a web domain on its views, because any app can
  do that, or under a browser's package name. The app matches the host with the same function as the extension
  (`packages/client/src/autofill`), an app through `android://packagename` in an address field of the entry,
  only exactly this package. A page that the browser reports as http gets nothing; if it reports no scheme
  (before Android 9), only the domain counts.
- **Never into a foreign frame:** If a recognized field is in a document other than the topmost (a frame of
  another domain or another scheme, such as an http frame on an https page), the service fills nothing in at
  all.
- **Only the requested fields:** The answer carries only username and password, as far as requested; Kotlin
  checks this a second time (`BridgeJson.kt`). The service never fills in one-time codes.
- **Saving:** If the person confirms Android's “Save to Kennwort?”, the service holds the data in memory and
  opens the app's editor prefilled; it is saved only there.
- **Keys:** The service holds no key and no secret on the device and does not use biometrics itself. A tap on
  the suggestion opens the app, and the app unlocks as always, also with fingerprint or face if turned on
  ([P-30](#p-30-entsperren-mit-biometrie)); the service has no way of its own to AK, and choosing the entry
  stays.
- **Residual risk:** If a browser vendor signs with a new certificate, Kennwort fills nothing in in this
  browser until the list has been updated.

**In the app on iOS:** The AutoFill extension (credential provider, `apps/mobile/plugins/autofill/ios`) keeps
to the same rules; it is built by a person on a Mac and until then has not been compiled.

- **Only after an action of the person:** iOS opens the extension only when the person chooses Kennwort in the
  password menu. `provideCredentialWithoutUserInteraction` always refuses with `userInteractionRequired`, and
  Kennwort registers no logins in the `ASCredentialIdentityStore` (it would hold hosts and usernames
  unencrypted on the device).
- **Handover:** An extension cannot open its app. It therefore places a request without a secret in the shared
  app group (a file, protection class “complete”, not in the backup), along with the public part of an X25519
  key that it generates for exactly this request and holds only in memory, as long as it waits. The person
  switches to Kennwort, unlocks as usual and chooses an entry. The app takes the request out of the file (read
  means deleted, discarded after three minutes), checks the answer against it and puts it back sealed with
  HPKE (RFC 9180, DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, ChaCha20-Poly1305 from CryptoKit; `info`
  `kennwort/ios-autofill-handover/v1`, AAD the request ID). No password is on disk in plaintext, and an answer
  for an extension that has ended can no longer be opened by anyone.
- **Only when the target matches exactly:** iOS names a page by its URL, an app by a domain of its associated
  domains, which Apple checks against the website. The extension accepts only https addresses and domains; if
  iOS names several different hosts, it fills nothing in. The app matches the host with the same function as
  extension and Android.
- **Only the requested fields:** Swift checks the answer in the app and once more in the extension (version,
  request ID, only username and password, at most 4096 characters per value); anything else fills nothing in.
- **Keys:** none in the keychain, none behind biometrics.

**Defends against:** E-14.

### P-18 One-time links { #p-18-einmal-links }

A member sends an entry or free text to someone without an account (K-601):

1. **Create.** The client builds the content (for an entry, every field with a value except the key
   of a one-time code; nothing from a passkey), draws a new secret and encrypts according to
   [F-15](#f-15-einmal-link-v1), additionally under a passphrase if wanted. It sends only the
   ciphertext with expiry (5 minutes to 7 days) and number of fetches (1 to 10) to
   `POST /api/links`. The server accepts this only with a session, at most 64 KiB, per account
   at most 50 valid links and with rate limiting per account, and answers with two random
   IDs of 128 bits: the public ID, under which the creator sees and revokes the link, and
   the fetch ID for the address. Of the fetch ID it stores only SHA-256, so neither the
   database nor the timing of the lookup reveals an address; in its place the request log writes
   `/auth/links/:fetchId`. The client assembles the address
   `/s/<fetch ID>#<secret>` and shows it once. A link from an entry works only
   for entries of a vault in which the account may edit or manage, as for sharing
   ([P-10](#p-10-einzelnen-eintrag-teilen)).
2. **Open.** The page `/s/<fetch ID>` of the web app needs no account. The app takes the
   fragment out of address, history and router before the first render (`takeStartFragment`, as for the
   kit, the pairing and the invitation) and loads nothing else. After a fetch that the server
   counted, the tab remembers the fetch ID in `sessionStorage` (never the secret), so that
   the page can say after a reload that the link has already been opened here. Only a click on **Show**
   calls `POST /auth/links/<fetch ID>/open`. Two steps on purpose: Link previews in
   chats and mail programs and scanners that load every address fetch only the static page,
   and even one that renders it with JavaScript does not click; the fetch is a POST that no
   prefetch and no cache sends on its own. The fetch runs under `/auth` like the polling
   of the pairing (P-04), because everything under `/api` needs a session and the service worker lets only
   `/api` and `/auth` through to the server. It goes without a device ID and without a session.
3. **Count.** The server deducts a fetch in a transaction, only as long as the link is valid and
   has fetches left (`UPDATE … WHERE remaining > 0 AND expires_at > now`); the fetch that takes the
   last one deletes the row, as does every attempt on an expired link, and every
   call of create and list clears away what has expired. Unknown, malformed,
   expired, used-up and revoked IDs get the same answer (404 with
   `{"error":"not-found"}`) by the same path (the ID is always hashed and looked up); the
   rate limiting per address slows down guessing, which is hopeless with 128 bits anyway.
   Answers about links carry `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, the
   web app sets `no-referrer` for every page; there is no CORS for these paths.
4. **Read.** The client checks the ciphertext according to F-15 and the content against its schema. If
   the link asks for a passphrase, the fetched ciphertext stays in memory; a wrong
   passphrase costs no further fetch. Secret fields are shown as dots until they are revealed.
5. **Revoke and audit.** `GET /api/links` shows the creator their valid links (without
   the address), `DELETE /api/links/:id` deletes one of them, only their own. Creating, every
   successful fetch and every revocation are in the audit log ([P-20](#p-20-audit-log)) as
   `link-created`, `link-opened`, `link-revoked` with the creator and the public ID, never with
   fetch ID, secret or content.

The server sees the ciphertext, its approximate length (to 256 bytes), expiry, number of fetches,
who created the link and when it was fetched, and from where. It never sees the secret,
the passphrase or the content.

Residual risk, honestly: **Only an honest server enforces expiry and number of fetches**, as with
Bitwarden Send and every service of this kind. A malicious server can deliver the ciphertext more often and
for longer, withhold it or give a fetch a different ciphertext; it cannot open
it, and the recipient recognizes a foreign or altered ciphertext by the tag
(`apps/server/src/adversary/link-attacks.test.ts`). Whoever has the whole link reads the content
as long as the server delivers it; only the passphrase sent by a second channel helps against that. A
device that has opened the page keeps what it displayed. There is no company policy for
one-time links (such as switching them off) yet.

**Defends against:** E-20.

### P-19 Import and export { #p-19-import-und-export }

The import reads the file only in the client and encrypts every entry according to
[P-09](#p-09-eintrage-speichern-und-lesen).

Only owners and admins of the company may export (K-504), one vault or all that their device
opens. The sequence:

1. The client checks its own role by the certificate that the pinned root key confirms;
   whoever is not an owner or admin is not offered an export.
2. It signs the audit event `export` ([P-20](#p-20-audit-log)) with the subject
   `format/scope/export ID`, for example `kdbx/vault:<vault ID>/<16 random bytes>` or
   `kennwort-json/all/…`, and sends it with `POST /api/audit`. The server accepts it only from
   owners and admins, only with a subject of this form and only for a vault of their own
   company (`apps/server/src/audit/export-access.ts`).
3. Only once the server has accepted the event does the client write the file, on the
   device: Kennwort's own encrypted export ([F-13](#f-13-verschlusselter-export-v1), with files
   [F-18](#f-18-verschlusselter-export-mit-dateien-v1)), KDBX 4
   (Argon2id with 64 MiB and three passes, ChaCha20 for content and inner stream, without
   compression, with the same building blocks from `packages/crypto/src/kdbx.ts` as the reader) or CSV in
   Bitwarden's columns, unencrypted and only after a warning.
4. The file goes straight into the download as a blob, the client revokes the address at once and
   overwrites the bytes with zeros. Nothing goes to the server except the event.

With files, the client loads and checks them one after the other between steps 2 and 3. One that is missing or
does not open is named on the page and left out; if the server cannot be reached, the person cancels, leaves the page or
the app locks, there is no export at all. The automatic lock ([P-03](#p-03-entsperren)) is not put off for it; the page
says when it comes, and after unlocking what it ended, for which only two numbers and the account ID stay in memory. The event does not say whether files came along. The import seals each
file anew for its new entry and uploads it as in [P-29](#p-29-anhange), with that path's checks of name, type and size; the
entry is written only after its files are up (the first ten, the rest right after), and when it is not written they are taken back.

KDBX holds its files in plaintext inside the encrypted database, which is made in one piece. All files are therefore in
memory at once, at most 48 MiB (`KDBX_EXPORT_LIMITS`), and are overwritten when the export ends, however it ends.

Files of other managers' exports (#195, `packages/core/src/import/files.ts`) take the same path. Everything about them is
untrusted: name, size, number, and which entry they belong to.

- A parser gives an entry only a name for each file, never an attachment reference, so no export can plant an ID or a key.
- Limits count per entry that names a file, so one file named a thousand times counts a thousand times: 25 MiB per file,
  10,000 files and 1 GiB per import. A ZIP is read from the disk in pieces; each file is unpacked alone, against its stated
  length, the ratio limit and its CRC-32, and its plaintext is overwritten once it is sealed.
- Names from a ZIP are only looked up, never used as a path, and are shown without control characters.
- A file is attached only where the export names the entry for certain. Otherwise it is listed and left out: guessing could
  put a file in front of people who may not see it.
- KDBX (at most 64 MiB unpacked) and KeePass XML are in memory as a whole; the unpacked KDBX payload is overwritten when the import ends or
  the page is left. Strings and the Base64 of an XML file cannot be overwritten in JavaScript.

Residual risk: What a device can decrypt, a modified client can also write down without an
event; the server's check holds the honest client to the log, not one that
bypasses it. Against a server that accepts an event and later conceals it, the hash chain
with the remembered head helps (P-20). An export file is as secure as its passphrase; the CSV file
is not secure at all, the app warns and requires a confirmation.

The parsers (`packages/core/src/import/`, K-502) are pure functions without network, storage or
logs: file in, entries out, errors as values. Broken or malicious files neither crash
nor hang them (one pass without recursion, no XML with a document type, so no
entities that grow); fuzzing with fast-check checks this. They recognize encrypted exports of other programs
and do not read them, except KeePass's KDBX 4 with the master password and Bitwarden's
password-protected JSON with the export password (below). For KDBX: The building blocks (Argon2d/id,
AES-KDF, AES-256-CBC, ChaCha20, Salsa20, HMAC-SHA-256) are in `packages/crypto/src/kdbx.ts` on
`@noble` with test vectors, the framing in `packages/core`. Header checksum, header HMAC and every
HMAC block are checked before decryption; the cost of the key derivation (Argon2 up to
1 GiB, 100 passes, 8 GiB of work, 256 lanes; AES-KDF up to 100 million rounds) and the unpacked size
(64 MiB) have limits, so that a malicious file does not paralyze the device.

The client reads Bitwarden's password-protected JSON (K-502 part 4) according to Bitwarden's own code
(`bitwarden/clients`: `base-vault-export.service.ts`, `bitwarden-password-protected-importer.ts`;
`bitwarden/sdk-internal`: `kdf.rs`, `utils.rs`, `encrypted_json.rs`):

    material = PBKDF2-SHA256(password, salt, n, 32)                    (kdfType 0)
             | Argon2id(password, SHA-256(salt), t, m · 1024 KiB, p, 32) (kdfType 1)
    enc, mac = HKDF-Expand-SHA256(material, "enc", 32), HKDF-Expand-SHA256(material, "mac", 32)
    EncString = "2." iv "|" ct "|" HMAC-SHA256(mac, iv ‖ ct)          (ct = AES-256-CBC, PKCS#7)

The salt is the file's Base64 text as UTF-8, not its bytes. The building blocks are in
`packages/crypto/src/bitwarden.ts` on `@noble`, with Bitwarden's own test vectors and some
from an independent generator; the framing in `packages/core/src/import/bitwarden-protected.ts`.
The order: first the KDF parameters against the limits, then the key, then the HMAC of the
check value `encKeyValidation_DO_NOT_EDIT` (if it does not match: `wrong-password`), then the HMAC of the
content (if it does not match: `damaged`), both in constant time, and only after that AES; the PKCS#7 thus
sees only authentic data and is no use as an oracle. Only EncStrings of type 2 count, type 0 without
an HMAC ends as `unsupported` (E-17). The limits are the ranges that Bitwarden itself imports
(`password-protected-kdf-config.ts`, `kdf-config.ts`), `BITWARDEN_LIMITS`: PBKDF2 with 5,000 to
2,000,000 iterations, Argon2id with 2 to 10 passes, 16 to 1,024 MiB and 1 to 16 threads.
Below that, no Bitwarden writes a file (`unsupported`), above it, it ends before anything is
computed (`too-costly`); in the worst case (Argon2id with 1 GiB and ten passes) the
device computes for about a minute and a half, a quarter more than the upper limit for KDBX, and a phone with
little memory can fail at it.
The account-restricted export, encrypted with the key of the Bitwarden account, can be opened only by
that account: It ends as `account-encrypted` with the request for a password-protected
export. An export is as secure as its export password; Kennwort reads it, but does not protect
it.

**Defends against:** E-17, E-18, E-21, E-23.

### P-20 Audit log { #p-20-audit-log }

Every event is a link in a hash chain (`hash = SHA-512/256(enc("kennwort/audit/v1",
previous-hash, event))`); events that a client triggers (export, recovery,
key change, access in an emergency) are signed by it. Clients remember the last head, the
export for auditors contains the chain, and the check finds every altered, missing or
inserted line.

An event is `enc("kennwort/audit-event/v1", company, seq, time, actor, action, subject, signature)`; the
chain starts at 32 zero bytes and has its own numbers per company, from 0. The server itself writes:
sign-in (every new session), the lockout of an origin after a series of failed sign-ins
(`sign-in-locked`; `actor` is the account, `subject` the way: `passphrase`, `recovery` or `delete`),
invitation created and accepted, vault created and deleted (`vault-deleted`, when it stores the
signed `delete` of a manager, P-06), a changed passphrase
(`passphrase-changed`, [P-03](#p-03-entsperren)) and the steps of emergency access (P-14). A
client signs `sign("audit", company, actor, action, subject)` with its
Ed25519 key (actions: `export`, `recovery`, `key-rotation`, `emergency-access`, since
K-307 part e `account-rekey` and `audit-export`); after a renewal of the keys (P-12) `verifyAudit` checks an
action against every key that the account had (the audit log page also checks their order, below); `subject` is an ID that it chooses once, the same action with the same ID
twice counts as replayed. For an export, `subject` also names format and scope
(`format/scope/export ID`, P-19, `packages/core/src/audit/export-subject.ts`), so the signature
covers who exported what; the time comes from the server. The export of the audit log itself is `audit-export` with
`format/rows/export ID` (`packages/core/src/audit/audit-export-subject.ts`); like `export`, the server accepts it
only from owners and admins.

Text is in every line well-formed and already in NFC, otherwise the line counts as faulty: This way
the same words have only one form, and a replayed action cannot be hidden behind a different
spelling.

The check (`verifyAudit`) reports the first line at which something is wrong: other company, gap in
the numbers, wrong predecessor, altered content, missing or wrong signature, replayed
action. Because the server knows no secret, it could recompute the whole chain; against that
the head that a client has remembered helps: If the chain is shorter, it has been truncated; if there is a
different hash in its place, it has been rewritten.

`GET /api/audit` gives owners and admins their company's chain as an export for auditors, in pages
of at most 500 events: `?from=<sequence number>` names the start, `?limit=` a smaller
page, and `next` in the answer the sequence number of the next page (`null` after the last one).
`?before=end` instead gives the newest page, `?before=<sequence number>` the one before it, and `previous`
names the sequence number for the next older one (`null` at the start of the chain). Whoever checks the chain forwards
reads all pages and checks them in one piece. `POST /api/audit` accepts a signed
action of a client, at most 1,000 per account in 24 hours (after that `429`).

**The “Audit log” page** (#184) reads backwards and checks every page by itself and at the seam to the
next newer one (`packages/core/src/audit/stretch.ts`): A line that the server leaves out in the middle of a page
or exactly between two is a gap; if it stops before number 0, the start is missing.
Filtering happens only on the device, over the checked lines; there is no filter on the server, because
a line that it leaves out would then look like one that does not match. Length and last hash are
afterwards in the account state (`auditSeen`), and next time the page loads at least up to there: A
truncated or recomputed log stands out on every device that knows this head. This comparison
(`compareSeen`) runs separately from the chain: If the log deviates from the remembered head, the page loads and checks
it all the same down to number 0 and reports both, also in the JSON export (`problem` for the chain,
`seenBefore` for the comparison). A restored backup thus does not mask an altered line. If two
devices see different hashes at the same length, the merge remembers a hash of zeros, which
no log has. Not even a longer head replaces it: The page reports a detected fork until
a person accepts a new head.

On its own, a head gets into the account state only if the check found nothing and the log
continues the head that the account has at that moment: Before every save the device fetches the
account state from the server and compares the log with the head in it (`headToKeep` in
`apps/web/src/audit/audit-remember.ts`), even if it has nothing new to remember itself. Another device
may have seen more in the meantime. If the log does not continue that device's head, the device does not replace it,
loads the log anew up to there and reports what then does not match. It checks the same before the file of an
export; if the log cannot be loaded once more in the process, there is no file. After that, the device also keeps
another device's head itself. Not defended against: The server delivers an older
account state to the device (its freshness proves nothing, [P-03](#p-03-entsperren)) or none at all. Then it learns
nothing of the newer head, and only a device that has already remembered it notices the contradiction. If
the server shows that device the forked log, it reports the fork and marks it in the account state. The other
devices report it as soon as they get this account state; the server can refuse or
withhold that too. If a person has meanwhile accepted a new head on another device, the device
adopts that one instead of continuing to warn. If it had already adopted the longer, forked head before
the opening (for example when unlocking), it lacks the log to
compare with, and the longer one wins.

**Accepting a new head:** After a restored backup, the log never matches the remembered head again. Whether
it was a backup or an attack is known only to whoever runs the server. If the chain itself is loaded down to
number 0 and intact, the page therefore offers to replace the head, after a dialog that
says what may be missing or replaced, and has the person ask about the backup first. For this, `auditSeen` carries
the counter `accepted`: When merging, the higher one wins, on a tie a fork, then the
longer head. So a device with the old, longer head does not undo the decision, and
after that a log truncated again stands out again. If another device has meanwhile saved a different
head, the device accepts nothing and shows that one first. If two devices accept different
logs at the same time, that is again a fork as soon as both are equally long; otherwise the longer one wins. The
acceptance applies to one account. Whoever confirms it after an attack loses the report about it.

**Signatures that match no known key** (`packages/core/src/audit/evidence.ts`):
A device knows only keys with a certificate under a confirmed root key. An honest log
also contains others: Whoever renews their keys twice before anyone confirms them has signed with the
middle one, for which there is never a certificate. If a key can be proven, it
counts: Whoever joined only after a change of the root key recognizes the old one by the fact that the
confirmed new one co-signed the change (F-14, `earlier-roots.ts`), and so also checks
certificates from before it. This applies only to the audit log, not to roles, names or vaults. For everything
else: Keys only ever move forward. A signature that does not match is **wrong** and remains an
alarm if

- the log has, up to this line, already reached a time at which the account's current key
  was confirmed (plus 5 minutes for the clocks); the latest time up to there counts, so a
  backdated line at the end does not escape this;
- before it there is a line of the account with the current key; or
- the account's nearest checked lines before and after it carry the same key.

Otherwise it **cannot be checked**: The line carries a badge, the check states the number and does not turn
green, the JSON lists the numbers under `unchecked` and says `whole: false`. If older or newer
pages are added, the device decides anew.

*Limit:* Whoever recomputes the chain can put a forged action in a place before the current
certificate or withhold the certificate. Then it stands there as “Signature cannot be checked”, never as
checked; if the account had already seen the log, the head stands out as well.

**Signatures with a replaced key** (`packages/core/src/audit/replaced-key.ts`): Whoever renews their keys
because the kit is in the wrong hands ([P-12](#p-12-recovery-kit)) wants the old ones to sign nothing
any more. The page orders an account's keys by their newest certificates, because each one after a renewal
is issued later than those before it; a key confirmed under the current company root comes last. For someone
who left only the dates count, because which key was their last one is the server's word. A signature with a replaced key is **wrong** if

- a line of the account with a later key already stands before it, whatever the times say; or
- the log has, up to this line, reached the time of the next certificate (plus 5 minutes) and fewer
  `member-certified` for the account follow than it has later keys.

Real actions from before the renewal stay checked. An honest server accepts none with the old key
afterwards: the renewal ends every other session and every old way to sign in within the same
transaction, no device has a queue for signed actions, and `POST /api/audit` accepts only
signatures with the key that the account has right now (otherwise `bad-signature`, `403`). This also
applies to what the renewing device itself signed shortly before and what arrives only afterwards, and
to a key that was replaced before anyone confirmed it.

The time in the certificate comes from the clock of the owner or admin who issues it. If that clock is slow,
the time lies before real actions with the old key; but then their confirmation still follows in the log, and
there is no alarm if it is loaded.

If the server withholds the certificate of a key that was valid between two others, the
signature with it matches no known key. A line of the same account with a replaced key
after it therefore also counts as **cannot be checked**, not as checked. The exception is a key that was
confirmed only after the unknown line (by more than 5 minutes, after the latest time in the log up to
there): Then the unknown one was its predecessor, for example because someone renewed twice before an admin
confirmed. This counts only once the log is loaded back to the first event; before that the page may also
mark real lines as “cannot be checked”, and likewise if the admin's clock was slow.

*Limits:* Whoever has the old key and controls the server can still put an action in a place before
the renewal by recomputing the chain; only accounts that already knew the log notice this.
If they also withhold every line with the new key, including `account-rekey`, they can make up a
confirmation after the forged action; then it counts as checked. Between the renewal and the new certificate
no other device knows the new key, and the alarm comes only with the certificate. If an account has
renewed twice and the server withholds the certificate and every line of the middle key, a
forgery with the first one counts as checked up to the certificate of the third: Nothing then shows that the
middle one existed. The same applies if the admin's clock was so far ahead when confirming the first key, or
the server wrote such early times into the log from the start, that the middle one seems to lie before it.

If the server leaves out a certificate that it showed before, the key no longer counts as a later one. Lines
that it signed then “cannot be checked”, and neither can those with an older key after them; but if the server
withholds those lines too, a forgery with the older key counts as checked. As with every alarm of this page, a server that
then delivers a clean log makes it disappear when the page is opened again, when the log is loaded anew
because another device has seen more, or when it refuses the pages after the problem during an export.
Against a shortened or rewritten log that this account has already seen, the remembered head helps.

Whoever left keeps a replaced company root (P-07) and can date certificates under it back, up to its replacement.
A member's key confirmed under the current root still comes last. But between several older keys they can change the order: with the server they then make
a forgery with the oldest key count as checked before the first line with today's key, or make the page warn wrongly.

The page can also warn wrongly in two rare cases, both only if the admin's clock was slow by more than 5 minutes
when confirming, or the server's clock was ahead by as much. The admin confirms new keys while the page is loading or open, and the confirmation is still
missing in the loaded lines: then it helps to open the audit log again. Or someone renewed twice before
the confirmation, and an action with the middle key stands after the time of the certificate: it looks like a
signature with a foreign key, and this alarm stays. In both cases, ask the person the line is said to come from.

Before the file of an export, the
device looks for its `audit-export` in the newly loaded log, with the members as of now, in case someone has just renewed
their keys. If the account is locked in the meantime, no file is made here, as with the export of
entries. If the server only confirms it without recording it, there is
no file.

**What the chain does not prove:** Lines without a signature are written by the server itself; it can
leave out an event from the start, make one up or record it with a wrong time. It can withhold new events
from every device that does not know the head with them, even if another device of the
account has seen them (older account state, see above), and show two accounts different logs:
The accounts do not compare their heads with each other. The page says this under “What the check does not
prove”.

Implemented in `packages/core/src/audit/` (chain, signature, check in one piece and in pages, files;
mutation tests with a threshold of 100%), `apps/web/src/audit/` (the page) and `apps/server/src/audit/` (table `audit_events`, routes).

**Defends against:** E-23.

### P-21 Sync { #p-21-sync }

For each entry, the server stores the ciphertexts with a version; clients load changes by SSE and
write with the version they started from. The client resolves conflicts: Both states are
kept, fields are merged, and in a contradiction neither wins silently. A
change is saved at once or not at all: if the server does not take it, the app says so, and nothing
waits on the device to go out later (`packages/client/src/entries/write-now.ts`). Every answer of the server is checked according to
[P-06](#p-06-mitgliedschafts-log) and [P-09](#p-09-eintrage-speichern-und-lesen) before it
changes the local state.

The server gives entries, their versions and the live stream only to accounts that, according to the
stored membership log, are currently members of the vault; it accepts new versions only from
members with the role “edit” or “manage”. Otherwise colleagues without access could
see how many entries a vault has and when they change, or block the next real change with versions that every
client discards. An open live stream checks the
membership anew before every message and every ping and ends as soon as someone has been removed or
their time has expired. A sender decides how long the body of a request takes. So every route that takes one
checks the session, the exit from the company and the role again once the body is there, in the same step
as it writes; the check before it only spares the server bodies it would refuse anyway
(`apps/server/src/tenancy/after-body.ts`). The stand-in (`packages/core/src/standin/`) gets the body whole; it checks the same memberships and accepts
log entries like the server: It runs `verifyLog` with the root key, the certificates and the
clock of the company that it is given, accepts the genesis only from the account that created the vault,
after that requires a manager by its clock, accepts a
key change only with the new key for exactly the members, and versions only in the
current epoch (P-11); the shared contract (`sync/test/contract.ts`) keeps both
the same.

Merging means three-way against the state from which the change started; for a form, that is the state it opened
with, not one the device fetched since. If a form's save got no answer, the next one starts from that
save, provided the server has the very record this device sent (told by its signature), also
below a later version. Another change to the same entry on its way at that moment is a save of its
own: if it fails, it does not go out with the form's. What only one side
changed applies; if both changed the same field differently, the value that is already
on the server stays, and one's own goes into the entry's earlier values. If one's own side also
changed the field's name or type, one's own field stays next to it as a separate field;
title and type of one's own side go into the earlier values. Tags of both sides stay; what
one side removed is removed. So nothing is lost in the sync. The earlier values are
cut to the ten newest per field only by a later change on a device, never by the sync
itself.

If an answer of the server lacks an entry that the device knows, the client reports this as a
hidden entry (E-15), and a version older than the known one as a rolled-back state (E-13); deletion happens only through a signed tombstone ([P-09](#p-09-eintrage-speichern-und-lesen)). What the client
rejects, a sync collects across all fetches, including those after a conflict.

Over HTTP (all routes need a session and see only vaults of the account's own company):

| Route | Purpose |
| --- | --- |
| `POST /api/vaults` | create a vault; the client chooses the ID, an ID that is taken is taken (409) |
| `GET /api/vaults/:id/records` | the newest version of every entry |
| `GET /api/vaults/:id/entries/:entry/versions` | all versions of an entry, for members of the vault only; each with `storedAt`, the server's time of storing it in milliseconds, which is no part of the signed record, so no client decides by it, and an older client ignores it (the history of an entry, [P-09](#p-09-eintrage-speichern-und-lesen)) |
| `GET /api/vaults/:id/ages` | for every entry, how many seconds ago its newest version came, by the server's clock ([P-09](#p-09-eintrage-speichern-und-lesen)) |
| `PUT /api/vaults/:id/records` | only as the next version; otherwise 409 with the current state; over a tombstone only a tombstone, otherwise 409 `deleted` |
| `GET /api/vaults/:id/events` | SSE: `ready`, then for each new version `record` with entry and version |
| `POST /api/vaults/:id/entries/:entry/attachments` | announce a file with ID and padded length ([P-29](#p-29-anhange)); the answer names the chunk that comes `next` |
| `PUT …/attachments/:file/chunks/:number` | store the next chunk of one's own upload, exactly as long as it must be |
| `DELETE …/attachments/:file` | cancel one's own upload; `409` once a version has named the file |
| `GET …/attachments/:file/chunks/:number` | one chunk of a file an entry has named |
| `GET /api/shared/:id/:entry/attachments/:file/chunks/:number` | the same through a valid share, only for files the newest version names, or all of the entry's after a version by an old client ([P-29](#p-29-anhange)) |

With a tombstone ([P-09](#p-09-eintrage-speichern-und-lesen)) the server deletes all earlier
versions of the entry and its shares ([P-10](#p-10-einzelnen-eintrag-teilen)); the tombstone
itself stays, so that every device sees it. It does not accept a share for a deleted
entry. The same rule applies in the stand-in server; the contract (`sync/test/trash-contract.ts`) keeps
both the same.

The server also reports every new version on the account's stream
([P-24](#p-24-mitteilungen-und-web-push)) to the members of the vault, as `vault` with the
vault ID: An open app thus holds one stream for all vaults instead of one per vault, fetches the
named vault and checks it as on every fetch. If the stream comes back after an interruption,
it fetches all of them.

The server checks only what it can check without a key: the company, membership and role according to
the stored log, the epoch, the next version number, that the author of an entry is the
signed-in person, that only a tombstone follows a tombstone, and at most 1 MiB per
entry (the request as it is transmitted, so the encrypted content about 780 KB; above that
`413`). Every field of bytes is limited, without a length of its own to 1 MiB, and no request to
any route is larger than 2 MiB. Because it deletes on a tombstone, it also checks the signature
on it, with the public key that it holds for the author's account (403 otherwise): A
session alone, such as a stolen token without the account's keys, deletes nothing. The same holds for a
version that names the entry's files ([P-29](#p-29-anhange)), because the server later deletes those it leaves out. The
signature of every other version is still checked only by the clients. What a company and an account may
store has upper limits ([Limits](verwaltung.md#grenzen)): vaults per company and per account, versions
per entry, the storage of all the company's entries, the size of an attached file and the storage of all of them. Above an upper limit the server answers with
`403` and `{"error": "limit", "limit": …}` (`vaults`, `account-vaults`, `versions`, `storage`; for files
`attachment-size`, `attachments`, `open-attachments`); the
client does not save the change and tells the person the limit. Security comes before
quota: The first version of an entry in a newer epoch, that is, the rewriting after
a key change (P-11), is accepted by the server beyond both limits, once per entry and
epoch, and counted. Otherwise an entry would stay readable with the key that a
departed person still holds. Because a manager can start any number of epochs, the
exception has a ceiling: twice the company's storage limit, above that `storage` as usual. These limits
do not block the permanent deletion of an existing entry (tombstone) either, because
earlier versions go away with it and space is freed. An event says only that there is something new;
the client fetches the entry and checks it like any other. A test reads the database and finds
no plaintext.

Implemented in `packages/core/src/sync/` (Zod schemas for entries, log entries and certificates,
queue, merging, stand-in server in memory, HTTP and SSE), with a mutation test threshold of
100%, and `apps/server/src/sync/` (tables `vaults` and `entry_records`, routes, live events).

A **stand-in server** (`packages/core/src/standin/`) offers the same sync API as a `fetch` that
holds everything in memory, live events included; with it, client tests run without a server, and
later the demo (K-706). A contract test suite (`sync/test/contract.ts`) runs against the stand-in
and against the real server, with status and answer of every request; if one deviates, it
fails. Since then the server also answers unknown routes with JSON.

**Defends against:** E-13, E-15.

### P-22 Offline copy { #p-22-offline-kopie }

The web app also unlocks and reads without a server (K-308 part b). For this, every device keeps a copy
in IndexedDB (database `kennwort-offline`), and only of what is encrypted anyway or what the
server has in any case:

| Key in the copy | Content | Written |
| --- | --- | --- |
| `account` | account ID to which the copy belongs | when an account is opened |
| `keys` | account salt, AK wrapped under passphrase and Recovery Key, key block, account state (all F-01 under AK or the unlock keys) | after every unlock with the server, after a new passphrase on this device and as soon as an open device learns of one on another ([P-03](#p-03-entsperren)); only if the account state opens with this AK |
| `state` | the account state as this device last knew it (F-01 under AK, purpose `account-state`, with counter) | after unlocking, after every write of the account state, and when a write that remembers newly seen certificates fails ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)) |
| `read:<path>` | the server's answers for the vault list, log and wrapped vault keys per vault, company with its signed name, members (the name only in the signed certificate) and shares | on every 200 answer to these fetches |
| `records:<vault>` | for each entry the record with the highest version that passed the check according to P-09, encrypted as the server sends it; an empty list if the server answered without entries, so that offline an empty vault differs from one that never answered (the server knows both, and the vault's ID is in `read:<path>` anyway) | after every fetch and write |
| `synced` | when the vault list last came from the server | with the vault list |

Never in the copy: passphrase, Secret Key (it is in `localStorage` as before, project plan,
decisions), AK, private keys, vault or entry keys and plaintext of an entry.
Readable in it are the signed names of company and members: Without them the signatures
of policy and certificates would no longer match. A name that the server sends along unsigned is left out by the
device. A Playwright test searches the copy for title, username,
password and website of an entry, the vault name, passphrase, Secret Key and Recovery Key.

Sequence:

1. **Unlocking with the server**: as in [P-03](#p-03-entsperren). After that the device merges the server's account
   state with its own from `state` (`mergeStates`, the higher head wins) and
   saves `keys` and `state`. If the two contradict each other (different root key, different bundle,
   different hash at the same place of a log), the device keeps its own state; what then does not
   match it is rejected by the checks of the vaults. The same applies when unlocking with the Recovery Key
   ([P-12](#p-12-recovery-kit)). What it puts into `state`, when unlocking as after every write
   of the account state, it merges with what is already there, under the higher counter, one tab
   after the other (Web Locks): A save that ends only after a newer one, or another
   tab to which the server still delivers the older state, takes nothing back.
2. **Unlocking without the server**: If the sign-in gets no answer at all (not: a refusal), the device
   derives from passphrase and Secret Key as in F-05, opens AK from `keys`, the key block
   and the account state from `state`. A wrong passphrase fails at the AAD as it does online.
   If `state` names the wrapped AK from `keys` as replaced ([P-03](#p-03-entsperren)), it does
   not open either, and the device reports a wrong passphrase.
   From the same derivation it keeps the login key ([P-02](#p-02-anmelden)) in memory, never
   the passphrase; when locking, it overwrites it like AK. Until then there is no token.
3. **Reading without the server**: The app loads the vaults from `read:<path>` and checks them exactly like the
   server's answers (`verifyLog` against the account state, commitment to the vault key,
   certificates against the pinned root key). It fetches the entries from `records:<vault>`
   and checks every record according to P-09. To the client, the copy is only one more server that it
   does not trust.
4. **Read only**: As long as the server does not answer, the app shows “Offline – read only” with the
   time of the last sync and offers neither creating, editing, deleting, favorite nor sharing. The web app
   does not build a queue for changes without the server.
5. **Online again**: As soon as the browser reports a connection, and otherwise every 30 seconds, the
   app tries the server. If it was unlocked without the server, it signs in with the login key
   (`signInWithLoginKey`), merges the server's account state with its own and overwrites
   the login key. Then it loads all vaults anew, with all checks.

**Rollback**: An old copy does not help a malicious server to set the device back.
The account state in `state` is sealed under AK, the server can neither read nor forge it,
and it goes into every account state that the server delivers: A shorter log or a different hash
at a known place remains an attack (E-07), even if the server delivers an older account
state. A vault that the device opens anew takes its entries first from `records:<vault>`
and then from the server: It reports a version older than the stored one as rolled back (E-13),
a missing entry as hidden (E-15). Only what passes the check according to
P-09 gets into `records:<vault>`, and for each entry only a higher version in no older epoch
([P-11](#p-11-austritt-und-schlusselwechsel)); so a forged record cannot replace
what the device checks against, and a version that a member kept away from the rotation wrote under the
old key does not displace the newly encrypted one. The check uses the key of the record's epoch:
After a key change ([P-11](#p-11-austritt-und-schlusselwechsel)), even a
version that is not yet newly encrypted stays in the copy and readable offline, and the
vault keys of all epochs come from `read:<path>` as they do online. This check waits until no
fetched vault is being checked for the screen any more, but not for a vault that has not answered,
and runs in portions like the fetch itself; before writing, the client looks whether another tab
has kept something meanwhile, and if so starts from that.

**Another device saw a newer certificate** ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)): An open
device learns of it with the next account state it writes, also with a new passphrase, and fetches the member
list for its copy anew (`apps/web/src/session/state-changes.ts`). Otherwise the copy would still hold
the earlier certificate, which the account state refuses, and without the server every vault whose log
names that member would stay shut.

**One account only**: Everything written into the copy, and every read served from it, belongs to the account
for which it began. If another one has been opened since, in this tab or another, it is dropped. The store
checks the account in the same IndexedDB transaction as it writes.

**Keys renewed** ([P-12](#p-12-recovery-kit)): The device that renews deletes the copy and
creates `keys` and `state` anew under the new keys; what the old keys opened is
no longer on it after that.

**Locking and signing out**: Locking leaves the copy in place – it is encrypted and exactly what
unlocking without the server needs. “Sign out this device” deletes it entirely, as does opening
another account on the device. Without IndexedDB (some private windows) the device keeps no copy and
needs the server as before.

Residual risk:

- Whoever has the device has the copy and the Secret Key; they still have to guess the passphrase, and that
  offline, without the server's lockout after five failed attempts (P-02). Argon2id (F-05) slows them down. This is
  the same as with 1Password and Bitwarden, which also keep their data encrypted on the device.
- What the copy shows is the state of the last sync: An entry that someone has changed
  since, or an access that a manager has revoked since, is still readable in the old version on this device until the
  next sync. In any case, only with a
  key change does revoking protect against what someone already had (P-11).
- If the connection drops before the member list has been fetched for a newer certificate (above), the vaults
  whose log names that member stay shut until the server answers again.
- If this device is signed out from another one, this deletes the copy only when this device itself
  is signed out; it stays encrypted.
- If the passphrase was changed on another device, the login key from the
  old copy no longer matches: The app stays offline until one locks and unlocks with the new
  passphrase. After the first refusal it overwrites the login key and does not try
  again, otherwise its attempts every 30 seconds would use up this device's five failed attempts
  (P-02) and write the person a notification.

Implemented in `apps/web/src/offline/` (copy in IndexedDB, `fetch` with the copy behind it, notice,
retry), `apps/web/src/session/offline-unlock.ts`, `packages/client/src/entries/entry-store.ts`
(shared by web app and extension; only the web app passes the copy in, the extension has none)
and `packages/core/src/auth/sign-in.ts` (`signInWithLoginKey`, “unreachable” for no answer).

**Defends against:** E-07, E-13, E-15.

### P-23 Security overview and breach check { #p-23-sicherheits-ubersicht-und-datenleck-prufung }

The “Security” page (K-603) shows weak, reused and breached passwords, the
entries marked for change (P-11) and the entries that expire in at most 30 days
(P-09, expiry date), plus a monthly report for owners and admins.
The device computes weak, reused and soon expiring as under “To change” from the decrypted entries in
memory (`apps/web/src/entries/to-change.ts`); nothing goes out for this. What is checked are the
passwords of the account's own vaults, not the entries shared with the account. The order of the list
(`itemsToChange` in `apps/web/src/security/overview.ts`), its filter and its numbers exist only in memory while
the page is open.

**Breach check** by the k-anonymity method of Pwned Passwords
(haveibeenpwned.com/API/v3, “Searching by range”):

```text
h       = SHA-1(UTF-8(password, as stored))             40 hex characters, upper case
prefix  = h[0..5)                                       goes out
suffix  = h[5..40)                                      stays on the device
request = GET /api/pwned/<prefix>                       to the company's own Kennwort server
server  = GET <KENNWORT_PWNED_URL><prefix>, Add-Padding: true
answer  = { range: "SUFFIX:COUNT\r\n…" }                padding lines with COUNT 0
match   = line with suffix and COUNT > 0
```

1. **Off until the person switches it on.** The choice is stored as `leakCheck: { on, at }` in the
   account state, sealed under AK (key hierarchy); between devices the later choice applies,
   at the same time “off”. A new choice carries the current time, but at least one millisecond
   after the previous one (`nextChoice`): Even if the clock of the device that switched it on was ahead,
   the later “off” applies on all devices. Per person instead of per company, because a company setting in the signed
   policy (F-07) would need a new format, and an unsigned one could be switched on by the server
   to collect prefixes that it should never see. As long as it is off, no request goes out
   (`createLeakCheck` returns `off` without asking; test in `packages/core` and Playwright).
   Before every batch the check asks again whether it is still on: If it is switched off in the middle of a run,
   no further prefix goes out.
2. **Only five hex characters.** The device sends one request per distinct prefix, sorted and
   at most four at a time: The order does not reveal to which entry a prefix belongs. The
   server accepts only exactly five upper-case hex characters (`isRangePrefix`); it answers everything else with
   400 without asking the service.
3. **Through your own server.** The browser talks only to its Kennwort server; the web app's
   CSP needs no foreign host for `connect-src`, and Have I Been Pwned sees the address
   of the server instead of the person's (decisions in the project plan). The server asks with
   `Add-Padding: true`, so that every answer is about the same size, and passes the answer on unchanged including
   the padding if it can be read as a range (`parseRange`), otherwise 502;
   it reads at most 1 MiB and aborts a longer answer instead of collecting it in memory.
   It keeps it for an hour in memory (at most 10,000), never on disk, and writes the
   path to the log as `/api/pwned/:prefix`. It accepts 1200 requests in ten minutes per account.
   With `KENNWORT_PWNED_URL` the operator enters a mirror, with `off` they switch the
   check off for everyone (404).
4. **Comparison on the device.** The device reads the range once more itself, leaves out lines with
   count 0 and compares the suffixes; it keeps the ranges per prefix in memory until the
   account locks.

**Monthly report**: Owners and admins (according to their certificate, as for the export) see it as long as
the month in `reportSeen` (account state, `YYYY-MM` in UTC) is older than the current one. It counts, per
vault, entries, weak, reused, breached and marked ones, without titles: Titles can themselves be
confidential and are in the list above it for whoever acts. “Mark as read” writes the
month to the account state. It will be delivered by push or mail with K-602.

What the prefix reveals: Five hex characters divide all SHA-1 hashes into 16⁵ = 2²⁰ ≈ 1 million
ranges; about 800 to 1000 breached passwords and countless unknown ones belong to each. A prefix alone names no password. But whoever already suspects a password can use
the prefix to check whether the guess could be right (one in a million slips through).

Residual risk:

- The Kennwort server and the service see which prefixes are queried, the server also from
  which account and when. If an account queries a new prefix directly after saving an entry,
  the server can link prefix and entry ID by time; even so, a prefix remains
  one of a million ranges.
- A malicious server can conceal matches or make them up. If concealed, the warning is missing,
  as without the check; if made up, someone changes a password that was not breached. The server learns
  nothing about the passwords in the process. Against the service itself, only a mirror of your own protects.
- As with every password in memory (P-03): Malware on the unlocked device is outside the
  model.

Implemented in `packages/crypto/src/pwned.ts` (SHA-1, prefix and suffix; test vectors from FIPS 180-4
and `node:crypto`), `packages/core/src/leaks/` (reading the range, check with memory, mutation tests
with a threshold of 100%), `packages/core/src/account/security-prefs.ts` (choice and month in the account state),
`apps/server/src/pwned/` (forwarding, limit, memory) and `apps/web/src/security/` (page,
list, report, “Change now” through `packages/client/src/entries/change-password.ts`).

**Defends against:** E-14.

### P-24 Notifications and web push { #p-24-mitteilungen-und-web-push }

Kennwort lets a person know when there is something for them to do (K-602): in the app always, if wanted
also as a push to their devices. The server writes a notification only from events that it
processes anyway, and only with what it knows anyway:

| Kind | Who gets it | Subject | Triggered by |
| --- | --- | --- | --- |
| `access-requested` | the managers of the vault (stored log), only for a new request, not for every repetition | vault ID | whoever requests |
| `vault-added` | whoever was added (entry `add` in the log) | vault ID | the manager |
| `vault-renamed`, `vault-deleted` | the other members of the vault (entry `rename` or `delete` in the log) | vault ID | the manager |
| `share-received` | whoever an entry was shared with for the first time | entry ID | whoever shares |
| `invitation-accepted` | whoever created the invitation | invitation ID | the new account |
| `member-renewed` | owners and admins (they confirm the new keys) | account ID | the account |
| `root-changed` | all accounts of the company (they confirm the change, P-07) | – | the owner |
| `emergency-requested` | the grantor (they can object during the waiting time, P-14) | – | the trusted person |
| `emergency-answered` | the trusted person (objection or early release) | – | the grantor |
| `emergency-granted` | the trusted person (only on the first grant, not on a renewal) | – | the grantor |
| `account-recovered` | whoever's account an owner has recovered (P-13) | – | the owner |
| `link-opened` | whoever created the one-time link | link ID (not the fetch ID) | – |
| `security-report` | (reserved for the monthly report from [P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung); the device computes that itself, the server does not write this kind yet) | – | – |
| `member-enrolled` | owners and admins (they compare the code, [P-25](#p-25-anmeldung-uber-openid-connect)) | account ID | the new account |
| `update-available` | owners and admins of every company on the server, once per release | – | – |
| `backup-failed`, `backup-old` | owners and admins of every company on the server, once per disruption: the automatic backup has failed or the last one is older than the allowed period | – | – |
| `new-device` | the person themselves, once per device that their account did not know yet ([P-04](#p-04-neues-gerat)) | – | – |
| `sign-in-failed` | the account on which an origin has reached the limit of failed attempts ([P-02](#p-02-anmelden)); no new one as long as one is unread | – | – |

A notification is a row with kind, subject ID, trigger ID, time and “read”. The server does not know the names of
vaults and entries (they are encrypted, P-15), and even names that it
knows, such as the label of an invitation, it does not write into it. The client fills in the names from
what it has loaded and checked itself; an ID that it does not know stays nameless
(“Someone”, “a vault”). An account that has left the company, an account of another company
and whoever triggered the event themselves get nothing. Every account keeps the newest 200;
so that nobody displaces older rows with repetitions, such as a request for emergency access that
must be seen during the waiting time, a repeated access request writes no new row, and
of `sign-in-failed`, which any stranger can trigger, there is at most one unread.
“To change” is computed only by the device (K-306 part 5); the server learns nothing of it, so there is also
no notification.

**Live**: `GET /api/notifications/events` is an SSE stream per account like the sync (P-21). It says
only `notification`, never what; the app then loads the list through its session. Without a stream it loads it every
five minutes. If the stream brings a new notification about a vault (`vault-added`, `vault-renamed`,
`vault-deleted`), the web app also loads the vaults anew and checks their logs as on every load; so a new name or a deleted vault appears for all members
at once, without the notification itself deciding anything. The same stream says `vault` with the ID
of a vault in which the account is a member and which has a new version of an entry
([P-21](#p-21-sync)); there is nothing in it beyond the ID. The session that wrote the version does not hear of it.
The app pulls the vault at once, and changes that follow each other closely together; after a save of its
own that got no answer it pulls once by itself, as the server may have stored it.

**Web push** (RFC 8030, VAPID according to RFC 8292): A device switches push on only after a click; only
then does the browser ask for permission for notifications. It subscribes at its browser's push
service (Google, Mozilla, Apple, Microsoft) with the server's public VAPID key and
sends the server only the address of the subscription. The server sends an **empty
push** to this address: no content, no kind, no ID, only `TTL` (one day), `Urgency: normal`, the fixed
`Topic: kennwort` and the VAPID JWT (ES256, `aud` is the origin of the push service, `exp` twelve
hours). For it, the service worker always shows the same text (“New notification in Kennwort”, in the
browser's language, inserted from the Paraglide texts at build time) and on a click opens the
app's notifications. What happened is fetched by the app only after unlocking, through its session.

Decision: no encrypted content according to RFC 8291. A push service sees in any case when and to
which device something goes; with content it would also see its length, and the server would need ECDH over
P-256, HKDF and AES-GCM only for a few bytes that the app fetches through its session anyway. Empty,
it needs no package and no test vectors. VAPID is signed by WebCrypto in the server (`crypto.subtle`,
ECDSA P-256 with SHA-256); its output r‖s is exactly the form that JWS requires.

The server generates the VAPID key on its first start and stores it in its database
(`server_keys`). It tells the push services only which server is sending; it opens nothing.

What a push service sees: the address of the device (which it assigned itself), the address and
the public key of the server, the sender from `KENNWORT_PUSH_SUBJECT`, time and
frequency of the pushes. It does not see who did something, what, and in which vault.

The server sends only to push services of the common browsers (`fcm.googleapis.com`,
`*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`, more through
`KENNWORT_PUSH_HOSTS`), only over HTTPS on the standard port and without redirects; so an address
that a client sends cannot make it call into its own network (SSRF). An account has
at most 20 subscriptions. A subscription belongs to the session that stored it: If the session has ended
(signed out, replaced, account left or new keys), the server deletes the subscription on the
next push instead of sending. If the push service answers with 404 or 410, it has discarded the
subscription, and the server deletes it too. Which kinds go out as a push is chosen by each person per kind
(`/api/notifications/preferences`, without a choice all); in the app all of them always appear.

The content security policy and the check of the service worker (P-16) stay as they are: The
browser itself arranges the subscription with the push service, the page loads nothing from there. `sw.js`
gains `push` and `notificationclick` and stays reproducible (K-408).

**Mail** is not built by K-602: The server knows no mail addresses (accounts have only IDs); they would come
as new personal data, with confirmation and an SMTP client on top. It is postponed
([Project plan](plan.md#funktionsumfang-10)).

Residual risk:

- A notification is the server's word, not proof. A malicious server can leave out notifications,
  make them up or send them too late. That is why the app never acts on a notification; it
  only leads to the page on which the client itself checks (members, log, emergency). A request
  for emergency access in particular can be concealed by a malicious server, in the notification as in the notice above
  every page; this is the residual risk of P-14 (only the server enforces the waiting time), which
  notifications make neither larger nor smaller.
- Whoever has the database has the VAPID key and the push addresses and can send empty pushes to the
  devices: “New notification” without content, annoying, not dangerous.
- A push service learns from time and frequency when something happens in a company. `Topic`
  combines waiting pushes for a device that is off into one.

Implemented in `packages/core/src/notifications/` (Zod schemas, only IDs), `apps/server/src/notifications/`
(tables, writing from the events, routes, SSE, VAPID, empty push),
`packages/client/src/session/notifications-api.ts`, `apps/web/src/notifications/` (bell, page,
push settings) and `apps/web/src/sw/push.ts` (text and click in the service worker).

**Defends against:** E-14.

### P-25 Sign-in with OpenID Connect { #p-25-anmeldung-uber-openid-connect }

Companies that already have an identity provider (Keycloak, Authentik, Entra ID, in the suite Kontext)
can connect it to Kennwort (K-604). The principle: **The end-to-end encryption does not
depend on the identity provider.** It only confirms who is signing in. It never sees or distributes a
key, no device gets one from it, and it gives nobody access on its own.

**Client according to OpenID Connect Core 1.0**, in the server (`apps/server/src/oidc/`), without a new package:

1. Configuration through `KENNWORT_OIDC_ISSUER`, `KENNWORT_OIDC_CLIENT_ID`,
   `KENNWORT_OIDC_CLIENT_SECRET`, `KENNWORT_OIDC_SCOPES` (must contain `openid`) and
   `KENNWORT_OIDC_NAME` (label of the button). The issuer needs TLS, except on one's own
   computer (tests). The client secret is never in the log and never goes to a client.
2. Discovery: The configuration must name exactly the configured issuer (Discovery §4.3), and its
   addresses need TLS. The server keeps it for an hour, the keys (JWKS) likewise, and for
   an unknown `kid` asks again at most once a minute.
3. `GET /auth/oidc/start`: Authorization code with PKCE (S256, RFC 7636), `state` and `nonce` (256
   bits each). Of the `state` the server keeps only a hash, and nonce and verifier it keeps to itself; the browser gets
   a cookie (`HttpOnly`, `SameSite=Lax`, only `/auth/oidc`, ten minutes) whose hash must match the
   flow. A callback from another browser (login CSRF), a second callback with
   the same `state` and one after ten minutes find nothing.
4. `GET /auth/oidc/callback`: The server exchanges the code with the verifier (for a confidential
   client with `client_secret_basic`) and checks the ID token according to Core §3.1.3.7: signature with a
   key from the JWKS, only RS256, PS256, ES256 and EdDSA (never `none`, never HMAC, whose secret
   would otherwise be the public key), the key must match algorithm, `kid` and use `sig`,
   no unknown `crit`; then `iss` exactly, `aud` contains the client ID, with several
   audiences or a set `azp` the `azp` must be the client ID, `exp` not passed, `iat`
   not in the future and at most ten minutes old (60 s of leeway each), `nonce` exactly that of the
   flow. WebCrypto checks the signature; there is no home-made method.
5. The person is **issuer and `sub`**, never a mail address and never a name: An account is found only
   through a stored pair of issuer and `sub` (`oidc_identities`, unique). Whoever
   has the same mail address under another `sub` is someone else.
6. The result goes as a one-time ticket (256 bits, the server keeps only a hash, 15 minutes) in the
   fragment of a redirect to `/oidc` of the app (P-16: a sign-in flow through `/auth` ends with
   a redirect). The app takes the fragment out of address and history before the first render,
   as for the invitation and the one-time link.

**An existing account gets no session from the identity provider.** The ticket names only the
account ID; the app goes to unlocking, and the account signs in as always with the key from the
passphrase ([P-02](#p-02-anmelden)). A hijacked or malicious identity provider can thus neither
fetch ciphertexts nor remove members with an admin's session. An account is linked
only from within a session of its own (`POST /api/oidc/link`, then the same flow), once and
only with a person who does not yet belong to another account.

**Enrolling new people**, like an invitation ([P-08](#p-08-einladung)), only without a secret in the
link, and therefore with a code comparison:

1. An owner or admin allows it for their company (`PUT /api/oidc/enrolment`) and passes on the link
   to join (`/auth/oidc/start?company=<company ID>`; if only one company on the
   server allows enrollment, it also works without). Without permission, an unknown person gets nothing.
2. For an unknown person, the ticket names the company's public root key. The device
   remembers it on first contact (TOFU), chooses account ID, Secret Key and passphrase itself and
   creates the account like someone invited ([P-01](#p-01-konto-anlegen)); only IDs,
   the public login key and the ciphertexts go to the server. The account is a member without a certificate
   and without a vault; owners and admins get the notification `member-enrolled`.
3. The device shows two codes (F-04, 60 digits): that of its own bundle and that of the remembered
   root key. The owner or admin sees the same two in the member list (“Compare
   code”) and compares them with the person, face to face or on the phone. Only then
   does their client certify the bundle, always as a member (`certifyEnrolled`), no matter which role
   the server names; it remembers the bundle in the account state as for an invitation and rejects a different
   bundle for the same account.

A bundle that the server or the identity provider slips in has a different code; so does a
root key that the server slips to the new device. The server marks such an
account in the member list (`oidc`); the mark only selects the way of checking, it does not replace
the check.

What the server stores in addition: issuer, `sub` and the name that the identity provider gives (a
label like that of an invitation, it confirms nothing), which companies allow enrollment,
running flows (hashes, nonce, verifier, ten minutes) and tickets (hash, 15 minutes). No token
of the identity provider is stored.

Residual risk:

- A malicious identity provider can have accounts created that wait for a code comparison. This
  needs a human who compares the code.
- Whoever skips the code comparison also certifies a bundle that was slipped in; as with every
  comparison code, only the comparison protects. The TOFU of the root key is covered by the second code
  ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), residual risk of the first contact).
- If the identity provider blocks someone, the person still gets into Kennwort with their passphrase until
  an admin removes them from the company (K-307). A sign-out at the identity provider revokes nothing;
  SCIM, which would report this, is postponed ([Project plan](plan.md#funktionsumfang-10)).

Implemented in `apps/server/src/oidc/` (`settings.ts`, `provider.ts`, `jwt.ts`, `store.ts`,
`callback.ts`, `routes.ts`, `api-routes.ts`), `apps/server/src/db/oidc-schema.ts`,
`packages/core/src/auth/oidc.ts` (schemas), `packages/core/src/membership/members.ts`
(`enrolled`, `certifyEnrolled`), `packages/client/src/session/oidc-api.ts` and in the web app in
`apps/web/src/oidc/` and `apps/web/src/members/enrolled.ts`. Tested against a replica
identity provider (`apps/server/src/testing/fake-idp.ts`), also in Playwright.

**Defends against:** E-02, E-03, E-06, E-27.

### P-26 Deep links { #p-26-deep-links }

Other apps refer to an entry or vault only by open means (K-604): the addresses of the
app (`/vaults/<id>`, `/vaults/<id>/<entry>`, `/entries/<entry>`) and the scheme
`web+kennwort:` (`protocol_handlers` in the manifest; the browser passes it to `/open?link=…`), later in
the mobile app `kennwort:`. A link carries only IDs (base64url, at most 64 characters), never a
secret; `/open` accepts only `vault/<id>`, `vault/<id>/entry/<id>` and `entry/<id>` and leads everything
else to all entries. A link opens nothing on its own: While locked, the app shows the unlock screen,
and after that only what the account may read.

Implemented in `apps/web/src/deep-link.ts` and `apps/web/public/manifest.webmanifest`.

**Defends against:** E-14.

### P-27 Several companies, handover to the customer and QR labels { #p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten }

For trades and IT service providers (K-605): one person in several companies, a vault that goes to the
customer, and a label on the device that leads to the entry.

**Several companies in one account.** Every company keeps its own account on the server: its own
account ID, its own AK, its own keys, its own certificate from its root key, its own logs. The
server keeps them apart like any two accounts ([P-15](#p-15-was-der-server-sieht)); nothing changes in its
data model (one account, one company). What makes them one account is in the
account state of the account that the person unlocks with their passphrase (home account): for each further
company its account ID, its Secret Key and a passphrase that the device makes from 32 random bytes and
never shows, plus the name that the person gives the company (`linked` in the account state, F-01 under AK).
This name belongs to the person and stays when the company renames itself; in the switcher the home account
is named after its policy (F-07 v2). When a company is created, the name entered is both,
and the device also signs the person's own name into the certificate, as for the first company.

```text
linked[account ID] = { name, at, credentials?: { secretKey (16 bytes), passphrase (32 bytes base64url) } }
```

- **Joining** with an invitation link ([P-08](#p-08-einladung)) or **creating** with the
  setup code ([P-01](#p-01-konto-anlegen)) works only from the home account: The device creates the
  new account exactly as for a new person, with the root fingerprint from the link and the
  MAC over the bundle; the admin of the other company confirms it like any other. The access is
  first written to the account state and only then is the account created on the server: An account
  that the home account cannot reach again would be lost forever; an access to an account that
  never came into being is removed again. The further account gets no recovery kit of its own; it
  depends on the home account's kit (and on the company recovery of its company, [P-13](#p-13-firmen-recovery)).
- **Switching** signs the device in to the further account ([P-02](#p-02-anmelden), with the
  stored passphrase and the Secret Key) and opens it ([P-03](#p-03-entsperren)); the
  home account stays open in memory. If that was unlocked only from the offline copy, the device signs it
  in again before the switch and waits at most three seconds for this. Going back works without a sign-in, and the further account is overwritten
  in memory in the process. Locking overwrites both. The offline copy
  ([P-22](#p-22-offline-kopie)) belongs to the home account: As long as another company is open, it stores and
  delivers nothing, otherwise that company's answers would get mixed into it.
- **Removing** takes the access out of the account state and leaves a tombstone with name and time:
  When merging, the removal wins, so that a device that does not know of it yet does not bring the access
  back. The account in the other company stays; it is removed from the company by that company's owner
  ([P-11](#p-11-austritt-und-schlusselwechsel)).
- Through OpenID Connect, a person remains one account in one company ([P-25](#p-25-anmeldung-uber-openid-connect)):
  Whoever is already linked and follows another company's link to join is only told their
  existing account, with no enrollment there; further companies come through invitations.

The web app builds everything anew for every company on the screen (vaults, entries, cache,
policy, lock time). The extension still knows only the account that was entered in it.

**Handover to the customer.** A vault goes to another company of the account, usually that of the
customer, in which the tradesperson has a confirmed account. In the process the server gets nothing that a
new vault would not bring anyway:

1. In the tradesperson's own company, the device decrypts the vault's entries; they stay in memory until the end,
   until cancellation or until locking. “To change” marks are dropped, they
   name accounts of the own company.
2. It switches to the customer's company and creates a new vault there
   ([P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen), genesis from the tradesperson's account), writes
   every entry anew by the normal path ([P-09](#p-09-eintrage-speichern-und-lesen): new
   entry keys, AAD with the new vault, signed) and adds the person who is the customer as a
   manager – only if the pinned root key of this company confirms them and they are still in
   it: the device loads the members again before it creates the vault, before it adds them and
   before step 3. If they have left, the tradesperson stays the manager, and another try goes on
   with the same vault.
3. After that the tradesperson, as long as they are still a manager, signs `role` with “edit” for
   themselves, so that they can keep maintaining the entries during maintenance work. If the customer later
   downgrades them to “read”, the customer's client rewrites the tradesperson's entries (P-09).

From then on the customer decides: They are the only manager. If they remove the tradesperson,
their client changes the key and rewrites every entry under its own signature
([P-11](#p-11-austritt-und-schlusselwechsel)). A log entry with which the tradesperson makes themselves
a manager again is accepted by no client (not a manager); a log that the server rolls back to before the
downgrade or forks is a rollback or a fork, respectively. The vault in the
own company stays unchanged; a vault is deleted only when the last person in it deletes their
account ([P-28](#p-28-konto-loschen-und-daten-herunterladen)).

**QR labels.** A label for the device or installation of an entry carries in the QR code only
its address in the app, `https://<server>/vaults/<vault ID>/<entry ID>` ([P-26](#p-26-deep-links)),
never a password, a username or a title; the person chooses the caption next to it.
Whoever photographs the label knows two IDs; the entry is opened only after unlocking and
only for an account that may read it. The device generates the code (`uqr`), and it is printed through the
browser's print dialog on a page the size of the label; nothing goes to the server.

Residual risks:

- The server can link a person's accounts by device ID, address and time and so learns
  that the same person is in both companies, but nothing from their data.
- Whoever unlocks the home account opens all companies; a lost home account without a recovery kit
  takes the credentials with it (the company recovery of the other companies remains).
- What the tradesperson knew before the handover, they still know; the key change protects only what
  comes after. The customer changes passwords that they do not want to share.

Implemented in `packages/core/src/account/linked.ts` (credentials, merging, tombstones; like
`packages/crypto` with mutation tests with a threshold of 100%), `apps/web/src/session/companies.ts` and
`lock.ts` (joining, creating, switching, locking), `apps/web/src/companies/`,
`apps/web/src/handover/` and `apps/web/src/labels/`; tested in
`packages/core/src/adversary/handover.test.ts`, `apps/server/src/tenancy/linked-accounts.test.ts`,
`apps/server/src/oidc/oidc-companies.test.ts` and `e2e/handwerk.spec.ts`.

**Defends against:** E-06, E-07, E-08, E-10, E-14.

### P-28 Deleting an account and downloading data { #p-28-konto-loschen-und-daten-herunterladen }

A person deletes their account themselves (K-607, Art. 17 GDPR) and downloads what the server stores about
them (Art. 15 and 20). The server cannot remove an account from the end-to-end encryption
on its own: Only the client of a manager changes the vault keys (P-11). That is why
deletion goes through the same signed membership changes as someone leaving.

1. **Passphrase**: The device first checks the passphrase against its own sealed copy of AK
   (`unlockWithPassphrase`); a typo deletes nothing and does not count as a failed attempt. Then it uses the session to fetch
   a challenge (`POST /api/account/deletion/challenge`, valid for two minutes,
   only for this account, `way = delete`) and answers with the login key from passphrase and
   Secret Key (F-05) under the purpose `server-delete-account` and for this server only (F-03). Such an answer never signs in, a
   sign-in answer never deletes, and `POST /auth/login-key/verify` accepts no deletion challenge. So a
   stolen session alone deletes nothing; a wrong answer counts towards the lockout like a wrong
   sign-in.
2. **What becomes of each vault** (`deletionPlan`, `packages/core/src/membership/account-deletion.ts`):
   If nobody else is in the log, the vault is deleted with all versions (`drop`). Otherwise the
   next manager's client removes the person according to the server's member list and changes the key, as
   when someone leaves the company ([P-11](#p-11-austritt-und-schlusselwechsel)), whether the person
   managed the vault (`leave`) or not (`await`). The person's device never signs its own `remove`: from
   that entry on, no version the person wrote would count any more, and only a manager who
   remains can sign those entries anew first. If they are the only manager of a
   vault in which others remain, the deletion waits (`sole-manager`): Without a manager
   nobody could change the key any more.
3. **What becomes of the company** (`companyFate`): If nobody else remains, the whole company goes with all
   vaults, accounts, the audit log and the root changes (`erase`). If others remain but
   no other owner, the deletion waits (`last-owner`), just as an owner cannot downgrade
   themselves.
4. **Server**: `DELETE /api/account` checks challenge and signature, recomputes steps 2 and 3 from the
   stored logs with these functions and deletes in one transaction: sessions,
   devices, passkeys, login keys, push addresses, notifications, the person at the identity provider,
   key block, account state and both copies of AK (emptied), wrapped root and
   recovery keys, the deposit, emergency accesses, one-time links, uploads no entry named yet, the person's own invitation (its
   label names the person) and open invitations made by the person, requests, shares to
   them and vault keys wrapped to them. The account stays as one that has left (`leftAt`), with
   public keys and certificates: Without them, no log and no entry that the person
   signed would verify any more. Files that entries of shared vaults name stay with those entries, like
   the versions the person wrote; the files of a vault go with the vault. The audit log gets `member-left` with the person as actor and
   as the one concerned.
5. **Several companies** (P-27): Deletion works only from the home account. The device signs in with the
   stored credentials for every further account, checks all of them, then deletes every further account
   with its own passphrase and the home account last, so that no account is ever left over whose
   access only the deleted home account knew. After that the device forgets the account together with the offline copy.
6. **Downloading data**: `GET /api/account/export` delivers as JSON (`kennwort-privacy-export`,
   version 2) account, public keys and certificates, the sealed data as it is stored,
   devices with address and browser (instead of the device ID its SHA-256 checksum `deviceIdSha256`, since
   version 2, [P-04](#p-04-neues-gerat)), passkeys, the person at the identity provider, failed attempts,
   notifications, push addresses, the vaults whose log names the person, with their role,
   requests, shares, emergency accesses, one-time links, invitations, the files they attached (IDs, padded
   length, times; not the chunks) and the audit events in which
   they are the actor or concerned. Not in it are session tokens and other people's data; the
   entries are in the app's encrypted export (P-19).

**What other clients check.** Every client accepts a `remove` only from a
manager at the signed time; one that the server made up in the name of another member is
`not-manager`, one with a wrong signature `bad-signature`. Logs in which a manager removed themselves
(older versions of the app did so when deleting an account) stay valid. After the `remove`, the
deleted person cannot add themselves again with their old key (`not-manager`), and a log that the server rolls back to before the
`remove` is a rollback. After the change, the new vault key goes only to those who remain.

Residual risks:

- The server's unsigned member list says who deleted their account, as when someone leaves (P-11).
- Between the deletion and the next start of a manager's client the log still names the person.
  An honest server lets them neither read nor write: sessions, sign-in key and wrapped vault keys are gone with the
  deletion. A malicious server together with the person, or with whoever holds their old keys, could
  in that time still place entries that the others accept and the manager's client then signs anew, place log entries of a
  manager, and read what the others write under the current key. A `remove` signed by the person
  themselves would not prevent this, because the same server could withhold it. The others can
  keep writing during that time; what they write gets the “To change” mark.
- If a device still running an older version of the app deletes the account, it still signs its own `remove`,
  and the entries the person wrote last are missing for managers who did not have them in memory. If the
  device of the manager who takes the person out runs an older version, it signs nothing anew before the
  `remove`: if that exit breaks off, entries are lost as well. Both end once the app is updated.
- What the person decrypted before the deletion, they still know; the “To change” mark
  shows the others what they could read.
- Account ID, public keys, certificates and the company's audit log stay as long as the company
  exists; the certificates contain the person's signed name. In backups of the server everything stays until they are deleted.
- If, after a further account has been deleted, the deletion of the home account fails, the further company
  is already gone; the home account stays and can be deleted again.

Implemented in `packages/core/src/membership/account-deletion.ts` (mutation tests with a threshold of 100%),
`packages/core/src/auth/answer.ts` (`answerChallenge`), `apps/server/src/account/deletion.ts`,
`erase.ts` and `privacy-export.ts`, `packages/client/src/account/deletion.ts` and
`apps/web/src/privacy/`; tested in `packages/core/src/adversary/account-deletion.test.ts`,
`apps/server/src/account/deletion.test.ts`, `privacy-export.test.ts`,
`apps/server/src/tenancy/linked-accounts.test.ts` and `e2e/privacy.spec.ts`.

**Defends against:** E-06, E-07, E-24.

### P-29 Attachments { #p-29-anhange }

Everything about a file that the server must not see is a **field of the entry** ([F-16](#f-16-anhang-v1)): name, type,
size, key and digest. So it is encrypted, signed, versioned and merged like every field
([P-09](#p-09-eintrage-speichern-und-lesen)). The server gets the chunks, which nobody opens without the entry.

**On the server.** The chunks lie in the database, so every backup holds them and no file can be missing beside it.

1. **Announce**: An editor of the vault names the file's ID and padded length. The server takes only a length that
   Padmé gives, so it never learns more than the class, and reserves the room at once: uploads at the same time cannot
   together pass a limit.
2. **Upload**: Only the account that announced it sends the chunks, one after the other, each exactly as long as the length
   demands. The same chunk again is accepted, a different one in its place is not. After an interruption the same
   announcement says which chunk comes next. Until an entry names the file, nobody can read it, and the account can
   cancel the upload, which deletes it and frees its room at once.
3. **Claim**: The client pushes the version of the entry with the IDs of all files it names beside it (`attachments`). In
   the same transaction in which the server stores the version it checks that each of them belongs to this entry and is
   whole; otherwise it stores nothing (409 `attachments` with the missing IDs). So no version names a new
   file the server does not have. If a file the version before already named is lost, the client pushes again without
   claiming it: the entry stays editable and keeps the reference, and opening the file says it is gone. From then on nothing of the file changes.
4. **Release**: A file the next version no longer names stays readable for the members for 30 days, because earlier versions
   name it, and is then deleted; a version that names it again within that time takes it back. An upload no
   entry names is deleted 24 hours after its announcement.

The server cannot read which files the content names; it believes the list beside it. That is why it accepts the list only with
the author's signature on the version, as with a tombstone: a stolen session alone takes no file away. The signature
does not cover the list itself, so an editor's client can name fewer files than the content does. That is no more
than deleting the entry, which an editor may do as well, and for 30 days any version can take the file back. A version without the list comes from a client that knows nothing of files. It claims and
releases nothing, but it may be an earlier version brought back, which names a removed file again, and the server cannot tell.
When in doubt it keeps files: such a version takes back every removed file of the entry that is still there. The price: after it, a file removed
before stays until 30 days after the next version of a client that knows files and leaves it out, and counts toward the storage.

**Why an ordinary secret field.** Clients of older versions parse the content with a schema that drops keys it
does not know (`toChange` is lost there in this way, [P-11](#p-11-austritt-und-schlusselwechsel)): with a list
`attachments` beside the fields, one changed password on an old phone would lose every file. A new
kind of field would make the whole entry unreadable there, password included. A field of a known kind they keep, as with the
expiry date. The kind is `secret`, because old clients then mask the value and leave it out of search and
subtitle. Tests hold this for the sync, the web app's editor and the extension's save prompt.

- **Two devices** attach a file each at the same time: Each is a field with its own ID, and the merge
  ([P-21](#p-21-sync)) keeps both. If both rename the same file, the entry names it twice; what counts
  is the ID in the value, not that of the field.
- **Leaving and key change** ([P-11](#p-11-austritt-und-schlusselwechsel)): The entry is re-encrypted, the
  file is not. The person who left knew the file's key and could have kept the file itself; new
  encryption would take nothing from them, just as a password is not changed by it. The file is
  marked “To change” like a password; the mark goes when the file is replaced or removed. A file
  that cannot be replaced, such as a contract, can be ticked off by hand: that takes this one field out of every mark (`packages/core/src/sync/tick-off.ts`), and never a password. Files attached
  after the change are under keys they never learn. The limit: If they kept the key but not the file, a
  malicious server or a stolen database can still give them the chunks later, as it can the entry's old
  versions. They cannot change the file unnoticed (digest).
- **Shares** ([P-10](#p-10-einzelnen-eintrag-teilen)): Whoever can open the entry can open its files. After a
  revocation the same holds as after leaving: the server no longer delivers the chunks. Through a share it delivers only files the newest version names, since a share opens no earlier one. After a version by an old
  client, which says nothing about files, that is every file the entry still has: without the key from an
  earlier version, the chunks of a removed one open nothing.
- **Moving and copying** to another vault: The AAD binds the chunks to vault and entry, so the client has to open the
  file and seal it anew for the target, with a new ID and key: first the chunks, then the entry
  there, then the tombstone here (`packages/client/src/entries/move-files.ts`, `apps/web/src/files/carry.ts`). Before the entry
  arrives, the client pulls the old vault once more and stops if the entry has changed. Before the tombstone it pulls the target
  and goes on only if the entry is there, out of the trash, with every field and file. The tombstone counts for the very version that
  was moved: if someone writes the entry in between, their version stays, and the client takes the new entry back.
  If the old entry already ended under a tombstone, the new one stays, with the files the client had by then: it may be the only one left
  (P-09), and the dialog names it. Until the target confirms it, the client gives this last content up only when the person closes the dialog
  or the app locks: a lost answer, a rotation that is due or the person's own “Cancel” leave it in memory, and the dialog offers to try
  again. If someone deleted or changed what lay in the target, it arrives there as a new entry, without files. With more than ten
  files the uploads need an entry that names them on the way, since an account may have only 20 open. That is a **placeholder** in the
  target's trash, with the entry's type and title and the files' IDs, without any other field and without a file's name or key.
  The client writes each version only onto its own last one: if someone else restores, changes or deletes the placeholder, the
  move ends. If anything fails, the client cancels its uploads and deletes what it wrote to the target, but nothing someone else
  had a hand in. What may be left there, for example without a connection, the dialog names with vault and entry; if the app is
  closed or locked meanwhile, the placeholder goes with the trash after 30 days. Keeping the old place in the
  reference would be cheaper, but the readers of the target would then need access to the old vault, and the old
  vault's former members would know the key.
- **Handover and export:** a handover ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten))
  leaves them out and says so. Kennwort's own encrypted export takes them along if the person wants it
  ([F-18](#f-18-verschlusselter-export-mit-dateien-v1)); CSV and KDBX do not, and the export page says how many stay behind.
- **Old clients that move an entry** take the reference along, not the file; the file still opens only under its old
  vault and entry. So that it is not lost, the server refuses a tombstone for an entry with files from a client that does not
  say it has dealt with them (an empty list beside the tombstone). The old client then reports that the entry is in both
  vaults (P-09), and nothing is gone.
- **Earlier versions** of an entry keep their references. A removed file is therefore not deleted at once, but
  only 30 days after the version that dropped it; after that an earlier version names a file that is no longer there,
  and the client says so when it is opened. For these 30 days the entry's history holds the removed file's name and reference
  (`attachment-history.ts`), so its members can open it from the entry. Such an item names no field of the entry, so no
  version claims it, and exports as text, search and earlier passwords leave it out; the next removal after 30 days drops it. Through a share it is not
  shown, since the server gives out only what the newest version names. If a client from before attachments brings back such an earlier version within the
  30 days, the file stays, and moving the entry with that client does not delete it either.
- **Deleting for good** (tombstone) also deletes the entry's chunks, those of removed files and open uploads included, and no upload
  begins for the entry any more. As with entries, nothing enforces this
  against a malicious server.
- **Leaving Kennwort as text**: The field's value holds the file's key, so nothing that hands out fields as text may
  take it along. One-time links, the CSV and KDBX export, `kennwort get` (with and without `--field`), `kennwort run`, the search and the line under
  an entry's title leave out every field that `isAttachment` recognizes by its ID. Copying in the list, filling in and
  the checks for weak, reused and leaked passwords read only fields with fixed IDs. The search finds the file's name only. The entry's page shows a file with its
  name and size, the emergency access view with its name; the editor and the trash do not show files. None shows the field's value. Kennwort's own
  encrypted export carries the file under a new key ([F-18](#f-18-verschlusselter-export-mit-dateien-v1)); written without
  files (F-13) it carries the reference, which opens nothing elsewhere.
- **Sealing and opening** run in a web worker of the app's own origin, one per file, which ends with its job, and at once when
  the app locks. Keys and plaintext in its memory and in the app's are overwritten after use, as far as
  JavaScript allows: what the browser itself copied (the chosen file, the `Blob` of a download, the text on the screen) it
  cannot reach. Nothing of a file leaves the worker before `openAttachment` has passed the whole of it. The address
  of a download is revoked as soon as the browser has taken it.
- **Names**: name and type come from whoever attached the file. The app takes paths, control characters, characters that turn
  the direction of text and names Windows reserves out of the name, when attaching and again when showing or saving it
  (`packages/client/src/entries/file-name.ts`); a double ending such as `.pdf.exe` stays visible. A download always has the type
  `application/octet-stream`, whatever the entry says.
- **Showing a file**: only data, never a document. An image (PNG, JPEG, WebP, GIF, recognized by its bytes, at most 50 megapixels) the
  app reads through to every place that names a size: a file whose places disagree, or that decoders may read in two ways, gets no
  preview (`apps/web/src/files/image-head.ts`). What passes, the
  browser decodes to pixels, which go onto a canvas; text (UTF-8 without control characters, at most 256 KiB, not
  beginning with `<`) goes into a text node, with invisible characters spelled out. That needs no frame, no `blob:` address and
  no change to the policy ([P-16](#csp-und-sicherheits-kopfzeilen)), so there is no sandbox that could be left: nothing in the file
  is ever interpreted as a page. SVG and HTML are never shown. Nor is PDF: the browser's own viewer needs a
  frame with a `blob:` address and does not run in one with an opaque origin, and a viewer in JavaScript would be a large new
  dependency that parses foreign files beside the open vault.
- **In the Android app** a chunk crosses the bridge as base64url in a field of its own. Rust takes and gives it only for exactly the
  chunk addresses (`PUT` and `GET` in a vault, `GET` through a share) and no longer than a sealed chunk
  (`apps/mobile/src-tauri/src/server.rs`). The app does not save files: the web view has no download, and handing
  over plaintext to other apps needs a design of its own.

Residual risks:

- The server can withhold or delete chunks; the client notices (`wrong-size`), but the file is gone.
- The server sees the class of sizes of each file and who fetches it when ([P-15](#p-15-was-der-server-sieht)).
- An editor, or whoever stole such a session, can fill the company's storage for files. An announcement reserves room without
  sending anything, but an account can have only 20 open at a time, which together reserve at most a quarter of the company's
  storage for files (always one file of the largest size), and they expire after 24 hours. So it takes several accounts
  to lock out the others with announcements alone; files that entries name count toward the company's limit only.
- Emergency access ([P-14](#p-14-notfallzugriff)) has no route to the chunks: the person sees the entry, but does not get its files.
- Someone using a client from before attachments can edit the reference by hand like any secret field, and such a client
  still puts it into one-time links, plaintext exports and the output of `kennwort get`. The key in it opens nothing without the chunks, which the server gives only to those with access.
- A decoder of the browser reads the bytes of an image someone else attached. A flaw in it would reach the app, as it would on
  any website that shows pictures; the size in the header is checked first.
- A field counts as a file by its ID alone. Someone who may edit can, with a client of their own, put any secret into a field
  `attachment:…`; it is then missing from plaintext exports, one-time links, `kennwort get` and `kennwort run`. The entry's page and
  the mark “To change” still show it. The entry's page names a file it cannot read, with the reason, and never shows the value.

Implemented on the server in `apps/server/src/sync/attachment-routes.ts`, `attachment-scope.ts` and
`attachment-sweep.ts` (tables `attachments` and `attachment_chunks`), for clients in
`packages/core/src/sync/attachment-wire.ts` and `attachment-transfer.ts`; server and stand-in keep the same
contract (`sync/test/attachment-contract.ts`); the interface is in `apps/web/src/files/`. Attacks:
`apps/server/src/adversary/attachment-attacks.test.ts`, `apps/web/src/files/file-store.test.ts`, `e2e/files.spec.ts`.

**Defends against:** E-12, E-13, E-15, E-16, E-17.

### P-30 Unlocking with fingerprint or face in the Android app { #p-30-entsperren-mit-biometrie }

Typing a long passphrase on a phone is tedious (#277). The Android app can therefore keep AK on the device,
sealed under a key that the Android Keystore uses only after a strong biometric check. It is off
until the person turns it on, per device and per account. Only the Android app has it: web app and
extension have no such Keystore, iOS follows later. The server learns nothing of it and
gets nothing, and nothing of it is in the account state.

**The key.** AES-256-GCM in the Android Keystore, made for exactly one sealing:
`setUserAuthenticationRequired(true)`, `setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG)` (every use
needs its own check, and the device PIN is no substitute), `setInvalidatedByBiometricEnrollment(true)`,
in StrongBox if the phone has one, else in the phone's normal Keystore. `BiometricPrompt` gets the
cipher as its `CryptoObject`: the app does not ask “was that the right finger?” and believe a yes, but
the Keystore releases the one operation, and without it there is no plaintext. This needs Android 11 (API 30);
on older versions the setting does not appear. They would need other calls for prompt and key
(`FingerprintManager`, the key parameters before API 30) or `androidx.biometric` as a new dependency,
both only for these versions.

**Turning on** (**Settings → Unlock with fingerprint or face**), only in the open account and only for the
account this device unlocks, not for a further company's (P-27):

1. The app asks for the passphrase and checks it against the ciphertext on the server, as before renewing
   keys (P-12). Otherwise whoever gets hold of the unlocked phone for a minute, and whose finger the phone
   knows, would have lasting access.
2. It makes a new Keystore key and seals the box (F-17) with it; Android asks for the finger or face for this.
3. The box, its account ID and the time of the passphrase are in the app's `localStorage` (`kennwort-biometric`), the key
   only in the Keystore. Both stay out of Android's backup and device transfers like all of the app's data.

**Unlocking.** The lock screen asks at once, as soon as the app is visible; the passphrase field stays below it.
After the check the app takes AK and session token from the box and loads the ciphertexts with this
token. No sign-in key is in the box: the biometric check continues the device's session, it cannot make a new
one, nor change the passphrase. Key block, account state, the merging with the kept account state and
the check for a replayed wrapped AK are the same as for every unlocking (P-03, E-07). If the server gives no
answer, the app opens its offline copy with AK ([P-22](#p-22-offline-kopie)). It then counts as offline, as after the
passphrase, until the server has taken the token: only then is the account state merged and written. If the server refuses the
token, or the passphrase was changed elsewhere, the app locks, and key and box go.

**When the passphrase is needed again.** The lock screen says which of these it is:

| Event | What the app does | Afterwards |
| --- | --- | --- |
| Phone restarted | deletes the box | asks for the finger again after the passphrase |
| 7 days since the passphrase was last typed | deletes the box | asks for the finger again after the passphrase |
| Another unlocking with the passphrase | asks for the finger at once and seals a new box, because the server ends the device's earlier session with the new one | the 7 days start anew; if the person cancels, or without the server, asked again after the next passphrase |
| Finger or face newly enrolled on the phone, all of them removed, or screen lock switched off | the Keystore has already destroyed the key; the app deletes the box | off, turn on again in the settings |
| Passphrase changed, on this or another device, or set anew with the Recovery Key | deletes key and box | off |
| Keys renewed | deletes key and box | off |
| “Sign out this device”, account deleted, another account opened on the device | deletes key and box | off |
| Signed out from another device, or the session has ended | deletes key and box as soon as the server refuses the token | off |
| Turned off in the settings | deletes key and box | off |
| Too many failed attempts | nothing; Android locks the sensor, first for 30 seconds, then until the phone is unlocked with its PIN | the passphrase works at any time |

- **Why 7 days:** So that nobody forgets a passphrase they never type, and so that a finger alone does not
  carry on without limit. It is also how long a session lives on the server without use
  ([P-02](#p-02-anmelden)). Less would hardly protect more, because the check stays the same, and would lead to
  shorter passphrases.
- **Why a new passphrase ends it, although AK stays:** People change it when someone else may know it. Whoever
  knew it could also have turned on unlocking on a phone whose sensor knows their finger. The box
  names the wrapped AK that was in force; if the server or the offline copy has another, the box does not count.
- **Why a newly enrolled finger turns it off instead of asking again after the passphrase:** Whoever knows the PIN of the phone
  can add their finger. The person should decide consciously whether everyone enrolled there may
  open Kennwort. After a restart or the 7 days the Keystore key therefore stays until the passphrase was
  typed, without a box that it could open: only by it does the app notice a finger that was
  enrolled in between.
- **Several accounts:** Every account has its own Keystore key, with the account ID in its name. A device knows one
  account (P-03); if another is opened on it, the former one's key and box go. A renewal or a new
  passphrase of a further company (P-27) does not exist on its own and touches nothing here.

**The clock.** The app does not use the time of day, because whoever holds the unlocked phone can set it. It
counts with Android's boot counter and the time since boot (`Settings.Global.BOOT_COUNT`,
`SystemClock.elapsedRealtime()`, which also runs while the phone sleeps). A different boot counter, or a time since boot
before the stored one, is a restart. Both are in the AAD of the box: whoever edits the stored time in the app's
data gets a box that no longer opens.

**What is cryptography and what is a rule of the app:**

- **Enforced by the Keystore**, even against someone with the app's data or the app's rights: without a strong biometric
  check nobody opens the box; the key cannot be read out; a newly enrolled finger destroys it; a
  deleted key makes every copy of the box worthless. How hard this boundary is depends on the phone: on the
  secure hardware, on the sensor and on Android itself. The app does not check whether the key lies in hardware;
  Android requires that for the strong class.
- **Enforced by the AEAD:** box, account, device and time belong together.
- **Only a rule of the app:** the restart, the 7 days and the reaction to passphrase change and sign-out.
  The app checks them before it asks for the finger. Whoever runs their own code with the app's rights (a rooted
  phone, a gap in the app) can skip the check, and whoever controls the system can set
  the boot counter (`adb shell` with USB debugging can do that too). They still need the finger or the face. Until the app
  runs again after a restart, box and key are still there.

**Residual risk:**

- **A finger instead of a passphrase:** Whoever can make the person touch the sensor, or whose finger or face the phone
  already knew when it was turned on (family, colleagues on a shared phone), opens the account within the 7 days.
  The interface says so before turning on.
- **Memory:** AK passes once through the bridge between Kotlin, Rust and WebView, as text in base64. The app overwrites every array
  it holds; texts of the virtual machines cannot be overwritten and disappear with their garbage collection. Whoever
  reads the memory of the running app reads AK of the open account there anyway (outside the model).
- **Lost phone:** Signing it out from another device ends the box only once the phone reaches the
  server; without a connection the finger still opens the offline copy, until restart or the end of the 7 days.
  Renewing the keys helps against what is on the server afterwards, not against the copy.
- **Unlocking offline with the passphrase:** Then there is no session yet to put into a box. The app asks for the
  finger again only after the next unlocking with the server.

**Filling in other apps** ([P-17](#p-17-ausfullen)) uses this without a change: the autofill service opens the
app, and the app unlocks. The service itself touches neither key nor box.

Implemented in `apps/web/src/mobile/biometric.ts` (all rules), `biometric-native.ts` (the bridge),
`biometric-record.ts`, `biometric-views.tsx`, `packages/core/src/account/biometric-box.ts`, `apps/mobile/src-tauri/src/biometric.rs` and
`BiometricPlugin.kt`, `BiometricBox.kt` and `BiometricRules.kt` in `apps/mobile/src-tauri/gen/android`; tested in
`apps/web/src/mobile/biometric.test.ts`, `packages/core/src/account/biometric-box.test.ts`,
`BiometricRulesTest.kt` and `e2e/mobile-biometric.spec.ts`. The real check of a finger is tried by a person on a real phone.

**Defends against:** E-01, E-07.
