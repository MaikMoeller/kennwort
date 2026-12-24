---
title: Sicherheitsdesign
description: >-
  Wie Kennwort verschlüsselt: Bedrohungsmodell mit bösartigem Server, Schlüsselhierarchie, jedes
  Format mit Version und alle Protokolle von Konto bis Notfallzugriff – und was der Server sieht.
---

# Sicherheitsdesign

Dieses Dokument legt fest, wie Kennwort verschlüsselt, signiert und prüft. Es ist die Vorgabe für
`packages/crypto`, `packages/core` und den Sync: Code, der davon abweicht, ist ein Fehler, und eine
Änderung an einem Format braucht eine neue Formatversion und neue Testvektoren. Das Warum steht im
[Projektplan](plan.md); hier steht das Wie.

Die Leitidee: **Der Server ist nicht vertrauenswürdig.** Er speichert und verteilt Einträge
und Tresore nur verschlüsselt und signiert, dazu öffentliche Schlüssel und die signierten, für ihn
lesbaren Namen von Firma und Mitgliedern ([P-15](#p-15-was-der-server-sieht)). Alles, was über Zugriff entscheidet, prüft der Client
selbst.

### Namen in der Oberfläche

Dieses Dokument und der Code benutzen die Protokollnamen. Oberfläche und Anleitung nennen dieselben
Dinge so ([Konto und Entsperren](konto.md#das-recovery-kit)):

| Hier | In der Oberfläche |
| --- | --- |
| Recovery-Kit | Notfall-Blatt |
| Secret Key | Geräteschlüssel: einer je Konto, auf allen Geräten derselbe |
| Recovery Key | Wiederherstellungsschlüssel |
| Firmen-Recovery, Recovery-Schlüssel der Firma | Wiederherstellung durch die Firma und der Schlüssel dafür |
| Firmen-Wurzelschlüssel | Firmenschlüssel |
| Account Key (AK) | nur umschrieben: die Schlüssel deines Kontos |
| Geheimtext, Chiffretext | verschlüsselte Daten |

## Bedrohungsmodell

### Wer angreift

| Angreifer | Kann | Kann nicht |
| --- | --- | --- |
| **Bösartiger Server** (gehackt, erpresst oder böswilliger Betreiber) | jede Antwort fälschen, weglassen, vertauschen, alte Antworten wiederholen, verschiedenen Clients Verschiedenes zeigen, Konten und Einladungen anlegen, Wartezeiten und Abruf-Grenzen ignorieren | Geheimtexte lesen oder unbemerkt ändern, Signaturen fälschen, Clients mit gültigen Schlüsseln Zugriff verschaffen |
| **Dieb der Datenbank** | alles lesen, was der Server speichert, und offline raten | eine Passphrase ohne den Secret Key raten |
| **Netzwerk** | mitlesen, wo TLS fehlt | mehr als der Server (TLS ist zusätzlich, nicht tragend) |
| **Phishing-Seite** | das Ausfüllen erbitten, Menüs überdecken | ausfüllen lassen ohne exakten Host-Treffer und Klick |
| **Fremder Kopplungs-Link** (jemand meldet selbst eine Kopplung an und schickt ihren Link oder QR-Code) | den Dialog „Gerät hinzufügen“ auf dem echten Origin öffnen und vorausfüllen, den Gerätecode mitschicken | AK oder Secret Key bekommen, ohne dass die Person den Gerätecode und ihre Passphrase selbst eingibt ([P-04](#p-04-neues-gerat)) |
| **Ehemaliges Mitglied** | behalten, was es schon entschlüsselt hat | neue Einträge und neue Tresor-Schlüssel lesen |
| **Anmeldedienst (OIDC)** | Konten anlegen | entschlüsseln, Sitzungen ausstellen oder Zugriff geben |

Außerhalb des Modells: Schadsoftware auf dem entsperrten Gerät, ein Angreifer mit dem entsperrten
Gerät in der Hand, eine kompromittierte Browser- oder Betriebssystem-Installation und die erste
Begegnung mit dem Firmen-Wurzelschlüssel (TOFU, siehe [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)).

### Angriffskatalog nach der ETH-Studie

Die Studie der ETH Zürich und der USI (Scarlata, Torrisi, Backendal, Paterson: „Zero Knowledge
(About) Encryption“, USENIX Security 2026) zeigt, wie ein bösartiger Server Bitwarden, LastPass,
Dashlane und 1Password angreift. Ihre Angriffe fallen in vier Klassen: Schlüsselhinterlegung
(Key Escrow) über Wiederherstellung, Organisationen und SSO; ungeprüfte öffentliche Schlüssel beim
Teilen; Schwächen der Verschlüsselung einzelner Einträge (vertauschte Felder, verschobene
Geheimtexte, ungeschützte Metadaten); und Rückwärtskompatibilität, über die der Server alte,
schwächere Verfahren erzwingt.

Kennwort führt daraus einen eigenen Katalog mit 27 Angriffen, ergänzt um die Angriffe, die erst
durch Kennworts Funktionen möglich werden (Geräte-Freigabe, Einmal-Links, OIDC). Jedes
Protokoll unten nennt, welche es abwehrt; der bösartige Testserver (K-206, K-701) spielt jeden als
Test nach. Die Klassen und Mechanismen folgen den veröffentlichten Zusammenfassungen der Studie.

| Nr. | Klasse | Angriff des Servers |
| --- | --- | --- |
| E-01 | Key Escrow | meldet ein Konto heimlich bei einer Kontowiederherstellung an, deren Schlüssel er kennt |
| E-02 | Key Escrow | schreibt ein Konto in eine Firma oder Organisation ein, die er steuert, und lässt sich Schlüssel verpacken |
| E-03 | Key Escrow | gibt sich als SSO-Schlüsseldienst aus und liefert oder empfängt den Account Key |
| E-04 | Key Escrow | gewährt einem Angreifer Notfallzugriff oder verkürzt die Wartezeit |
| E-05 | Öffentliche Schlüssel | tauscht beim Teilen den öffentlichen Schlüssel eines Mitglieds gegen seinen eigenen |
| E-06 | Öffentliche Schlüssel | nimmt heimlich ein Mitglied in einen Tresor auf |
| E-07 | Öffentliche Schlüssel | lässt Einträge des Mitgliedschafts-Logs aus, vertauscht sie, schiebt unsignierte ein oder spielt einen alten Stand zurück |
| E-08 | Öffentliche Schlüssel | zeigt verschiedenen Mitgliedern verschiedene Logs (Gabelung) |
| E-09 | Öffentliche Schlüssel | registriert ein Gerät des Angreifers im Konto |
| E-10 | Öffentliche Schlüssel | tauscht den Firmen-Wurzelschlüssel oder den Firmen-Recovery-Schlüssel aus |
| E-11 | Einträge | vertauscht Felder innerhalb eines Eintrags (Passwort und Notiz, URL und Titel) |
| E-12 | Einträge | verschiebt Geheimtexte zwischen Einträgen oder Tresoren |
| E-13 | Einträge | spielt eine alte Version eines Eintrags zurück |
| E-14 | Einträge | liest oder ändert ungeschützte Metadaten, etwa die URL, damit auf seiner Domain ausgefüllt wird |
| E-15 | Einträge | löscht oder verbirgt Einträge unbemerkt |
| E-16 | Einträge | schiebt einen Eintrags- oder Tresor-Schlüssel unter, den er kennt, damit neue Daten damit verschlüsselt werden |
| E-17 | Rückwärtskompatibilität | erzwingt ein altes, nicht authentisiertes Verschlüsselungsformat |
| E-18 | Rückwärtskompatibilität | senkt die Parameter der Schlüsselableitung, um die Passphrase leichter zu raten |
| E-19 | Rückwärtskompatibilität | erzwingt eine alte Protokollversion, etwa eine ohne Signaturprüfung |
| E-20 | Teilen nach außen | liest einen Einmal-Link oder ruft ihn öfter ab als erlaubt |
| E-21 | Teilen nach außen | schiebt bei Import oder Export Einträge unter oder liest sie mit |
| E-22 | Ausgelieferter Code | liefert eine manipulierte Web-App aus |
| E-23 | Nachvollziehbarkeit | fälscht oder kürzt das Audit-Log |
| E-24 | Anmeldung | greift beim Anmelden die Passphrase oder etwas ab, mit dem er sie raten kann |
| E-25 | Geräte | leitet die Freigabe eines neuen Geräts auf seinen eigenen Schlüssel um |
| E-26 | Austritt | gibt einem ausgetretenen Mitglied weiter Zugriff auf neue Daten |
| E-27 | Anmeldung | verschafft über Ansprüche im ID-Token (Rolle, Rechte) Zugriff ohne Verwalter oder Zertifikat |

### Abdeckung des Projektplans

Jede Zeile des Bedrohungsmodells und jede Regel der Kryptografie aus dem Projektplan hat hier ein
Protokoll. Ein Test (`scripts/security-design.test.ts`) hält diese Tabelle mit dem Projektplan
gleich.

| Aus dem Projektplan | Protokolle | Angriffe |
| --- | --- | --- |
| Datenbank gestohlen | [P-01](#p-01-konto-anlegen), [P-03](#p-03-entsperren), [P-15](#p-15-was-der-server-sieht) | E-18, E-24 |
| Später mit Quantenrechner entschlüsseln | [F-02](#f-02-an-einen-offentlichen-schlussel-verpackt-v1), [P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen) | – |
| Server nimmt heimlich jemanden in einen Tresor auf | [P-06](#p-06-mitgliedschafts-log) | E-06, E-07, E-08 |
| Server schiebt fremden öffentlichen Schlüssel unter | [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), [P-08](#p-08-einladung) | E-05, E-10 |
| Server vertauscht Einträge oder spielt alte Stände ein | [P-09](#p-09-eintrage-speichern-und-lesen) | E-11, E-12, E-13, E-14, E-15, E-16 |
| Server liefert manipulierte Web-App aus | [P-16](#p-16-ausgelieferter-code) | E-22 |
| Phishing-Seite will Autofill | [P-17](#p-17-ausfullen) | E-14 |
| Clickjacking auf das Autofill-Menü (DEF CON 2025) | [P-17](#p-17-ausfullen) | – |
| Supply-Chain im Client | [P-16](#p-16-ausgelieferter-code) | E-22 |
| SSO-Konto übernommen | [P-02](#p-02-anmelden), [P-03](#p-03-entsperren), [P-25](#p-25-anmeldung-uber-openid-connect) | E-03, E-27 |
| Mitarbeiter verlässt Firma | [P-11](#p-11-austritt-und-schlusselwechsel) | E-26 |
| Malware auf dem Gerät | [P-03](#p-03-entsperren) (Sperren, Schlüssel nur im Speicher) | – |
| Passwort bleibt am Handy in der Zwischenablage | [P-17](#p-17-ausfullen) | – |
| Anmeldung durchprobieren | [P-02](#p-02-anmelden) | E-24 |
| Datenleck-Prüfung verrät Passwörter | [P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung) | E-14 |
| AAD | [F-01](#f-01-geheimtext-v1), [P-09](#p-09-eintrage-speichern-und-lesen) | E-11, E-12, E-13 |
| Signiertes Mitgliedschafts-Log | [P-06](#p-06-mitgliedschafts-log) | E-06, E-07, E-08 |
| Firmen-Wurzelschlüssel | [P-07](#p-07-firmen-wurzelschlussel-und-zertifikate) | E-02, E-05, E-10 |
| Austritt | [P-11](#p-11-austritt-und-schlusselwechsel) | E-26 |
| Neues Gerät | [P-04](#p-04-neues-gerat) | E-09, E-25 |
| Login per Passkey/SSO | [P-02](#p-02-anmelden), [P-25](#p-25-anmeldung-uber-openid-connect) | E-24, E-27 |
| Symmetrisch | [F-01](#f-01-geheimtext-v1) | E-17 |
| Schlüssel verpacken | [F-02](#f-02-an-einen-offentlichen-schlussel-verpackt-v1) | E-05, E-16 |
| Signaturen | [F-03](#f-03-signatur-v1) | E-07, E-19 |
| Passphrase | [F-05](#f-05-ableitung-aus-der-passphrase-v1), [P-03](#p-03-entsperren) | E-18 |
| Entsperren | [P-03](#p-03-entsperren) | E-03 |
| Ableitung | [F-04](#f-04-kodierung-und-ableitung) | – |

### Angriffe als Tests

Ein Testserver, der gezielt lügt (`packages/core/src/adversary/`), spielt die Angriffe nach: Er
legt sich um einen ehrlichen Server oder um `fetch` und ändert, was dieser antwortet. Jeder Test
nennt seinen Angriff, und der Client muss ihn ablehnen und sagen, warum.

Die Tabelle nennt für jeden der 27 Angriffe die Tests mit ihrem Pfad im Repository;
`scripts/security-design.test.ts` schlägt fehl, wenn ein Angriff fehlt oder ein genannter Pfad
nicht existiert.

| Nr. | Tests | Was der Client meldet |
| --- | --- | --- |
| E-01 | `packages/core/src/adversary/rekey.test.ts`, `packages/core/src/membership/verify-log.rekey.test.ts`, `apps/server/src/account/rekey.test.ts`, `apps/server/src/adversary/recovery-attacks.test.ts` | nach einem Kit in fremden Händen: ungültig, nicht zertifiziert, Wechsel steht aus, Rückfall; ein Recovery-Schlüssel, den der Server unterschiebt, bekommt kein Depot; ein vom Server verpacktes AK öffnet nicht |
| E-02 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/invitation.test.ts`, `packages/core/src/membership/members.enrolled.test.ts`, `apps/server/src/adversary/oidc-attacks.test.ts` | MAC passt nicht; über den Anmeldedienst nur ein Konto ohne Zertifikat bis zum Codevergleich |
| E-03 | `apps/server/src/adversary/oidc-attacks.test.ts`, `e2e/oidc.spec.ts` | keine Sitzung, kein Schlüssel: der Anmeldedienst ist kein Schlüsseldienst |
| E-04 | `packages/core/src/adversary/emergency.test.ts`, `packages/client/src/emergency/emergency.test.ts` | Wartezeit läuft, widersprochen, nicht die eigene Anfrage, wiederholt |
| E-05 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/root-check.test.ts`, `packages/core/src/adversary/emergency.test.ts`, `apps/server/src/account/emergency.test.ts`, `packages/core/src/adversary/name-swap.test.ts`, `apps/server/src/adversary/name-attacks.test.ts` | nicht zertifizierter Autor, nicht für mich; vertauschte Namen: der signierte Name bleibt beim Schlüssel, ein nur behaupteter heißt „Name unbestätigt“ |
| E-06 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/account-deletion.test.ts`, `packages/core/src/adversary/handover.test.ts`, `packages/core/src/membership/vault-life.test.ts`, `apps/server/src/adversary/vault-life-attacks.test.ts` | kein Verwalter, falsche Signatur; auch für Umbenennen und Löschen eines Tresors |
| E-07 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/account-deletion.test.ts`, `packages/core/src/adversary/handover.test.ts`, `apps/web/src/session/offline-unlock.test.ts`, `apps/extension/src/account/popup-restart.test.ts`, `apps/server/src/adversary/passphrase-attacks.test.ts`, `apps/web/src/session/session-passphrase.test.ts`, `packages/core/src/account/change-passphrase.test.ts`, `apps/extension/src/account/popup-account.test.ts`, `apps/cli/src/account.test.ts`, `apps/server/src/adversary/vault-life-attacks.test.ts`, `apps/web/src/vaults/vault-life.test.ts` | Lücke, Rückfall, neuere oder unbekannte Epoche; zurückgespielter Name, vorgetäuschtes oder zurückgenommenes Löschen eines Tresors; ein abgelöster verpackter AK nach einer neuen Passphrase: abgelöst, bleibt gesperrt |
| E-08 | `packages/core/src/membership/verify-log.test.ts`, `packages/core/src/adversary/epoch-order.test.ts`, `packages/core/src/adversary/handover.test.ts`, `packages/core/src/account/merge-fork.test.ts` | Gabelung, ältere Epoche, kein Bearbeiter |
| E-09 | `packages/core/src/adversary/catalog.test.ts`, `apps/web/src/pairing/pairing.test.ts`, `apps/server/src/auth/pairing.test.ts`, `apps/server/src/adversary/pairing-attacks.test.ts`, `apps/web/src/account/add-device-page.test.tsx`, `apps/web/src/recovery/recovery.test.ts` | ein Gerät des Servers bekommt kein AK: Fingerabdruck aus dem QR-Code passt nicht, Paket öffnet nicht ohne das Kopplungs-Geheimnis. Ein Gerät, dessen Link jemand schickt, bekommt auch keins: Gerätecode stimmt nicht, Passphrase stimmt nicht, vor der Bestätigung kein Paket. Kennwort hat keine Geräteschlüssel, an die geteilt würde; geteilt wird nur an zertifizierte Kontoschlüssel (E-05) |
| E-10 | `packages/core/src/adversary/eth.test.ts`, `apps/server/src/adversary/root-attacks.test.ts`, `packages/core/src/membership/root-change.test.ts`, `packages/core/src/membership/verify-log.root.test.ts`, `apps/server/src/account/root.test.ts` | nicht zertifizierter Unterzeichner, Gabelung, ersetzter Wurzelschlüssel |
| E-11 | `packages/core/src/adversary/catalog.test.ts` | falsche Signatur: alle Felder liegen in einem Geheimtext, es gibt kein Feld zum Vertauschen |
| E-12 | `packages/core/src/adversary/eth.test.ts`, `apps/server/src/adversary/http-attacks.test.ts` | falsche Signatur, anderer Tresor |
| E-13 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/tombstone.test.ts`, `apps/server/src/adversary/http-attacks.test.ts`, `apps/web/src/entries/entry-store-offline.test.ts`, `apps/web/src/entries/entry-store-trash.test.ts`, `packages/client/src/entries/device-merge.test.ts`, `packages/core/src/sync/share.test.ts`, `apps/extension/src/account/popup-restart.test.ts` | Rückfall; ein gelöschter Eintrag, den der Server zurückspielt: Rückfall oder `deleted` |
| E-14 | `packages/core/src/adversary/catalog.test.ts`, `packages/client/src/autofill/matches.test.ts`, `packages/client/src/autofill/choose.test.ts` | auf dem Draht kein Titel, keine URL, kein Name; eine geänderte URL: falsche Signatur; ausgefüllt wird nur nach der URL aus dem entschlüsselten Inhalt |
| E-15 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/tombstone.test.ts`, `apps/server/src/adversary/http-attacks.test.ts`, `apps/web/src/entries/entry-store-offline.test.ts`, `apps/web/src/entries/entry-store-trash.test.ts` | fehlt; auch ein verschwiegener Grabstein, ein erfundener: falsche Signatur, kein Bearbeiter |
| E-16 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/emergency.test.ts`, `packages/core/src/membership/emergency-open.test.ts` | falsche Signatur, Bindung passt nicht, nicht im Log |
| E-17 | `packages/core/src/adversary/eth.test.ts`, `packages/core/src/import/bitwarden-protected.test.ts` | falsche Signatur bei anderem Versions-Byte; Bitwarden-EncString ohne HMAC: nicht unterstützt |
| E-18 | `packages/core/src/adversary/catalog.test.ts`, `packages/crypto/src/passphrase.test.ts` | – die Parameter gehören zur Formatversion; was der Server dazu sagt, liest der Client nicht |
| E-19 | `packages/core/src/adversary/eth.test.ts` | falsche Signatur |
| E-20 | `apps/server/src/adversary/link-attacks.test.ts`, `packages/crypto/src/one-time-link.test.ts`, `apps/server/src/links/links.test.ts` | Schlüssel und Inhalt nie beim Server; passt nicht; öfter ausgeliefert öffnet weiter – Restrisiko, siehe [P-18](#p-18-einmal-links) |
| E-21 | `packages/core/src/adversary/catalog.test.ts`, `apps/web/src/export/export.test.ts` | ein untergeschobener Eintrag ist nicht zertifiziert und landet nicht im Export; Import und Export laufen nur im Client, zum Server geht nur das Audit-Ereignis |
| E-22 | `apps/web/src/sw/worker.test.ts`, `apps/web/src/sw/worker.review.test.ts`, `apps/web/src/sw/server-paths.test.ts`, `e2e/pwa.spec.ts` | falscher Hash, falsche Signatur, fehlende Datei, älteres Release |
| E-23 | `packages/core/src/audit/chain.test.ts`, `packages/core/src/audit/stretch.test.ts`, `packages/core/src/audit/evidence.test.ts`, `packages/core/src/account/audit-seen.test.ts`, `apps/server/src/audit/audit.test.ts`, `apps/web/src/audit/audit-page.test.tsx`, `apps/web/src/audit/audit-seen.test.tsx`, `apps/web/src/audit/audit-live.test.tsx` | siehe [P-20](#p-20-audit-log) |
| E-24 | `packages/core/src/adversary/catalog.test.ts`, `apps/server/src/auth/auth.test.ts` | – der Server bekommt nur Konto-ID und eine Signatur, nie Passphrase, Secret Key oder einen Schlüssel daraus |
| E-25 | `packages/core/src/adversary/catalog.test.ts`, `packages/core/src/account/pairing.test.ts`, `apps/web/src/pairing/pairing.test.ts` | nicht authentisch, anderer Kontozustand, anderes Konto |
| E-26 | `packages/core/src/adversary/exit.test.ts`, `packages/core/src/adversary/epoch-order.test.ts`, `packages/core/src/membership/rotation.test.ts`, `apps/server/src/sync/rotation-routes.test.ts`, `apps/web/src/offline/local-copy.test.ts` | Wechsel steht aus, Schlüssel zurückgehalten, neuere Epoche, kein Bearbeiter |
| E-27 | `apps/server/src/adversary/oidc-attacks.test.ts` | nur Konto ohne Zertifikat, kein Tresor |

Keiner der 27 fällt weg: Funktionen, die Kennwort anders baut als die untersuchten Produkte (keine
Schlüssel je Gerät, kein SSO-Schlüsseldienst, keine Iterationszahl vom Server), haben einen Test, der
zeigt, dass der Angriff ins Leere geht. Die Studie nummeriert ihre Angriffe nach Hersteller; die
Zuordnung zu diesem Katalog folgt den veröffentlichten Zusammenfassungen, weil das Papier in der
Umgebung des Loops nicht abrufbar war.

Beim Bau des Testservers fiel auf, dass der Client das Zertifikat eines Autors nicht gegen den
Firmen-Wurzelschlüssel und das Log prüfte; das ist behoben (E-05).

## Bausteine

Nur standardisierte Verfahren aus `@noble/*`, nichts selbst gebaut:

| Zweck | Verfahren | Quelle | Bibliothek |
| --- | --- | --- | --- |
| Symmetrisch | XChaCha20-Poly1305, 256-Bit-Schlüssel, 192-Bit-Nonce | RFC 8439, draft-irtf-cfrg-xchacha | `@noble/ciphers` |
| Hybrid-KEM | X-Wing: X25519 + ML-KEM-768 | draft-connolly-cfrg-xwing-kem, FIPS 203 | `@noble/post-quantum` |
| Signaturen | Ed25519 | RFC 8032 | `@noble/curves` |
| Passkeys für Websites | ECDSA P-256 mit SHA-256 (ES256), k nach RFC 6979 | FIPS 186-5, RFC 6979, WebAuthn Level 3 | `@noble/curves` |
| Ableitung | HKDF-SHA-512 | RFC 5869 | `@noble/hashes` |
| Passphrase, Phishing-Warnung, Export, Einmal-Links | Argon2id | RFC 9106 | `@noble/hashes` |
| Hash | SHA-512, SHA-512/256; SHA-256 nur für Release-Manifeste (wie Subresource Integrity) | FIPS 180-4 | `@noble/hashes` |
| Datenleck-Prüfung | SHA-1, nur als Name, unter dem Pwned Passwords ein Passwort führt, nie zum Schutz ([P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung)) | FIPS 180-4, Have I Been Pwned API v3 | `@noble/hashes/legacy` |
| Zufall | `crypto.getRandomValues` | Web Crypto | über `@noble/hashes/utils` |

## Formate

Jedes Format beginnt mit einem Byte für seine Version. Ein Client liest nur Versionen, die er
kennt, und fällt nie auf eine ältere zurück, weil der Server es verlangt: Eine unbekannte oder
abgekündigte Version ist ein Fehler, keine Einladung zum Ausweichen (E-17, E-19). Neue Versionen
kommen mit neuen Testvektoren; alte bleiben lesbar, bis ein Client sie beim nächsten Schreiben in
die neue überführt.

### F-04 Kodierung und Ableitung

- **Kodierung** `enc(t₁, …, tₙ)`: jedes Teil als 4-Byte-Länge (Big Endian) und seine Bytes.
  Zeichenketten als UTF-8 in NFC (nur wohlgeformte; ein einzelnes Surrogat ist ein Fehler), Zahlen als 8 Byte Big Endian, IDs als ihre 16 Bytes (UUIDv7).
  So ist jede Folge von Teilen eindeutig und kein Teil kann in ein anderes überlaufen.
- **Kontext**: Jede Verwendung trägt eine Bezeichnung `kennwort/<zweck>/v<n>` als erstes Teil;
  derselbe Schlüssel in zwei Zwecken ergibt nie dieselbe Eingabe.
- **Ableitung**: `kdf(ikm, salt, zweck, …) = HKDF-SHA-512(ikm, salt, info = enc(zweck, …), L = 32)`.
- **Fingerabdruck** eines öffentlichen Schlüsselbündels: `SHA-512/256(enc("kennwort/fp/v1", xwingPk, edPk))`;
  angezeigt als Vergleichscode aus 12 Gruppen zu 5 Ziffern: die 32 Byte als Zahl (Big Endian)
  modulo 10⁶⁰, mit führenden Nullen auf 60 Ziffern (`comparisonCode` in
  `packages/crypto/src/fingerprint.ts`, Testvektoren in `packages/crypto/vectors/rekey-v1.json`).
  Das sind gut 199 Bit; wer ein Bündel sucht, das denselben Code zeigt, braucht etwa 2¹⁹⁹ Versuche,
  anders als bei den sechs Ziffern einer Kopplung (P-04), die zusätzlich ein Einmal-Geheimnis
  schützt. Für Schlüssel, die allein stehen:
  Wurzelschlüssel `SHA-512/256(enc("kennwort/fp-root/v1", edPk))`, Firmen-Recovery-Schlüssel
  `SHA-512/256(enc("kennwort/fp-recovery/v1", xwingPk))`.

### F-01 Geheimtext v1

```text
0x01 ‖ nonce (24 Byte, zufällig) ‖ XChaCha20-Poly1305(schlüssel, nonce, klartext, aad) (n + 16 Byte)
aad = enc("kennwort/box/v1", zweck, kontext₁, …, kontextₙ)
```

Der Kontext bindet den Geheimtext an seinen Ort: bei einem Eintrag Tresor-ID, Eintrags-ID und
Version, bei einem verpackten Schlüssel die IDs von Besitzer und Ziel. Ein Geheimtext, der an einen
anderen Ort geschoben wird, lässt sich dort nicht entschlüsseln (E-11, E-12, E-13). Das Versions-Byte
steht in der Bezeichnung der AAD; ein umgeschriebenes Byte scheitert an der Prüfung.

Umgesetzt in `packages/crypto/src/box.ts`; die Testvektoren in `packages/crypto/vectors/box-v1.json`
rechnet libsodium aus, nicht der Code, den sie prüfen.

### F-02 An einen öffentlichen Schlüssel verpackt v1

```text
(ss, ct) = X-Wing.Encaps(pkₓ)                       ct: 1120 Byte, ss: 32 Byte
k        = kdf(ss, leer, "kennwort/wrap/v1", fp(empfänger), zweck, kontext…)
paket    = 0x01 ‖ ct ‖ F-01-Geheimtext(k, nutzlast, zweck = "wrap", kontext = fp(empfänger), zweck, kontext…)
```

X-Wing bindet das gemeinsame Geheimnis an Geheimtext und öffentlichen Schlüssel; der Fingerabdruck
des Empfängers in Ableitung und AAD bindet das Paket zusätzlich an das ganze Schlüsselbündel. Damit
ist die Verpackung so sicher wie der stärkere der beiden Teile: X25519 heute, ML-KEM-768 gegen einen
späteren Quantenrechner. Wer verpackt, nimmt den öffentlichen Schlüssel nur aus einem geprüften
Zertifikat ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)), nie roh vom Server (E-05).
Umgesetzt in `packages/crypto/src/wrap.ts`; die Testvektoren in `packages/crypto/vectors/wrap-v1.json`
entstehen ohne den Code, den sie prüfen (HKDF aus `node:crypto`, AEAD aus libsodium, X-Wing gegen die
Vektoren des Entwurfs geprüft).

F-02 sagt nichts darüber, **wer** verpackt hat: Mit einem öffentlichen Schlüssel kann jeder, auch der
Server, ein gültiges Paket bauen. Ein entpackter Schlüssel gilt deshalb erst, wenn er zu einer
**Bindung** passt, die ein Berechtigter signiert hat:

```text
bindung(schlüssel, zweck, kontext…) = kdf(schlüssel, leer, "kennwort/key-commit/v1", zweck, kontext…)
```

Die Bindung verrät den Schlüssel nicht (HKDF ist eine Einwegfunktion) und steht im signierten
Log-Eintrag, in der signierten Freigabe, in der signierten Notfall-Freigabe (F-09) oder in der signierten
Firmen-Recovery-Hinterlegung (F-08). Ein Paket ohne passende signierte Bindung wird verworfen (E-16).
Zwei Fälle prüfen anders:

- **Private Schlüssel** (Firmen-Wurzelschlüssel, Firmen-Recovery-Schlüssel): Der öffentliche
  Schlüssel ist die Bindung seines privaten. Der Client leitet ihn aus dem entpackten privaten
  Schlüssel ab und vergleicht ihn mit dem gemerkten Wurzel-Fingerabdruck aus dem Schlüsselblock bzw.
  mit dem Fingerabdruck des Recovery-Schlüssels in der vom Wurzelschlüssel signierten Richtlinie.
- **Das Paket an ein neues Gerät** ([P-04](#p-04-neues-gerat)), auch das der Firmen-Recovery
  ([P-13](#p-13-firmen-recovery)): Dort prüfen der QR-Code und der Vergleichscode auf beiden Geräten,
  wer verpackt hat.

### F-03 Signatur v1

```text
signatur = 0x01 ‖ Ed25519.Sign(sk, enc("kennwort/sig/v1", zweck, feld₁, …, feldₙ))   64 Byte + 1
```

Jede Signatur nennt ihren Zweck; eine Signatur für einen Log-Eintrag gilt nie als Zertifikat oder
umgekehrt. Geprüft wird streng nach RFC 8032 (kanonisches S, kein Punkt kleiner Ordnung).

### F-05 Ableitung aus der Passphrase v1

```text
parameter  = Argon2id, m = 64 MiB, t = 3, p = 1, 32 Byte Ausgabe          (fest in v1)
p₁         = Argon2id(NFKC(passphrase), salt = kontoSalt (16 Byte, zufällig je Konto))
entsperren = kdf(p₁, secretKey (16 Byte), "kennwort/unlock-passphrase/v1", konto-ID)
anmelden   = kdf(p₁, secretKey (16 Byte), "kennwort/login/v1", konto-ID)
```

Die Konto-ID geht hier als ihre 16 Byte ein, nicht als ihr Base64url-Text, unter dem der Server sie
führt; nur die Signatur der Anmeldung nennt den Text, so wie der Server ihn prüft.

Die Parameter gehören zur Formatversion und stehen nicht in der Datenbank; der Server kann sie
nicht senken (E-18). Stärkere Parameter heißen v2. Das Salt ist genau 16 Byte, wie libsodium
(`crypto_pwhash`) es verlangt; so lassen sich die Testvektoren unabhängig nachrechnen. Der
**Secret Key** sind 128 zufällige Bits, die nur auf den Geräten und im Recovery-Kit liegen, angezeigt als `K1-` und 26 Zeichen Crockford-Base32
mit Prüfziffer. Ohne ihn ist eine gestohlene Datenbank auch mit schwacher Passphrase nicht zu raten.

### F-06 Schlüsselbündel und Zertifikat v1 und v2

```text
bündel        = enc("kennwort/bundle/v1", konto-ID, xwingPk (1216 Byte), edPk (32 Byte))
zertifikat v1 = enc(bündel, firmen-ID, rolle, ausgestellt-am) ‖ F-03-Signatur(wurzel, "certificate", …)
zertifikat v2 = enc("kennwort/certificate/v2", bündel, firmen-ID, rolle, ausgestellt-am, name)
                ‖ F-03-Signatur(wurzel, "certificate", …)
name          = NFC, Leerraum zu einzelnen Leerzeichen zusammengefasst und an den Enden entfernt,
                1 bis 64 UTF-16-Einheiten, kein verstecktes Zeichen
```

v2 signiert den Namen des Mitglieds mit seinem Bündel: Der Server kann den Namen keinem anderen
Schlüssel geben ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), „Namen der Mitglieder“). Ein
Zertifikat mit Namen ist v2, eines ohne ist v1; v1 bleibt lesbar und bestätigt Konto, Schlüssel und
Rolle, aber keinen Namen. Die beiden signieren nie dieselben Bytes: v1 vier Felder, v2 eines, das
mit seiner eigenen Bezeichnung beginnt; eine Signatur der einen Version gilt nie für die andere.

Versteckt heißt: Steuerzeichen, Formatzeichen (Bidi-Marken, -Einbettungen und -Isolate, Zeichen
ohne Breite, weicher Trennstrich, Tag-Zeichen), private Zeichen, einzelne Surrogate, Zeilen- und
Absatztrenner, alles, was Unicode als „Default Ignorable“ führt (Variantenselektoren, Füllzeichen),
das leere Braille-Muster und Codepunkte, die Unicode noch nicht vergeben hat (Kategorien und
Eigenschaft nach UAX #44, Bidi-Zeichen nach UAX #9; NFC ist nur für vergebene Codepunkte stabil,
UAX #15, Abschnitt 3). Wer signiert, bringt die Eingabe in diese Form oder lehnt sie ab; wer
prüft, nimmt einen Namen nur, wenn er schon genau so dasteht. Das ist nötig, weil `enc` jede
Zeichenkette in NFC schreibt (F-04): Ein Name in anderer Form trüge sonst dieselbe Signatur.
Umgesetzt in `packages/core/src/membership/member-name.ts` und `certificate.ts`; Testvektoren in
`packages/crypto/vectors/certificate-v2.json`, mit libsodium gerechnet
(`generate-certificate.ts`).

### F-07 Firmen-Richtlinie v1 und v2

```text
richtlinie v1 = enc("kennwort/policy/v1", firmen-ID, version, sperren-nach-minuten,
                    recovery (0 oder 1), fingerabdruck des recovery-schlüssels oder leer)
richtlinie v2 = enc("kennwort/policy/v2", firmen-ID, version, sperren-nach-minuten,
                    recovery (0 oder 1), fingerabdruck des recovery-schlüssels oder leer, name)
signatur      = F-03(wurzel, "policy", richtlinie)
```

Die Version zählt von 1 an hoch; ohne Richtlinie gilt die Standardregel (zehn Minuten,
Firmen-Recovery aus). Sperren nach 1 bis 60 Minuten. Der Fingerabdruck steht nur bei Recovery an.

v2 signiert dazu den Namen der Firma. Eine Richtlinie mit Namen ist v2, eine ohne ist v1, Byte für
Byte wie bisher: Bestehende Richtlinien bleiben gültig. Der Name folgt der Regel für Mitgliedernamen
([F-06](#f-06-schlusselbundel-und-zertifikat-v1-und-v2)): Er zählt nur in seiner einen sauberen Form, denn
`enc` schreibt jede Zeichenkette in NFC. Nimmt der Server den Namen weg, ändert ihn oder setzt er
einen in eine v1, passt die Signatur nicht mehr. Ein Client von vor v2 kennt das Format nicht und
hält eine Richtlinie mit Namen für nicht gültig signiert; er bleibt bei der letzten gültigen, bis er
aktualisiert ist. Umgesetzt in `packages/core/src/membership/policy.ts`; Testvektoren in
`packages/crypto/vectors/policy-v2.json`, mit libsodium gerechnet (`generate-policy.ts`).

### F-08 Firmen-Recovery-Hinterlegung v1

```text
paket    = F-02(recovery-schlüssel, AK, zweck "company", kontext konto-ID)
bindung  = bindung(AK, "company", konto-ID)
signatur = F-03(konto, "company-deposit",
                enc("kennwort/deposit/v1", firmen-ID, konto-ID, fp(recovery-schlüssel), bindung, paket))
```

Die Signatur des Kontos deckt Firma, Konto, den Fingerabdruck des Recovery-Schlüssels, die Bindung
und das Paket selbst: Eine Hinterlegung für einen früheren Schlüssel, ein vom Server getauschtes
Paket oder eine, die der Server ganz erfunden hat, besteht die Prüfung weder beim Inhaber noch beim
Konto selbst. Umgesetzt in `packages/crypto/src/company-recovery.ts`; die Testvektoren in
`packages/crypto/vectors/deposit-v1.json` entstehen ohne den Code, den sie prüfen (HKDF und
SHA-512/256 aus `node:crypto`, AEAD und Ed25519 aus libsodium, X-Wing gegen die Vektoren des Entwurfs
geprüft). Die beiden anderen Verpackungen der Firmen-Recovery – der Recovery-Schlüssel an einen
Inhaber (Zweck `company-recovery-key`) und AK an das neue Gerät (Zweck `recovery-device`) – sind
F-02 und stehen mit eigenen Vektoren in `wrap-v1.json`.

### F-09 Notfall-Freigabe v1

```text
ansehen:     paket    = F-02(person, VKₑ, zweck "emergency", kontext tresor-ID, epoche, geber-ID, person-ID)
             bindung  = bindung(VKₑ, "vault-key", tresor-ID, epoche)      (dieselbe wie im Log, P-06)
vollzugriff: paket    = F-02(person, AK, zweck "emergency-account", kontext geber-ID, person-ID)
             bindung  = bindung(AK, "emergency-account", geber-ID)
freigabe  = enc("kennwort/emergency/v1", firmen-ID, geber-ID, person-ID, fp(person), umfang
                ("view" oder "full"), wartezeit (sekunden), zeit, bindung von AK oder leer,
                enc(enc(tresor-ID, epoche, bindung)…))
signatur  = F-03(geber, "emergency", freigabe)
digest    = SHA-512/256(freigabe)
aussage   = F-03(wer, zweck, enc("kennwort/emergency-statement/v1", firmen-ID, geber-ID, person-ID,
                 zeit der freigabe, digest, zeit))
            zweck: emergency-request (person, zeit der anfrage), emergency-objection und
            emergency-approval (geber, zeit der anfrage), emergency-revocation (geber, zeit der freigabe)
```

Jede Aussage nennt die Freigabe, um die es geht, mit ihrer Zeit und ihrem Digest; auf dem Draht
trägt sie beide mit. So lässt sich keine Aussage gegen eine andere Freigabe desselben Paars
abspielen: Eine Anfrage und eine frühere Freigabe zum Ansehen öffnen keinen späteren Vollzugriff,
und eine Anfrage, der widersprochen wurde, gilt für keine neue Freigabe. Der Digest beginnt mit der
Kennung der Freigabe und gleicht so nie einem Fingerabdruck (F-04).

Die Signatur deckt die Bindungen, nicht die Pakete: So prüft die Person die Freigabe, bevor der
Server die Pakete herausgibt, und jedes Paket danach an seiner Bindung. Geber und Person stehen im
Kontext jedes Pakets; ein Paket für ein anderes Paar öffnet sich nicht. Umgesetzt in
`packages/crypto/src/emergency.ts`; die Testvektoren in `packages/crypto/vectors/emergency-v1.json`
entstehen ohne den Code, den sie prüfen (HKDF und SHA-512/256 aus `node:crypto`, AEAD und Ed25519 aus
libsodium, X-Wing gegen die Vektoren des Entwurfs geprüft).

### F-10 Phishing-Warnung v1

```text
parameter = Argon2id, m = 1 MiB, t = 2, p = 1, 4 Byte Ausgabe                   (fest in v1)
salt      = 16 zufällige Byte, neu bei jedem Entsperren
tag       = Argon2id(UTF-8(passwort, wie getippt), salt)
host-tag  = kdf(salt, "", "kennwort/alert-host/v1", host)[0..16)
```

Die kurzen Hashes, mit denen die Extension ein eingetipptes Passwort mit den gespeicherten
vergleicht, ohne dass ein Passwort im Klartext zwischen Seite und Extension wandert
([P-17](#p-17-ausfullen), K-405). Das Passwort geht so ein, wie es im Feld steht, ohne
Normalisierung: Nur derselbe Wert soll passen. Der Host ist der exakte Host aus `tldts`; der
Host-Tag ist ein mit dem Salt geschlüsselter Hash (HKDF), damit der Sitzungsbereich keinen Host im
Klartext hält. Umgesetzt in `packages/crypto/src/password-alert.ts`; die Testvektoren in
`packages/crypto/vectors/password-alert-v1.json` entstehen ohne den Code, den sie prüfen (Argon2id
und HKDF aus `node:crypto`).

### F-11 Schlüsselerneuerung v1

```text
aussage = enc("kennwort/rekey/v1", konto-ID, konto-salt, anmelde-pk, recovery-anmelde-pk,
              xwingPk, edPk, schlüsselblock, kontozustand, zähler,
              AK unter der Passphrase, AK unter dem Recovery Key,
              enc(enc(tresor-ID, epoche, verpackter tresor-schlüssel)…))
beweis  = F-03(bisheriger ed-Schlüssel, "account-rekey", aussage)
```

Die Aussage nennt jeden neuen Wert, den der Server ersetzt ([P-12](#p-12-recovery-kit)), auch
jeden Tresor-Schlüssel, den das Gerät an das neue Bündel neu verpackt hat, in der Reihenfolge, in
der es sie schickt. Der bisherige Ed25519-Schlüssel beweist dem Server nur, dass das Konto selbst
erneuert; für alle anderen bezeugt er das neue Bündel nicht, denn wer das Kit hat, hat ihn auch.
Das tut erst ein neues Zertifikat des Wurzelschlüssels (P-07). Umgesetzt in
`packages/crypto/src/rekey.ts`; die Testvektoren in `packages/crypto/vectors/rekey-v1.json`
rechnet libsodium aus (`generate-rekey.ts`).

### F-12 Passkey-Schlüssel v1

```text
schlüssel   = 0x01 ‖ d (32 Byte, Big Endian, 1 ≤ d < n von P-256)
öffentlich  = 0x04 ‖ x ‖ y (d·G unkomprimiert, SEC 1)
signatur    = ECDSA-P256-SHA-256(d, authenticatorData ‖ SHA-256(clientDataJSON)), ASN.1 DER,
              kleines S, k nach RFC 6979
eintrag     = Art "passkey", Felder rp-id, username, display-name, user-handle (base64url),
              credential-id (base64url, 16 zufällige Byte), private-key (base64url des Schlüssels,
              geheim), counter ("0")
```

Der private Schlüssel eines Passkeys, den die Extension für eine Website anlegt ([P-17](#p-17-ausfullen),
K-406). ES256 (COSE −7) nimmt jede Relying Party an, darum legt Kennwort nur diesen an. Das
Versions-Byte steht vor dem Skalar; ein Schlüssel einer anderen Version, ein Skalar 0 oder ≥ n und
eine falsche Länge sind Fehler. Der Schlüssel liegt nur als Feld im einen Geheimtext des Eintrags
(P-09) und beim Signieren im Arbeitsspeicher der Leiste; deren Kopie des Skalars wird danach mit
Nullen überschrieben. k nach RFC 6979 macht die Signatur deterministisch, sodass kein schwacher
Zufall d verraten kann. Was die Relying Party bekommt, schreibt `packages/core/src/webauthn` nach
WebAuthn Level 3: Authenticator-Daten mit den Flags UP, UV, BE und BS (bei der Registrierung AT),
Zähler 0, AAGUID aus Nullen, der COSE-Schlüssel in der kanonischen Reihenfolge von CTAP2 und
Attestation „none“. Umgesetzt in `packages/crypto/src/passkey.ts`; die Testvektoren in
`packages/crypto/vectors/passkey-v1.json` entstehen ohne den Code, den sie prüfen (öffentliche
Schlüssel aus `node:crypto`, Signaturen aus RFC 6979, Anhang A.2.5, von `node:crypto` geprüft). Die
Strukturen prüft in Vitest der Server von SimpleWebAuthn, wie eine Relying Party es täte.

Ein Passkey aus einer CXF-Datei (K-502 Teil 5, `packages/core/src/import/cxf-passkey.ts`) wird nur
dann ein Schlüssel in F-12, wenn sein PKCS#8 (RFC 5958) `id-ecPublicKey` mit `secp256r1` nennt
(RFC 5480), der `ECPrivateKey` (RFC 5915) genau 32 Byte Skalar trägt, der Skalar im Bereich
1 ≤ d < n liegt und ein mitgelieferter öffentlicher Schlüssel genau d·G ist; jeder andere Schlüssel
bleibt draußen und wird gezählt. Der DER-Leser kennt nur kurze Längen und eine Längenangabe nach
0x81 und prüft jede gegen die Datei.

### F-13 Verschlüsselter Export v1

```text
parameter = Argon2id, m = 64 MiB, t = 3, p = 1, 32 Byte Ausgabe                  (fest in v1)
salt      = 16 zufällige Byte, neu bei jedem Export
p₁        = Argon2id(NFKC(export-passphrase), salt)
schlüssel = kdf(p₁, leer, "kennwort/export/v1")
geheim    = 0x01 ‖ salt ‖ F-01(schlüssel, inhalt, zweck "export", kontext salt)
datei     = {"kennwort":"export","version":1,"data":base64url(geheim)}
inhalt    = JSON {version 1, exportedAt, vaults: [{name, entries: [Inhalt nach P-09 ohne toChange]}]}
```

Kennworts eigener Export ([P-19](#p-19-import-und-export), K-504), nach dem Vorbild von Bitwardens
passwortgeschütztem Export (Salt und Schlüsselableitung neben einem AEAD-Geheimtext), aber nur aus
Kennworts Bausteinen. Die Parameter gehören zur Version und stehen nicht in der Datei: Eine Datei
kann ein Gerät nicht zu mehr Arbeit zwingen, als v1 vorsieht, und keiner kann sie senken (E-18);
stärkere Parameter heißen v2. Die Passphrase geht wie bei F-05 in NFKC ein, eine leere oder nicht
wohlgeformte schreibt Kennwort nicht; die App verlangt mindestens 12 Zeichen. Gelesen wird nur
Version 1, und Version und Länge werden vor der Schlüsselableitung geprüft; eine falsche
Passphrase und jedes geänderte Byte scheitern am Tag von XChaCha20-Poly1305, eine unbekannte
Version ist ein Fehler (E-17). Umgesetzt in `packages/crypto/src/export-file.ts`, die Datei
drumherum in `packages/core/src/export/kennwort-json.ts`; die Testvektoren in
`packages/crypto/vectors/export-v1.json` entstehen ohne den Code, den sie prüfen (Argon2id und
HKDF aus `node:crypto`, AEAD aus libsodium).

### F-14 Neuer Wurzelschlüssel v1

```text
aussage = enc("kennwort/root-change/v1", firmen-ID, fp(alter wurzelschlüssel), neuer edPk, zeit)
alt     = F-03(alter wurzelschlüssel, "root-change", aussage)
neu     = F-03(neuer wurzelschlüssel, "root-change-accept", aussage)
```

Der Wechsel des Firmen-Wurzelschlüssels, wenn ein Inhaber oder Admin geht
([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), K-307 Teil f). Der alte Schlüssel nennt
genau einen Nachfolger; der neue signiert dieselbe Aussage zurück, damit niemand einen Schlüssel als
Nachfolger nennt, dessen privaten Teil er nicht hat. Firma und Fingerabdruck des alten Schlüssels
(F-04) binden die Aussage an ihren Ort: Sie gilt in keiner anderen Firma und als Schritt von keinem
anderen Wurzelschlüssel. Die Zeit (Unix-Sekunden) begrenzt, wofür Zertifikate des alten Schlüssels
danach noch gelten. Die Signaturen allein genügen keinem Client: Auch wer gegangen ist, hat den
alten Schlüssel; ein Wechsel gilt erst, wenn eine Person den Vergleichscode des neuen Schlüssels
mit einem Inhaber verglichen hat (P-07). Umgesetzt in
`packages/crypto/src/root-change.ts`; die Testvektoren in `packages/crypto/vectors/root-change-v1.json`
entstehen ohne den Code, den sie prüfen (Ed25519 aus libsodium, SHA-512/256 aus `node:crypto`,
`generate-root-change.ts`).

### F-15 Einmal-Link v1

```text
geheimnis = 32 zufällige Byte, neu je Link, nur im Fragment des Links
ohne Passphrase:
  schlüssel = kdf(geheimnis, leer, "kennwort/link/v1", 0x00)
  link      = 0x01 ‖ 0x00 ‖ F-01(schlüssel, inhalt, zweck "link", kontext 0x00)
mit Passphrase:
  parameter = Argon2id, m = 64 MiB, t = 3, p = 1, 32 Byte Ausgabe              (fest in v1)
  salt      = 16 zufällige Byte
  p₁        = Argon2id(NFKC(passphrase), salt)
  schlüssel = kdf(geheimnis, p₁, "kennwort/link/v1", 0x01, salt)
  link      = 0x01 ‖ 0x01 ‖ salt ‖ F-01(schlüssel, inhalt, zweck "link", kontext 0x01, salt)
inhalt    = JSON {version 1, title, fields: [{label, value, secret}]}, mit Leerzeichen auf ein
            Vielfaches von 256 Byte aufgefüllt
adresse   = <origin>/s/<abruf-ID>#base64url(geheimnis)
```

Der Geheimtext eines Einmal-Links ([P-18](#p-18-einmal-links), K-601), nach dem Vorbild von
Bitwarden Send (ein Schlüssel je Send im Fragment, ein optionales Passwort dazu), aber nur aus
Kennworts Bausteinen. Das zweite Byte sagt, ob eine Passphrase dazugehört; es steht in der
Ableitung und in der AAD, ein Server, der es umschreibt, bekommt einen Geheimtext, den kein
Schlüssel öffnet. Ohne Passphrase genügt HKDF: Das Geheimnis hat volle 256 Bit. Mit Passphrase
geht Argon2id der Passphrase als Salt in HKDF ein; wer nur den Link hat, braucht die Passphrase,
wer nur die Passphrase hat, das Geheimnis. Die Parameter gehören zur Version und stehen nicht im
Link, kein Server kann sie senken (E-18). Version, Art und Länge werden vor jeder Ableitung
geprüft; ein falsches Geheimnis, eine falsche Passphrase und jedes geänderte Byte scheitern am
Tag von XChaCha20-Poly1305, eine unbekannte Version oder Art ist ein Fehler (E-17). Eine
Passphrase in NFKC, leer oder nicht wohlgeformt schreibt Kennwort nicht. Der Inhalt trägt nichts
vom Tresor (keine IDs, kein Verlauf, keine Tags), nie den Schlüssel eines Einmalcodes und nichts
aus einem Passkey (sein privater Schlüssel meldete Fremde für immer an); der
Empfänger liest ihn erst nach der Prüfung des Schemas. Umgesetzt in
`packages/crypto/src/one-time-link.ts`, der Inhalt und die Adresse in `packages/core/src/links/`;
die Testvektoren in `packages/crypto/vectors/one-time-link-v1.json` entstehen ohne den Code, den
sie prüfen (Argon2id und HKDF aus `node:crypto`, AEAD aus libsodium,
`generate-one-time-link.ts`).

## Schlüsselhierarchie

```text
Passkey (PRF) ──────────────┐
Passphrase + Secret Key ────┼─► Account Key AK (256 Bit, zufällig)
Recovery-Kit ───────────────┤        │  verschlüsselt (F-01)
Firmen-Recovery (F-02) ─────┘        ├─► X-Wing-Schlüssel des Benutzers
                                     └─► Ed25519-Schlüssel des Benutzers
Tresor-Schlüssel VKₑ (je Epoche e) ◄── pro Mitglied an dessen X-Wing-Schlüssel verpackt (F-02)
      │  verschlüsselt (F-01)
Eintrags-Schlüssel EK ─► Eintrag (alle Felder in einem Geheimtext, F-01)
```

| Schlüssel | Entsteht | Liegt verschlüsselt | Kontext (AAD) |
| --- | --- | --- | --- |
| AK | zufällig beim Konto | unter jedem Entsperr-Weg | Konto-ID, Weg (`passkey`, `passphrase`, `recovery`, `company`), bei Passkeys die Credential-ID |
| Schlüsselblock: Benutzer-Schlüssel und Fingerabdruck des Firmen-Wurzelschlüssels | beim Konto | unter AK | Konto-ID |
| VKₑ | zufällig beim Anlegen und bei jedem Schlüsselwechsel | an jedes Mitglied verpackt; seine Bindung steht im signierten Log | Tresor-ID, Epoche, Konto-ID des Mitglieds |
| EK | zufällig je Eintrag und neu bei jedem Schlüsselwechsel | unter VKₑ | Tresor-ID, Eintrags-ID, Epoche |
| Inhalt | – | unter EK | Tresor-ID, Eintrags-ID, Version |

Umgesetzt in `packages/crypto/src/account.ts` (AK, Schlüsselblock, Entsperr-Wege),
`vault.ts` (Tresor- und Eintrags-Schlüssel, Inhalt mit Auffüllen auf 256 Byte),
`commitment.ts` (Bindungen), `company-recovery.ts` (P-13) und `emergency.ts` (P-14).

Was ein Client sich merkt, um den Server zu prüfen, liegt im **Kontozustand**: Fingerabdruck des
Firmen-Wurzelschlüssels, bekannte Schlüsselbündel, der letzte Stand jedes Mitgliedschafts-Logs,
die höchste Version jedes Eintrags, die Einladungen, die das Konto zertifiziert hat, mit dem Konto
dazu, je Konto das Ausstellungsdatum des neuesten Zertifikats, das es gesehen hat, und die
höchste Version der Firmen-Richtlinie mit ihrer Sperrzeit und ihrem Firmennamen (`companyName`) und die bestätigten Wechsel des
Wurzelschlüssels (`retiredRoots`, P-07), dazu der Name jedes verpackten AK, den eine in den
Einstellungen geänderte Passphrase abgelöst hat (`retiredUnlock`, [P-03](#p-03-entsperren)); dazu Länge und letzter Hash des
Audit-Logs, wie das Konto es zuletzt geprüft hat, und wie oft eine Person einen neuen Stand angenommen hat (`auditSeen`, [P-20](#p-20-audit-log)); dazu die Zugänge zu den weiteren Firmen des Kontos
(`linked`, [P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)); dazu, keine Prüfung, sondern eine
Einstellung, die auf keinem Gerät im Klartext auf die Festplatte soll: die Hosts, für die die Extension nie das
Speichern anbietet (K-404, P-17). Er ist ein F-01-Geheimtext unter AK (Zweck `account-state`,
Kontext Konto-ID und ein Zähler) auf dem Server; jedes Gerät lädt ihn beim Entsperren, führt ihn
mit seinem eigenen Stand zusammen (der höhere Stand gewinnt; ein Wurzelschlüssel, zu dem keine bestätigte Kette von Wechseln führt, ein anderes
Bündel für ein bekanntes Konto oder ein anderer Hash an derselben Stelle eines Logs ist ein Angriff) und schreibt ihn mit höherem Zähler zurück. So kennt jedes Gerät eines Kontos, auch eines,
das mit Passphrase oder Recovery-Kit entsperrt, was das erste Gerät geprüft hat. P-01 legt den
ersten Kontozustand (Zähler 0) an, bevor das Konto benutzbar ist; fehlt er später, warnt der Client
und behandelt das als Angriff, nicht als neues Konto. Spielt der Server einen älteren Kontozustand
zurück, verliert ein neues Gerät höchstens Stände, die jünger sind als dieser.

Der **Fingerabdruck des Firmen-Wurzelschlüssels** steht zusätzlich im **Schlüsselblock**, dem
Geheimtext unter AK mit den privaten Schlüsseln des Benutzers. Ohne Schlüsselblock kann kein Gerät
etwas entschlüsseln; der Server kann ihn also nicht weglassen, und jedes Gerät, das AK hat – über
Passkey, Passphrase, Recovery-Kit, neues Gerät oder Firmen-Recovery –, hat damit auch den geprüften
Wurzelschlüssel.

Entsperrte Schlüssel liegen nur im Speicher (in der Extension in `chrome.storage.session`), nie in
`localStorage`, IndexedDB, `chrome.storage.local` oder auf dem Server. In IndexedDB hält die Web-App
nur ihre Offline-Kopie aus Geheimtexten ([P-22](#p-22-offline-kopie)), in `chrome.storage.local` die
Extension nur den versiegelten Kontozustand ([P-03](#p-03-entsperren)).

## Protokolle

Jedes Protokoll nennt, welche Angriffe des Katalogs es abwehrt. „Restrisiko“ nennt ehrlich, was
bleibt.

### P-01 Konto anlegen

1. Der Client erzeugt AK, Secret Key, Konto-Salt, X-Wing- und Ed25519-Schlüssel.
2. Er verschlüsselt den Schlüsselblock (private Schlüssel und den Fingerabdruck des
   Wurzelschlüssels aus der Einladung, [P-08](#p-08-einladung); beim Inhaber den eigenen) und den
   ersten Kontozustand unter AK (F-01) und AK unter jedem Entsperr-Weg
   ([P-03](#p-03-entsperren)).
3. Er erzeugt das Recovery-Kit ([P-12](#p-12-recovery-kit)) und lässt es sichern, bevor das Konto
   benutzbar ist.
4. Zum Server gehen nur: Konto-ID, Konto-Salt, die Geheimtexte (Schlüsselblock, Kontozustand,
   verpackter AK), das Schlüsselbündel (F-06) und der öffentliche Anmelde-Schlüssel
   ([P-02](#p-02-anmelden)).

Die Firma legt der erste Inhaber an: mit dem Einrichtungs-Code, den der Betreiber in den
Einstellungen des Servers setzt (`KENNWORT_SETUP_CODE`, mindestens 16 Zeichen, nie im Log). Der Code
gilt für jede neue Firma, sodass ein Betreiber viele Firmen anlegen kann (Projektplan,
Entscheidungen); eine bestehende Firma öffnet er nie: Eine Firmen-ID, die es schon gibt, lehnt der
Server ab. Firmen-ID, Konto und Wurzelschlüssel entstehen auf dem Gerät; der
private Wurzelschlüssel liegt im Kontozustand des Inhabers, weitere Inhaber bekommen ihn verpackt
(K-304). Sein Zertifikat signiert der Inhaber selbst mit dem neuen Wurzelschlüssel. Der Server nimmt
die Geheimtexte einmal an und den Kontozustand danach nur mit dem nächsten Zähler.

Die Einrichtung fragt den Namen der Firma und den eigenen. Beide signiert das Gerät mit dem neuen
Wurzelschlüssel: den eigenen im Zertifikat (F-06 v2), den der Firma in der ersten Richtlinie (F-07
v2, Version 1, sonst die Standardregel). Die Richtlinie geht mit `POST /auth/setup` an den Server; er
legt sie zusammen mit der Firma an und nur, wenn sie zu dieser Firma gehört, Version 1 und keine
Firmen-Recovery hat und der mitgeschickte Wurzelschlüssel sie signiert hat. Der Kontozustand des
Inhabers merkt sich Version 1 schon beim Anlegen: Sagt der Server danach, es gebe keine Richtlinie,
lehnt der Client das ab und signiert keine zweite Version 1 ohne Namen.

Umgesetzt in `packages/core/src/account/` (anlegen, Kontozustand mit Zusammenführen, entsperren mit
Passphrase und Recovery Key), `apps/server/src/account/`, `apps/server/src/auth/setup.ts` und in der
Web-App in `apps/web/src/session/` und `apps/web/src/account/`; Anmelden und Entsperren mit der
Passphrase und die Aufrufe des Servers teilen Web-App und Extension in `packages/client/src/session/`.

**Wehrt ab:** E-10, E-18, E-24.

### P-02 Anmelden

Anmelden (beim Server) und Entsperren (der Schlüssel) sind getrennt; Anmelden gibt nur Zugang zu
Geheimtexten.

- **Passkey** über Better Auth (WebAuthn); derselbe Passkey kann zugleich per PRF entsperren.
- **OpenID Connect** ([P-25](#p-25-anmeldung-uber-openid-connect)): Der Anmeldedienst
  bestätigt nur, wer jemand ist. Er entschlüsselt nichts und gibt einem bestehenden Konto keine
  Sitzung.
- **Notweg Passphrase**: Aus `anmelden` (F-05) wird ein Ed25519-Schlüssel; der Server kennt nur
  dessen öffentlichen Teil und schickt eine Herausforderung. Die Passphrase und `p₁` verlassen nie
  das Gerät; was der Server speichert, lässt sich ohne den Secret Key nicht raten. Eine neue
  Passphrase ([P-03](#p-03-entsperren)) tauscht Salt und öffentlichen Teil; der alte Schlüssel
  meldet danach nicht mehr an.
- **Notweg Recovery Key** ([P-12](#p-12-recovery-kit)): Wer die Passphrase vergessen hat, hat auch
  den Schlüssel aus `anmelden` nicht. Darum gibt der Recovery Key einen eigenen Ed25519-Schlüssel:
  `kdf(recoveryKey, salt = leer, "kennwort/login-recovery/v1", konto-ID)`. Der Server kennt seinen
  öffentlichen Teil (hochgeladen mit den Geheimtexten); die Herausforderung nennt den Weg
  (`recovery`), und die Signatur hat einen eigenen Zweck (`login-recovery`), sodass sie nie als
  Anmeldung mit der Passphrase zählt und umgekehrt. Fehlversuche zählen für dieselbe Sperre.
- Rate-Limits je Adresse für Herausforderung, Antwort, das Annehmen einer Einladung und Better Auths
  Endpunkte (Passkeys). Die Adresse ist die der Verbindung; hinter einem Reverse Proxy
  (`KENNWORT_BEHIND_PROXY=true`) zählt der letzte Eintrag in `X-Forwarded-For` nur, wenn die
  Verbindung aus einem Loopback- oder privaten Proxy-Netz kommt (genau ein Proxy). IPv4- und
  IPv6-Adressen werden kanonisch normalisiert, sodass abweichende Schreibweisen keinen neuen Zähler
  bekommen. Herausforderung und Antwort zählen IPv6 je /64, weil jeder Anschluss mindestens so
  viele Adressen hat (RFC 6177). Ändernde `/api`-Anfragen mit Cookie-Kopfzeile prüft der Server
  zusätzlich gegen seinen eigenen Origin (`Sec-Fetch-Site`, `Origin`, `Referer`).
- **Sperre je Konto und Herkunft**: Nach fünf Fehlversuchen in 15 Minuten ist die Anmeldung an
  diesem Konto für diese Herkunft gesperrt, bis der älteste der fünf 15 Minuten her ist, auch für
  den richtigen Schlüssel. Das Konto selbst sperrt niemand: Wer nur die Konto-ID kennt (alle
  Kollegen sehen sie), verbraucht seine eigene Herkunft und hält weder die Person noch ihre Recovery
  auf. Die Herkunft ist, in dieser Reihenfolge:
    1. ein **bekanntes Gerät**: Die Anfrage nennt eine Geräte-ID ([P-04](#p-04-neues-gerat)), mit
       der sich dieses Konto angemeldet hat und die seither nicht abgemeldet wurde. Die ID kennen
       das Gerät, der Server und der Datenexport des Kontos selbst (P-28);
    2. eine **gültige Sitzung** dieses Kontos, die die Anfrage mitbringt;
    3. sonst die **Adresse** wie bei den Rate-Limits (nie ein `X-Forwarded-For`, das nicht der
       eigene Proxy angehängt hat; IPv6 je /64). Der Server speichert von ihr nur einen HMAC mit
       seinem Geheimnis.

  Ein bekanntes Gerät und eine Sitzung zählen für sich: Wer dieselbe Adresse hat (NAT im Büro, ein
  /64, ein Proxy vor allen), sperrt sie nicht aus, und eine erfundene Geräte-ID oder die Sitzung
  eines anderen Kontos führt nicht aus der eigenen Adresse heraus. Eine gelungene Anmeldung löscht
  nur die Fehlversuche ihrer eigenen Herkunft. Erreicht eine Herkunft die Grenze, bekommt das Konto
  die Mitteilung `sign-in-failed` ([P-24](#p-24-mitteilungen-und-web-push)). Die Bestätigung beim
  Löschen des Kontos ([P-28](#p-28-konto-loschen-und-daten-herunterladen)) zählt genauso, für ihr
  Gerät oder ihre Sitzung. Die Tabelle der Fehlversuche bleibt begrenzt: Zeilen, die älter als 15
  Minuten sind, gehen beim nächsten Fehlversuch, und über 50 000 Zeilen hinaus die ältesten.

  **Restrisiko:** Die Sperre bremst je Herkunft, nicht je Konto, und das Fenster gleitet: Mehr als
  fünf Antworten in 15 Minuten prüft der Server für eine Herkunft nie, aber wer darunter bleibt
  (vier in 15 Minuten), wird nie gesperrt und löst keine Mitteilung aus. Wer viele Adressen hat,
  bekommt je Adresse fünf Versuche in 15 Minuten; das Raten scheitert am Schlüssel aus `anmelden`,
  der ohne den Secret Key (128 Bit) nicht zu raten ist. Eine Obergrenze je Konto gibt es bewusst
  nicht: Sie wäre wieder eine Sperre, die Dritte auslösen. Ein neues Gerät ohne Sitzung kann weiter
  aussperren, wer seine Adresse teilt, für 15 Minuten; hinter einem Proxy, den
  `KENNWORT_BEHIND_PROXY` nicht nennt, teilen alle eine Adresse. Wer eine Geräte-ID erfährt (vom
  Gerät selbst, aus der Datenbank oder aus einem Datenexport des Kontos), bekommt deren fünf
  Versuche dazu und kann dieses Gerät für 15 Minuten aussperren. Und wer über 50 000 Fehlversuche in
  15 Minuten aufbringt, verdrängt die ältesten Zähler; die Rate-Limits je Adresse halten das teuer.
- Ein unbekanntes Konto bekommt eine Herausforderung mit einem gleichbleibenden
  Schein-Salt, sodass sich Konten nicht erfragen lassen. Auch eine Einladung verrät nichts über
  Konten: Erst das gültige Token, dann die Frage, ob die Konto-ID schon vergeben ist.
- Eine Herausforderung bekommt jeder, auch ohne Konto, und jeder Fehlversuch hinterlässt eine
  Zeile. Abgelaufene Herausforderungen und Fehlversuche, die für die Sperre nicht mehr zählen,
  löscht der Server deshalb beim Start und danach jede Stunde (`auth/cleanup.ts`); der Zähler im
  Speicher vergisst Adressen, die ein Fenster lang nicht mehr angefragt haben.
- **Sichtbar** für den Betreiber: Jeder Fehlversuch (`sign-in-failed`), die Sperre
  (`sign-in-locked`), jeder Versuch aus einer gesperrten Herkunft (`sign-in-while-locked`) und jedes
  erreichte Limit einer Route unter `/auth` (`rate-limited`, auch Better Auths eigenes) ist eine
  Log-Zeile `security` mit dieser Adresse, für fail2ban
  ([Verwaltung](verwaltung.md#sicherheits-log)); `KENNWORT_LOG_ADDRESSES=false` lässt die Adresse
  weg. Die Zeile nennt nur, was der Server selbst gewählt oder geprüft hat: einen festen
  Ereignisnamen, die Adresse aus der Regel oben (nie ein fremdes `X-Forwarded-For`), die ID eines
  Kontos, das es gibt, und den Pfad der Route. Was jemand als Kontonamen schickt, steht nie darin:
  Es könnte eine vertippte Passphrase sein oder eine gefälschte Zeile. Jede Log-Zeile ist eine
  Zeile JSON, auch die Fehlermeldungen von Better Auth, die einen `Origin` oder eine `callbackURL`
  aus der Anfrage nennen; Zeilenumbrüche in einem Wert, auch U+0085, U+2028 und U+2029, werden
  maskiert, und Ereignis und Adresse stehen vor allem, was ein Client beeinflusst. So kann niemand
  eine fremde Adresse ins Log schreiben und sperren lassen. Die Anmeldung nimmt nur JSON an
  (`Content-Type: application/json`); das schickt ein Browser nicht ungefragt an eine fremde Seite,
  sodass keine Webseite den Browser ihrer Besucher einen Fehlversuch unter deren Adresse schreiben
  lassen kann. Ein erreichtes Limit kann sie so auslösen, deshalb zählt der Filter in
  [Verwaltung](verwaltung.md#sicherheits-log) nur `sign-in-failed`.
- **Sichtbar** für Inhaber und Admins: Die Sperre steht als `sign-in-locked` im Audit-Log
  ([P-20](#p-20-audit-log)), höchstens einmal je Konto in 15 Minuten und ohne Adresse, denn die
  Kette lässt sich später nicht kürzen. Das Fenster der Sperre gleitet: Sind vier Fehlversuche
  darin, sperrt jeder weitere neu; ohne die Grenze schriebe dann jeder Versuch einen Eintrag. Auch eine falsche Passphrase beim Löschen des Kontos zählt mit.

Umgesetzt in `apps/server/src/auth/` und `apps/server/src/app.ts` (Better Auth mit Passkeys,
Bearer-Sitzungen und den gemeinsamen Grundwerten aus `@speicherstadt/auth-baseline` – 20/min
Ratenbegrenzung, gesperrtes `/update-user` und `/change-email`, keine implizite Kontoverknüpfung,
keine gespeicherten Anbieter-Tokens –, `@speicherstadt/auth-security` für Client-IP,
Einrichtungs-Code und Origin-Prüfung, Anmelde-Schlüssel, Einladungen; `security-events.ts` für
Log und Audit-Eintrag) und `packages/core/src/auth/sign-in.ts` (die Seite des Geräts).

**Wehrt ab:** E-24, E-27, E-03.

### P-03 Entsperren

| Weg | Schlüssel, unter dem AK liegt |
| --- | --- |
| Passkey | `kdf(prf, credSalt, "kennwort/unlock-passkey/v1", credential-ID)`; `prf` ist die Ausgabe der WebAuthn-PRF-Erweiterung für das zufällige `credSalt` (32 Byte) dieses Passkeys |
| Passphrase | `entsperren` aus F-05 |
| Recovery-Kit | der Recovery Key ([P-12](#p-12-recovery-kit)) |
| Firmen-Recovery | F-02 an den Firmen-Recovery-Schlüssel ([P-13](#p-13-firmen-recovery)) |

Der Client lädt den passenden Geheimtext, leitet den Schlüssel ab und entschlüsselt AK; die AAD
nennt Konto und Weg, ein Geheimtext eines anderen Kontos oder Wegs scheitert. Welche Wege es gibt,
bestimmt der Client aus seinem letzten bekannten Stand: Ein neuer Weg, den der Server meldet, gilt
erst, wenn ein entsperrtes Gerät ihn angelegt hat (E-01, E-03). Nach Leerlauf sperrt der Client
und löscht alle Schlüssel aus dem Speicher; die Web-App nach zehn Minuten ohne Tastendruck oder
Klick, und beim Sperren überschreibt sie AK.

Nach dem Sperren wird nichts mehr mit AK versiegelt. Die Schritte, die nach einem Warten auf den
Server oder den Authenticator mit AK versiegeln oder aus ihm ableiten (Kontozustand schreiben,
Schlüsselblock nach einem Wechsel der Wurzel, Passkey einrichten, Hinterlegung für die
Firmen-Recovery, neuer Tresor), prüfen danach, ob AK überschrieben ist, und brechen ab, ohne etwas
hochzuladen. Dazu lehnen alle Funktionen, die mit AK versiegeln, öffnen oder ihn weitergeben
(Kontozustand, Schlüsselblock, Verpackung für Passkey, Passphrase und Recovery Key, Einladung,
Kopplungspaket, Hinterlegung, Notfallzugriff), einen Schlüssel aus lauter Nullen ab.

Das Gerät merkt sich Konto-ID und Secret Key (in der Web-App im `localStorage`, in der Extension in
`chrome.storage.session` bis zum Schließen des Browsers, nicht auf der Platte), nie die Passphrase
und nie AK. Antwortet
der Server nicht, entsperrt die Web-App aus ihrer Offline-Kopie ([P-22](#p-22-offline-kopie)); die
Extension hat keine, sie braucht den Server. Der Secret Key ist der zweite Faktor gegen einen
Server, der Passphrasen errät: Wer nur die Daten des Servers hat, muss 128 Bit Secret Key
mitraten. Wer das Gerät hat, braucht weiter die Passphrase.

In der Extension (K-402) lebt das Popup nur, solange es offen ist. Darum liegen AK und das
Sitzungs-Token in `chrome.storage.session` (nur für die Extension selbst, `TRUSTED_CONTEXTS`), und ein
Alarm des Browsers trägt die Sperrzeit: Klingelt er, löscht der Service Worker beide. Ein neues Popup
nimmt sie nur, solange der Alarm noch läuft, und öffnet mit AK den Schlüsselblock und den
Kontozustand neu aus den Geheimtexten des Servers. Beim Sperren überschreibt das Popup AK im Speicher.
Entsperrt wird mit demselben Code wie in der Web-App (`packages/client/src/session/unlock.ts`).

**Was die Extension auf der Platte hält.** Genau einen Eintrag in `chrome.storage.local`
(`kennwort-state`): den Kontozustand, den sie zuletzt gesehen oder geschrieben hat, unter AK
versiegelt, und seinen Zähler. Das ist ein F-01-Geheimtext im selben Format und unter demselben
Schlüssel wie der, den der Server hält und den die Web-App in ihrer Offline-Kopie und die CLI in
`state.json` behalten. Im Klartext liegt damit kein Schlüssel auf der Platte; versiegelt liegt dort
alles, was im Kontozustand steht (Schlüsselhierarchie oben): neben den Prüfständen auch die Hosts
von „Nie für diese Seite“, beim Inhaber der private Wurzelschlüssel der Firma (P-07) und bei
mehreren Firmen die Zugänge zu den weiteren (`linked`, P-27: Konto-ID, Secret Key und die erzeugte
Passphrase). Nichts davon öffnet ohne AK, und AK gibt es nur mit Passphrase und Secret Key, die
beide nicht auf der Platte liegen. Er bleibt über
das Sperren und über einen Neustart des Browsers, und die Extension führt ihn bei jedem Entsperren
und jedem Öffnen des Popups in den Kontozustand ein, den der Server liefert
(`packages/client/src/session/kept-state.ts`, wie Web-App und CLI): Ein älterer, den der Server
zurückspielt, wirft sie nicht zurück (E-07, E-13). Konto-ID, Secret Key, Geräte-ID, AK und
Sitzungs-Token bleiben in `chrome.storage.session` und sind nach einem Neustart weg; ob Konto-ID und
Secret Key wie in der Web-App auf dem Gerät bleiben dürfen, ist nicht entschieden (Issue #189).
Den Bereich nennt eine einzige Datei (`apps/extension/src/disk-state.ts`), genau einmal; was sie
herausgibt, nimmt nur diesen Eintrag aus Zähler und Geheimtext an. Die Regel gegen Speicher auf der
Platte (`apps/extension/build/storage-rules.ts`) lässt genau diese eine Stelle zu, im Quelltext und
im fertigen Bundle. Anders als der Sitzungsbereich ist `chrome.storage.local` für die Content
Scripts der Extension von Haus aus offen. Die Extension bittet den Browser bei jedem Entsperren und
jedem Öffnen des Popups, ihn zu schließen (`setAccessLevel`), bevor sie den Eintrag schreibt; wo der
Browser das für diesen Bereich nicht kann (Firefox, Chrome und Edge vor 140, Safari vor 27.2, unten
„Je Browser“), bleibt er offen, und ein Fehlschlag hält das Schreiben nicht auf. Ein Content Script der Extension, oder wer dessen Prozess übernimmt, kann den
Eintrag dort lesen, löschen oder durch eine ältere Kopie ersetzen; mehr als den Geheimtext bekommt
es nicht.

Was das abwehrt und was nicht:

- **Abgewehrt:** Der Server liefert nach einem Sperren oder einem Neustart des Browsers einen
  älteren Kontozustand, und `chrome.storage.local` ist, wie die Extension es hinterlassen hat. Das
  leistet das Zusammenführen, nicht der Zähler: Je Feld gewinnt der höhere Stand, ein Widerspruch
  (anderer Wurzelschlüssel, anderes Bündel, anderer Hash an derselben Stelle eines Logs) ist ein
  Angriff. Die Extension lehnt einen Kontozustand nicht ab, weil sein Zähler niedriger ist.
  Zusammengeführt wird auch beim Schreiben des Eintrags: Popup, Inline-Menü und Leiste führen ihren
  Stand mit dem vorhandenen Eintrag zusammen, statt ihn zu ersetzen, eins nach dem anderen (Web
  Locks), sodass keins zurücknimmt, was ein anderes zuvor gesehen hat, auch wenn der Server ihm
  noch den älteren Stand liefert. Ebenso die Tabs der Web-App mit ihrer Offline-Kopie und die
  Befehle der CLI mit `state.json`. Zwei Grenzen: Wird gesperrt, bevor der Server ein Schreiben
  beantwortet hat, ist AK überschrieben und nichts lässt sich zusammenführen; dann bleibt der
  vorhandene Eintrag (ohne einen wird nichts abgelegt, unter dem überschriebenen Schlüssel wird
  nichts versiegelt), und den geschriebenen Stand liefert der Server beim nächsten Entsperren. Und
  wo es keine Web Locks gibt (eine Seite ohne sicheren Kontext; zwei Befehle der CLI, die nur ohne
  Pause lesen und schreiben), kann von zweien, die im selben Augenblick schreiben, einer ersetzen,
  was der andere in diesem Augenblick abgelegt hat.
- **Was der Zähler leistet:** Er steht in der AAD des Geheimtexts. Ein gemerkter Geheimtext unter
  einem anderen Zähler oder von einem anderen Konto öffnet nicht und zählt als keiner; und der
  Server nimmt einen Kontozustand nur unter dem nächsten Zähler an, sodass zwei Geräte einander
  nicht überschreiben. Frische beweist er nicht: Geheimtext und Zähler eines älteren Stands passen
  weiter zusammen.
- **Nicht abgewehrt, Eintrag weg:** Ist `kennwort-state` gelöscht (Extension entfernt und neu
  installiert, anderes Profil, „Anderes Konto“, ein anderes Konto verbunden; das Löschen der
  Browser-Daten lässt den Speicher einer Extension in Chrome, Edge und Firefox stehen) oder beschädigt, ist die Extension ein
  neues Gerät: Liefert der Server dann einen älteren
  Kontozustand, verliert sie die Stände, die jünger sind als dieser.
- **Nicht abgewehrt, Eintrag zurückgesetzt:** Wer die Platte beschreiben kann, legt eine ältere Kopie
  des Eintrags zurück. Zusammen mit einem Server, der dazu passend zurückspielt, wirft das die
  Extension auf diesen älteren Stand zurück. Einen Zähler, den jemand mit Schreibzugriff auf das
  Profil nicht zurückdrehen kann, hat ein Browser nicht; dasselbe gilt für die Offline-Kopie der
  Web-App und `state.json` der CLI.
- **Sichtbar auf der Platte:** der Zähler (wie oft das Konto seinen Kontozustand geschrieben hat) und
  die Größe des Geheimtexts, nicht sein Inhalt und nicht, zu welchem Konto oder Server er gehört.

Getestet in `apps/extension/src/account/popup-restart.test.ts` (nach einem Neustart, also leerem
Sitzungsbereich, wirft ein Server, der den älteren Kontozustand liefert, die Extension nicht zurück;
auf der Platte liegt nur der Eintrag aus Zähler und Geheimtext; die beiden nicht abgewehrten Fälle
sind als Tests festgehalten), `apps/extension/src/account/popup-account.test.ts` (Popup und Menü
schreiben, auch gleichzeitig, ohne einander zurückzunehmen), `apps/extension/src/disk-state.test.ts`
und `apps/extension/src/storage-guard.test.ts`; für Web-App und CLI
`apps/web/src/offline/local-copy.test.ts` und `apps/cli/src/state-file.test.ts`.

**Entsperren mit Passkey (K-707).** Entsperrt richtet ein Gerät unter **Einstellungen → Entsperren
mit Passkey** einen Passkey ein: Es meldet ihn bei Better Auth an (WebAuthn, Attestation „none“) und
fragt dabei die PRF-Erweiterung für ein zufälliges `credSalt` (32 Byte) dieses Passkeys ab (WebAuthn
Level 3, `prf.eval.first`; gibt die Registrierung nur `enabled` zurück, folgt eine zweite Zeremonie
für denselben Passkey). Mit der PRF-Ausgabe versiegelt es AK nach der Tabelle oben
(`sealAccountKey`, Weg `passkey`, die Credential-ID in der AAD) und überschreibt sie gleich danach.
Zum Server gehen nur die Credential-ID und der versiegelte AK (`PUT /api/account/unlock-passkeys`,
73 Byte, nur für einen Passkey dieses Kontos und nur einmal); der Kontozustand nennt den Passkey mit
seinem `credSalt` und dem Datum (`passkeys`, mit Grabstein beim Entfernen wie `linked`). Das Gerät
merkt sich neben Konto-ID und Secret Key die Credential-ID und das `credSalt` (`kennwort-passkey`
im `localStorage`), beides kein Geheimnis; der Server kennt das `credSalt` nicht. Die Anmeldung mit
dem Passkey (P-02) und das Entsperren sind eine Zeremonie: Der Sperrbildschirm bietet **Mit Passkey
entsperren** nur für das Konto, das das Gerät kennt, fragt genau diesen Passkey mit PRF für sein
`credSalt` an, meldet sich mit der Antwort bei Better Auth an, lädt die Geheimtexte und öffnet AK.
Danach muss der Kontozustand diesen Passkey mit genau diesem `credSalt` nennen, und nach dem
Zusammenführen mit dem Kontozustand, den das Gerät behalten hat, immer noch; sonst bleibt es
gesperrt und vergisst den Passkey (E-01, E-03, E-07). Passphrase und Secret Key bleiben daneben.

- **Was nie zum Server geht:** die PRF-Ausgabe, AK und alles daraus Abgeleitete. Die Antwort an
  Better Auth schreibt der Client selbst (`packages/client/src/session/webauthn-json.ts`), mit leeren
  `clientExtensionResults`: `toJSON()` des Browsers trüge die PRF-Ausgabe mit.
- **Ohne PRF** (Browser oder Authenticator): Fehlt nach der Registrierung jede PRF-Antwort, bricht der
  Client ab, bevor der Server etwas angemeldet hat; der Passkey bleibt nur auf dem Authenticator und
  öffnet nichts. Scheitert ein späterer Schritt (Speichern des versiegelten AK, Kontozustand), löscht
  der Client den Passkey wieder.
- **Entfernen:** zuerst aus dem Kontozustand, dann auf dem Server mit dem versiegelten AK
  (`DELETE /api/account/unlock-passkeys/:credentialId`, löscht den Passkey bei Better Auth und über
  `ON DELETE CASCADE` den versiegelten AK).
- **Passphrase und AK:** AK bleibt bei einer neuen Passphrase, ob in den Einstellungen geändert
  (unten) oder nach dem Recovery Key (P-12), derselbe, der Passkey entsperrt weiter. Neue Schlüssel (P-12, `PUT /api/account/rekey`) löschen alle Passkeys
  des Kontos und damit jeden versiegelten AK; das erneuernde Gerät vergisst seinen Passkey, die
  anderen spätestens beim nächsten Versuch.
- **Herkunft:** Die Web-App erlaubt WebAuthn nur sich selbst (`Permissions-Policy`), und Better Auth
  prüft Origin und rpId. Der Passkey gilt darum nur, wenn die Web-App vom Server selbst kommt.

Umgesetzt in `packages/core/src/account/passkeys.ts` und `passkey-unlock.ts`,
`packages/client/src/session/passkey-unlock.ts`, `apps/server/src/account/unlock-passkeys.ts` und
`apps/web/src/session/passkey.ts`.

**Restrisiko:** Wer Gerät und Authenticator zugleich hat, entsperrt ohne Passphrase; das ist der
Zweck, die Sperrzeit gilt wie sonst. Ein Server, der den versiegelten AK und den Kontozustand von vor
dem Entfernen zurückspielt, öffnet einem Gerät ohne behaltenen Kontozustand, das das `credSalt` noch
kennt, das Konto mit diesem Passkey – mit dem echten AK, nicht mit einem untergeschobenen. Ein Gerät,
das nach neuen Schlüsseln nicht neu gekoppelt wurde, sieht wie bei der Passphrase alte Stände. Die
Extension kann sich als Passkey-Anbieter vor die Zeremonie stellen (K-406); ein dort gespeicherter
Passkey hat kein PRF und endet in der Meldung ohne PRF.

**Passphrase ändern (#185).** Unter **Einstellungen → Konto → Passphrase ändern** fragt das
entsperrte Gerät die aktuelle Passphrase und die neue zweimal ab. Für die neue gilt die Regel jeder
neuen Passphrase ([Konto und Entsperren](konto.md#passphrase-andern);
`apps/web/src/account/passphrase-rule.ts`, mit der Liste häufiger Passwörter, gegen die auch „Zum
Ändern“ prüft, und wenigen deutschen dazu), überall, wo eine Passphrase entsteht: P-01, Einladung
(P-08), P-12, P-13 und P-25.

1. **Das Gerät** (`changePassphrase` in `packages/core/src/account/change-passphrase.ts`) lädt die
   Geheimtexte, öffnet mit der aktuellen Passphrase den verpackten AK des Servers und nimmt ihn nur,
   wenn es der AK des offenen Kontos ist. Es erzeugt ein neues Konto-Salt, leitet aus der neuen
   Passphrase und dem bisherigen Secret Key `entsperren` und `anmelden` ab (F-05), verpackt AK neu
   (F-01, Weg `passphrase`) und schreibt in den Kontozustand, zusammengeführt mit dem des Servers
   und mit dem nächsten Zähler, den Namen des abgelösten Geheimtexts:
   `SHA-512/256(enc("kennwort/retired-unlock/v1", verpackter AK))`.
2. **Der Beweis:** Der Ed25519-Schlüssel aus `anmelden` der *aktuellen* Passphrase signiert
   `sign("passphrase-change", konto-ID, salt, anmelde-pk, verpackter AK, kontozustand, zähler)`
   (F-03). Eine Sitzung allein, etwa ein gestohlenes Token, tauscht nichts; der Zweck trennt die
   Signatur von jeder Anmeldung, und nach dem Tausch gilt sie nicht noch einmal, weil der Server
   dann den neuen Anmelde-Schlüssel hält.
3. **Der Server** (`PUT /api/account/passphrase`, `apps/server/src/account/passphrase.ts`) prüft den
   Beweis gegen den Anmelde-Schlüssel, den er hält, und ersetzt in einer Transaktion verpackten AK,
   Salt, Anmelde-Schlüssel und Kontozustand, nur auf dem Zähler, den er hält (sonst `409`, das
   Gerät führt zusammen und beginnt neu), und schreibt in derselben Transaktion `passphrase-changed`
   ins Audit-Log (P-20). Der Geheimtext unter dem Recovery Key, der Schlüsselblock, die Passkeys
   und die Sitzungen des Kontos bleiben: AK ist derselbe.
4. **Die Geräte:** Das ändernde Gerät ersetzt den verpackten AK in seiner Offline-Kopie (P-22). Die
   anderen behalten ihre Sitzung; beim nächsten Entsperren lehnt der Server den alten
   Anmelde-Schlüssel ab, und sie fragen nach der neuen Passphrase. Ein Gerät, das offen blieb,
   erfährt den Wechsel mit dem nächsten Kontozustand, den es schreibt, und holt die Geheimtexte
   für seine Offline-Kopie neu (`followingPassphrase` in `apps/web/src/session/state-changes.ts`):
   Sonst läge dort der abgelöste verpackte AK neben einem Kontozustand, der ihn ablehnt.
5. **Ohne Antwort:** Bleibt die Antwort des Servers auf den Tausch aus, fragt das ändernde Gerät,
   was er hält: Der neue verpackte AK heißt geändert, ein anderer nicht. Antwortet er auch darauf
   nicht, sagt das Gerät, dass offen ist, welche Passphrase gilt
   (`packages/client/src/account/passphrase.ts`).

**Rollback-Schutz.** Ein Server, der nach dem Wechsel wieder den abgelösten verpackten AK mit dem
alten Salt ausliefert und die alte Anmeldung annimmt, ließe die alte Passphrase weiter öffnen. Darum
öffnet `unlockWithPassphrase` nichts, wenn der Kontozustand den Geheimtext, aus dem AK kam, als
abgelöst nennt (`rolled-back`), und jeder Client fragt nach dem Zusammenführen mit dem Kontozustand,
den das Gerät behalten hat, noch einmal (`playedBack` in `packages/client/src/session/unlock.ts`;
Web-App, Extension und Kommandozeile): Spielt der Server auch den alten Kontozustand zurück, nennt
der behaltene den Geheimtext weiter. Ebenso fragt `changePassphrase`, bevor es die zurückgespielte
Passphrase als aktuelle nimmt. Die Namen wachsen nur; zwei Stände werden als Vereinigung
zusammengeführt. Das Gerät bleibt gesperrt und sagt, dass die Passphrase abgelöst wurde (E-07). Den
AK aus einem zurückgespielten Geheimtext überschreibt es im Speicher.

Kein Format der Geheimtexte ändert sich: Der verpackte AK ist F-01 mit F-05. Neu sind das
Feld `retiredUnlock` im Kontozustand (fehlt es, ist es leer), der Name eines abgelösten Geheimtexts
und der Zweck `passphrase-change`; ihre Tests rechnen Hash und Signatur mit `node:crypto` nach
(`packages/core/src/account/change-passphrase.test.ts`).

**Restrisiko der Passphrase-Änderung:** Weil AK derselbe bleibt, öffnet ihn ohne jeden Client, wer
die alte Passphrase und den Secret Key kennt und den abgelösten Geheimtext hat – der Server, ein
Dieb der Datenbank von vorher, eine Offline-Kopie; davor schützt erst die Erneuerung der Schlüssel
(P-12). Ein anderes Gerät, das seit dem Wechsel keine Verbindung hatte, öffnet seine Offline-Kopie
mit der alten Passphrase, bis es wieder mit dem Server entsperrt hat. Eines, das offen blieb und
den Wechsel erfahren hat, öffnet sie nur mit der neuen; bricht seine Verbindung ab, bevor es die
Geheimtexte neu geholt hat, öffnet sie mit keiner, bis es wieder mit dem Server entsperrt. Ein
Gerät ohne behaltenen Kontozustand, oder eines, das seit dem Wechsel weder entsperrt noch den
Kontozustand geschrieben hat, erkennt einen Server nicht, der Geheimtext, Salt und Kontozustand von vor dem
Wechsel zusammen zurückspielt. Eine neue Passphrase nach dem Recovery Key (P-12) trägt den
abgelösten Geheimtext nicht in den Kontozustand ein. Ein Client von vor dieser Version kennt das
Feld `retiredUnlock` nicht und lässt es weg, wenn er den Kontozustand zurückschreibt; Geräte, die
ihren Kontozustand behalten haben, führen es wieder ein.

Die Mobile-App entsperrt wie die Web-App; auch für das Ausfüllen unter Android (K-802) legt sie
keinen Schlüssel hinter Biometrie im Keystore ab ([P-17](#p-17-ausfullen)).

Die Kommandozeile (K-606) entsperrt je Befehl und hält keinen Schlüssel zwischen zwei Aufrufen:
Jeder Befehl meldet sich an, entsperrt, prüft, meldet die Sitzung am Ende ab und überschreibt AK.
Auf der Platte liegen nur Server, Konto-ID, Secret Key und Geräte-ID (`device.json`) und der
Kontozustand unter AK versiegelt (`state.json`), beide nur für den Besitzer lesbar (0600); den
Kontozustand führt sie wie Web-App und Extension in jeden ein, den der Server liefert
(`packages/client/src/session/kept-state.ts`). Die Passphrase kommt vom Terminal ohne Echo oder mit
`--passphrase-stdin` aus stdin, nie aus einem Argument oder einer Umgebungsvariablen.

**Wehrt ab:** E-01, E-03, E-18.

### P-04 Neues Gerät

1. Das neue Gerät erzeugt ein Einmal-Schlüsselpaar (X-Wing), meldet den öffentlichen Schlüssel beim
   Server an (`POST /auth/pairings`) und bekommt eine Kopplungs-ID und ein Abfrage-Token, von dem
   der Server nur einen Hash behält. Es zeigt einen QR-Code mit Kopplungs-ID, dem Fingerabdruck
   des Schlüssels – `SHA-512/256(enc("kennwort/fp-device/v1", pk))` – und einem zufälligen
   Kopplungs-Geheimnis `r` (32 Byte), das nie zum Server geht. Der Schlüssel selbst (1216 Byte)
   passt nicht gut in einen QR-Code; der Fingerabdruck bindet ihn ebenso. Unter dem QR-Code steht
   der **Gerätecode** aus `SHA-512/256(enc("kennwort/device-entry/v1", pk, r))`, die ersten vier
   Byte als Zahl modulo 10⁶, sechsstellig.
2. Ein entsperrtes Gerät scannt ihn, lädt den Schlüssel vom Server und nimmt ihn nur, wenn sein
   Fingerabdruck zu dem im QR-Code passt; so kommt der Schlüssel am Server vorbei, ohne dass er ihn
   tauschen kann.
3. Bevor es irgendetwas verpackt, verlangt es die Zustimmung der Person: Der Dialog sagt in einem
   Satz, dass das andere Gerät das ganze Konto bekommt und vor ihr liegen muss, und verlangt den
   Gerätecode, den sie vom neuen Gerät abliest und eintippt, und ihre Passphrase. Den Code rechnet
   das entsperrte Gerät aus `pk` und `r` nach. Die Passphrase prüft es selbst: Sie muss mit dem
   Secret Key des Geräts den versiegelten AK des Stammkontos öffnen, auch wenn eine weitere Firma
   offen ist ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten); geprüft wie beim
   Löschen des Kontos, [P-28](#p-28-konto-loschen-und-daten-herunterladen)); weder sie noch ein Schlüssel
   daraus verlässt das Gerät. Das gilt für jeden Weg, auf dem der Link in den Dialog kommt, ob
   geöffnet (`/link#…`) oder eingefügt. Ohne beides wird nichts verpackt und nichts gesendet
   (siehe „Ein fremder Link“ unten).
4. Dann verpackt es AK, Konto-ID, Secret Key und den Hash seines aktuellen Kontozustands
   (`SHA-512/256` über den versiegelten Kontozustand) an den Einmal-Schlüssel (F-02, Zweck `device`,
   Kontext `r`) und schickt das Paket an den Server. Verpackt wird das Stammkonto, auch wenn eine
   weitere Firma offen ist. Weil `r` in Schlüsselableitung und AAD
   eingeht, öffnet das neue Gerät kein Paket, das der Server selbst verpackt hat: Er kennt den
   Einmal-Schlüssel, aber nicht `r`, und kann so auch keinen passenden Vergleichscode erzwingen; die erste Antwort gilt, danach ändert sich die Kopplung
   nicht mehr. Der Secret Key reist mit, damit das neue Gerät später wie jedes andere mit der
   Passphrase entsperrt.
5. Der Server behält das Paket und nennt dem neuen Gerät bei der nächsten Abfrage nur den
   Vergleichscode (Zustand `answered`): `SHA-512/256(enc("kennwort/device/v1", pk, paket))`, die
   ersten vier Byte als Zahl modulo 10⁶, sechsstellig. Beide Geräte zeigen ihn – eine sichtbare
   zweite Prüfung neben `r`, diesmal vom entsperrten zum neuen Gerät. Erst wenn das entsperrte
   Gerät bestätigt (`POST /api/pairings/:id/confirm`, nur das Konto, das geantwortet hat), gibt die
   nächste Abfrage des neuen Geräts das Paket und eine Sitzung für dieses Konto heraus, einmal;
   danach ist die Kopplung gelöscht. Das neue Gerät nimmt das Paket nur, wenn es mit `r` öffnet und
   denselben Vergleichscode ergibt wie der, dem die Person zugestimmt hat: Den Code vor der
   Bestätigung hat nur der Server genannt. Es lädt den Kontozustand und nimmt ihn nur an, wenn sein
   Hash passt. Eine Kopplung gilt zehn Minuten; abgelaufene löscht der Server bei der nächsten
   Anmeldung eines Geräts, und er nimmt nur ein Paket genau der Größe eines Gerätepakets an.

**Ein fremder Link (Issue #175).** Eine Kopplung meldet jeder ohne Sitzung an; wer das tut, kennt
Einmal-Schlüssel, `r` und Abfrage-Token. Schickt er den Link oder QR-Code einem Mitglied, öffnet
sich „Gerät hinzufügen“ auf dem echten Origin, vorausgefüllt. Bis Issue #175 reichte dort ein Klick
auf „Verbinden“: Das Gerät verpackte AK und Secret Key an den Schlüssel des Angreifers, und der
Server gab das Paket schon vor der Bestätigung heraus; der Vergleichscode kam zu spät und schützte
nur noch die Sitzung. Ist der Angreifer der Server, öffnet AK zusätzlich den gespeicherten
Schlüsselblock. Die Abwehr, in der Reihenfolge, in der sie greift:

- **Gerätecode eintippen (Schritt 3).** Ein Klick reicht nicht mehr; ohne den Code verlässt nichts
  das Gerät. Das zählt auch gegen den Server als Angreifer, denn geprüft wird im Client, vor dem
  Verpacken. Der Code folgt aus `pk` und `r`, ist also kein Geheimnis vor dem, der den Link gemacht
  hat: Er kann ihn in seiner Nachricht mitschicken. Darum allein nicht genug.
- **Der Satz im Dialog.** Er steht vor dem Versand über dem Formular und nennt, was das andere Gerät
  bekommt (das ganze Konto), wo es sein muss (vor der Person) und was zu tun ist, wenn Link oder
  Code von jemand anderem kommen (abbrechen).
- **Passphrase (Schritt 3).** Wer Link und Code schickt, hat die Passphrase nicht, und ein
  Mitglied, das sie auf Zuruf eintippt, gäbe sie auch auf einer Phishing-Seite her. Sie wird immer
  verlangt: Ein eingefügter Link kommt genauso von außen wie ein geklickter, und der mitgeschickte
  Code hält den Angreifer in beiden Fällen nicht auf. Das Entsperren davor zählt nicht als diese
  Zustimmung: Es ist Gewohnheit, geschieht ohne den Satz im Dialog und geht auch mit einem
  Passkey. Wer mit der Kamera-App scannt und dabei auf ein gesperrtes Kennwort trifft, gibt die
  Passphrase deshalb zweimal ein.
- **Kein Paket vor `confirm` (Schritt 5).** Gegen jeden Angreifer außer dem Server: Auch wer die
  Person zu Code und Passphrase bringt, bekommt nichts, bevor sie zusätzlich „Code stimmt“ wählt,
  und der Dialog fragt dort, ob das neue Gerät denselben Code zeigt. Ein Server, der das Paket
  trotzdem früher herausgibt, kann es nicht öffnen (kein `r`).

Der Weg von außen bleibt: Der QR-Code ist ein Link, den die Kamera-App des entsperrten Geräts
öffnet. „Gerät hinzufügen“ liest ihn nicht selbst; den QR-Scanner der App (K-306,
`apps/web/src/qr/`) nutzen nur die Einmalcodes und der Import. Ohne `/link#…` bliebe nur, den Link
von Gerät zu Gerät zu kopieren. Ohne Passphrase käme nur ein Weg aus, bei dem die App selbst den
QR-Code des Geräts liest, das vor der Person liegt; den gibt es für die Kopplung heute nicht.

Restrisiko: Wer einem Mitglied den Link schickt und es dazu bringt, Gerätecode und Passphrase
selbst einzugeben und danach den Vergleichscode zu bestätigen, bekommt das Konto – wie jemand, dem
es Passphrase und Secret Key diktiert. Ist der Angreifer der Server, hat er das Paket schon,
sobald Code und Passphrase eingegeben sind. Die Angriffstests stehen in
`apps/server/src/adversary/pairing-attacks.test.ts` (kein Paket vor der Bestätigung, über HTTP),
`apps/web/src/pairing/pairing.test.ts` (ein Server, der jedes Paket sofort herausgibt, bekommt ohne
Code und Passphrase keins), `apps/web/src/account/add-device-page.test.tsx` und
`e2e/pairing.spec.ts` (das Opfer öffnet den Link und klickt „Verbinden“; das Opfer fügt Link und
Code ein).

Ein Gerät, das der Server ohne diesen Ablauf einträgt, hat keinen AK; ein neues Gerät übernimmt
mit dem Kontozustand auch den geprüften Wurzelschlüssel und muss niemandem beim ersten Kontakt
trauen. Die Geräteliste zeigt jedes
Gerät, abmelden widerruft dessen Sitzung.

Jedes Gerät schickt bei jeder Anfrage eine zufällige Geräte-ID (16 Byte, base64url, einmal erzeugt
und im `localStorage` gehalten) in `x-kennwort-device` und einen Namen aus dem Browser in
`x-kennwort-device-name`. Beides ist nicht geheim. Der Server hält pro Gerät und Konto genau eine
Sitzung: Eine neue Anmeldung löscht die frühere desselben Geräts. `GET /api/devices` listet die
gültigen Sitzungen des Kontos mit Name, Anmeldezeit, letzter Aktivität (jede Anfrage mit der
Sitzung schiebt sie weiter) und der eigenen markiert;
`DELETE /api/devices/:id` löscht eine Sitzung des eigenen Kontos, für fremde antwortet er 404.
Abmelden widerruft nur die Sitzung: Das Gerät kennt Konto-ID und Secret Key weiter und kann sich mit
der Passphrase neu anmelden. Den Zugang ganz entziehen erst Austritt und Schlüsselwechsel (K-307).
„Dieses Gerät abmelden“ löscht dazu Konto-ID und Secret Key vom Gerät.

Der Server merkt sich je Konto die Geräte-IDs, von denen es sich angemeldet hat (`known_devices`),
auch über das Ende der Sitzung hinaus. Meldet sich eine an, die er für das Konto nicht kennt – mit
Passphrase, Recovery Key, Passkey oder über eine Kopplung –, schreibt er der Person genau eine
Mitteilung `new-device` ([P-24](#p-24-mitteilungen-und-web-push)). Eine Anmeldung ohne oder mit
fehlerhafter Geräte-ID gilt jedes Mal als neu, sonst bliebe still, wer die Kopfzeile weglässt. Das
erste Gerät eines neuen Kontos (Firma anlegen, Einladung, Anmeldedienst) wird nur gemerkt. Meldet
ein anderes Gerät des Kontos eines ab, vergisst der Server dessen Geräte-ID wieder, gleich wie es
sich angemeldet hatte: Sonst bliebe jede weitere Anmeldung still, nachdem die Person ein fremdes
Gerät abgewiesen hat. Meldet ein Gerät sich selbst oder eine ältere eigene Sitzung ab, bleibt es
bekannt.

Die Geräte-ID wählt das Gerät selbst, und sie ist alles, woran der Server ein bekanntes erkennt:
Wer die ID eines bekannten Geräts hat, meldet sich als dieses an. Der Server gibt sie deshalb in
keiner Antwort heraus; der Datenexport des Kontos
([P-28](#p-28-konto-loschen-und-daten-herunterladen)) nennt nur ihre SHA-256-Prüfsumme. Die
Mitteilung meldet verlässlich nur die **erste** Anmeldung eines fremden Geräts, von jemandem, der
Passphrase und Secret Key oder das Kit hat. Wer einmal angemeldet war, kann still wiederkommen,
unter der eigenen ID, wenn er sich selbst abgemeldet hat, bevor die Person es tut. Ihn schließt
erst die [Erneuerung der Schlüssel](konto.md#schlussel-erneuern) aus, zu der die Mitteilung rät.

Das Gerät, vor dem die Mitteilung warnt, hat im selben Augenblick eine Sitzung des Kontos und
könnte die Mitteilung sonst selbst entfernen. Eine Mitteilung `new-device` ist deshalb sieben Tage
lang **gehalten**. Wer in dieser Zeit eine gehaltene als gelesen markieren oder löschen darf, hängt
an der **ältesten** gehaltenen Mitteilung des Kontos:

| Sitzung | darf eine gehaltene Mitteilung entfernen |
| --- | --- |
| eines Geräts, das das Konto schon vor der ältesten gehaltenen Mitteilung kannte | ja, jede |
| eines Geräts, vor dem eine gehaltene Mitteilung warnt, oder das nach der ältesten bekannt wurde – auch eines, das von einem anderen abgemeldet wurde und sich neu angemeldet hat | nein, keine, auch nicht die über spätere Geräte |
| ohne Geräte-ID | nein, keine |
| jede, wenn die Mitteilung älter als sieben Tage ist | ja: Sie ist nicht mehr gehalten |

Die älteste gehaltene Mitteilung endet auf zwei Wegen: nach sieben Tagen, damit niemand, dem nur
ein neues Gerät geblieben ist, sie für immer behält, oder wenn ein Gerät aus der ersten Zeile sie
löscht – das ist das Wort der Person, dass das neue Gerät ihres ist; als gelesen markieren genügt
dafür nicht. Danach ist die nächste die älteste. Ein neues Gerät zählt also erst als bekannt, wenn
seine eigene Mitteilung und jede ältere sieben Tage alt oder so gelöscht ist; bis dahin räumt es
auch die Mitteilungen späterer Anmeldungen nicht ab, die es selbst auslösen kann. Mitteilung und
Gerät tragen denselben Zeitpunkt, damit ein Gerät nie vor seiner eigenen Mitteilung bekannt ist.

Auch sonst entfernt nichts eine gehaltene Mitteilung: Die Obergrenze von 200 Mitteilungen je Konto
zählt gehaltene für sich und löscht von ihnen nie die älteste, nur die mittleren; die Liste zeigt
die älteste immer, dazu die neuesten. Sonst begrübe das neue Gerät die Mitteilung unter solchen,
die es selbst auslöst (Abrufe eigener Einmal-Links, weitere Anmeldungen). „Alle gelesen“ lässt
gehaltene aus, und das Gerät zeigt sie mit dem Grund, warum sie bleiben. Jede Anmeldung eines
unbekannten Geräts schreibt weiter ihre eigene Mitteilung; zusammengefasst werden sie nicht. Ein
bösartiger Server kann die Mitteilung weglassen (Restrisiko von P-24).
Umgesetzt in `apps/server/src/auth/devices.ts`, `apps/server/src/notifications/held.ts` und
`apps/web/src/frame/devices-section.tsx`.

Was die Seiten der Web-App vom Server laden (Geräte, Mitglieder, Richtlinie), hält
TanStack Query (`apps/web/src/queries.ts`): ein Cache je geöffnetem Konto, nur im Speicher, ohne
Persister, beim Sperren geleert. Die Schlüssel der Abfragen nennen nur die Daten, nie ein Token,
einen Schlüssel oder ein Geheimnis; das Token kommt beim Laden aus der Sitzung.

Umgesetzt in `packages/crypto/src/device.ts` (Fingerabdruck, Gerätecode, Vergleichscode),
`packages/core/src/account/pairing.ts` (Paket, erste Entsperrung),
`apps/server/src/auth/pairings.ts` und in der Web-App in `apps/web/src/pairing/` (die Zustimmung
in `consent.ts`). Das Gerätepaket (F-02) und der Vergleichscode sind dieselben wie vor Issue #175;
neu ist nur die Bezeichnung `kennwort/device-entry/v1` des Gerätecodes mit eigenen Testvektoren
(`packages/crypto/src/device.test.ts`). Der QR-Code ist ein
Link auf `/link` des Servers mit ID, Fingerabdruck und `r` im Fragment: Die Kamera-App des
entsperrten Geräts öffnet ihn, die App liest das Fragment einmal vor dem ersten Rendern und entfernt
es sofort aus Adresse, Verlauf und dem Zustand des Routers (`takeStartFragment` in
`apps/web/src/navigation.ts`), ebenso beim Link des Notfall-Kits auf `/unlock` und bei der
Einladung auf `/invite` ([P-08](#p-08-einladung)); der Link lässt sich auch einfügen. Öffnet jemand
einen solchen Link in dem Tab, der schon auf derselben Seite steht, lädt der Browser die Seite nicht
neu und ändert nur das Fragment: Die Navigation fängt das ab (`popstate` und `hashchange`), nimmt das
Fragment auf dieselbe Weise heraus, bevor der Router die Adresse lädt, und gibt es der offenen Seite,
die damit neu beginnt (`onFragment`). Das neue Gerät fragt alle vier Sekunden nach.

**Wehrt ab:** E-09, E-10, E-25.

### P-05 Tresor anlegen und Mitglieder aufnehmen

1. Anlegen: VK₀ zufällig; der Genesis-Eintrag des Mitgliedschafts-Logs
   ([P-06](#p-06-mitgliedschafts-log)) nennt den Anlegenden als Verwalter.
2. Aufnehmen: Ein Verwalter prüft das Zertifikat des neuen Mitglieds
   ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)), verpackt VKₑ an dessen X-Wing-Schlüssel
   (F-02) und signiert einen Log-Eintrag mit Konto, Fingerabdruck, Rolle (lesen, bearbeiten,
   verwalten), optional Ablaufzeit, und der Bindung von VKₑ.
3. Das neue Mitglied entpackt VKₑ und prüft die Bindung gegen den signierten Log-Eintrag seiner
   Epoche; ein Paket, das der Server mit einem eigenen Schlüssel gebaut hat, passt nicht (E-16).
4. Zugriff anfragen: Der Server legt nur eine Anfrage ab; erst ein Verwalter führt Schritt 2 aus.
   Gebaut: `POST /api/vaults/:id/requests` (ein Konto der Firma, das nicht Mitglied ist), `GET` und
   `DELETE` für die aktuellen Verwalter (zurückziehen darf auch, wer gefragt hat); ein gespeichertes
   `aufnehmen` oder `rolle` für das Konto löscht die Anfrage. Wessen Zeit abgelaufen ist, der steht
   noch im Log und fragt erneut an; freigegeben wird er mit `rolle` ohne Ablaufzeit, denn ein
   zweites `aufnehmen` nimmt `verifyLog` nicht. Freigeben kann der Client nur für ein Konto, dessen
   Zertifikat der gemerkte Wurzelschlüssel bestätigt.

So ist es gebaut: `createVault` und `addMember` in `packages/core/src/membership/vault-ops.ts`
erzeugen den Eintrag und das an das Mitglied verpackte VKₑ; `changeAccess` und `removeMember`
signieren `rolle` und `entfernen`, `openVaultKey` entpackt VKₑ nur, wenn das Log es bindet. Der
Server legt beides ab (`POST /api/vaults/:id/log` mit Eintrag und, genau bei `anlegen` und
`aufnehmen`, dem verpackten Schlüssel); `GET /api/vaults` nennt die Tresore, in denen das Konto
nach dem Log Mitglied ist, `GET /api/vaults/:id/log` und `/keys` geben Log und eigene Schlüssel
nur an Konten, die gerade Mitglied sind; wer entfernt wurde oder abgelaufen ist, sieht keinen
neuen Eintrag mehr. Seinen alten Schlüssel behält er trotzdem; erst der Schlüsselwechsel
([P-11](#p-11-austritt-und-schlusselwechsel)) verteilt ein neues VK, das er nicht bekommt.

Der Name eines Tresors liegt als F-01-Geheimtext mit VKₑ beim Server:

```text
name = F-01(VKₑ, Name in UTF-8 NFC, 1 bis 100 Zeichen, zweck = "vault-name", kontext = tresor-ID, epoche)
```

Seit #177 bindet ihn das Mitgliedschafts-Log: Beim Anlegen und bei jedem Umbenennen signiert ein
Verwalter einen Eintrag `umbenennen` ([P-06](#p-06-mitgliedschafts-log)) mit
`name-bindung = SHA-512/256(name)`, und der Server nimmt den Geheimtext nur zusammen mit genau
diesem Eintrag (`POST /api/vaults/:id/log` mit `name`; die frühere Route `PUT …/name` gibt es nicht
mehr). Der Client zeigt nur den Namen, dessen Hash zur neuesten Bindung des geprüften Logs passt,
geöffnet mit dem Schlüssel der Epoche dieses Eintrags (`boundName`, `renameVault` in
`packages/core/src/membership/vault-life.ts`, `sealVaultName`, `openVaultName` in `vault-name.ts`).
Liefert der Server einen anderen Geheimtext – einen früheren Namen, den eines anderen Tresors oder
keinen –, öffnet der Client den Tresor nicht (`name-rollback`); dasselbe gilt beim Notfallzugriff
([P-14](#p-14-notfallzugriff)). Nach einem Schlüsselwechsel versiegelt der Client des Verwalters
den Namen neu und hängt dafür wieder `umbenennen` an; bis dahin liest ihn der ältere Schlüssel, und
wer erst danach aufgenommen wurde, sieht „Tresor ohne Namen“. Umbenannt wird nicht, solange ein
Schlüsselwechsel aussteht.

Restrisiko: Ein Tresor aus der Zeit vor #177 hat noch keine Bindung; sein Name öffnet wie bisher
mit dem Schlüssel der Epoche, die der Server nennt, und der Server kann einen früheren Namen
zurückspielen, bis ein Verwalter umbenennt oder den Schlüssel wechselt. Und wie bei jedem Eintrag
des Logs kann der Server einem Gerät, das das neueste `umbenennen` noch nie gesehen hat, das Log
davor zeigen ([P-06](#p-06-mitgliedschafts-log)).

Web-App und Extension laden jeden Tresor über `loadVaults`
(`packages/client/src/vaults/vaults.ts`): Log mit `verifyLog` gegen den gemerkten Stand prüfen, VKₑ nur
mit passender Bindung annehmen, nur öffnen, solange das Konto nach dem Log und der eigenen Uhr
Mitglied ist, den neuen Stand im Kontozustand merken.

Aufnehmen, Rolle ändern und Entfernen signiert der Client des Verwalters in
`apps/web/src/vaults/vault-members.ts`; aufnehmen lässt er nur Konten, deren Zertifikat der
gemerkte Wurzelschlüssel bestätigt, und die signierte Zeit ist nie früher als die des letzten
Eintrags. Antwortet der Server `409`, hat ein anderes Gerät zuerst geschrieben: Der Client lädt das
Log neu, bevor er es noch einmal versucht.

Den persönlichen Tresor legt die Web-App nur für ein Konto an, das noch nie einen Tresor gesehen
hat (keine Logs im Kontozustand): Verschweigt der Server die Tresore eines Kontos, deckt kein neuer
Tresor das zu. Seine ID ist `kdf(AK, leer, "kennwort/personal-vault/v1", konto-ID)`, gekürzt auf
16 Byte; zwei Geräte desselben Kontos wählen dieselbe, und nur der erste Genesis-Eintrag zählt.
Hat das Konto seinen AK erneuert ([P-12](#p-12-recovery-kit)), steht die erste ID im Kontozustand
(`personalVault`) und gilt vor der Ableitung.

**Wehrt ab:** E-02, E-05, E-06, E-16, E-27.

### P-06 Mitgliedschafts-Log

Ein Log je Tresor, eine Hash-Kette signierter Einträge:

```text
eintrag = enc("kennwort/log/v1", tresor-ID, seq, vorgänger-hash, epoche, aktion, konto-ID,
              fingerabdruck, rolle, gültig-bis, vk-bindung, zeit, unterzeichner-ID, zuletzt-gesehen)
          ‖ F-03-Signatur(unterzeichner, "log", …)
hash    = SHA-512/256(eintrag)
aktion  ∈ { anlegen, aufnehmen, entfernen, rolle, schlüsselwechsel, schlüsselerneuerung }
vk-bindung = bindung(VKₑ, "vault-key", tresor-ID, epoche)    (F-02; leer bei entfernen, rolle
                                                              und schlüsselerneuerung)
```

Zwei Aktionen haben seit #177 die Version 2 des Eintrags: dieselben Felder unter eigenem Etikett,
gefolgt von der Bindung an den versiegelten Namen ([P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen)).

```text
eintrag₂ = enc("kennwort/log/v2", …die Felder von v1…, name-bindung) ‖ F-03-Signatur(unterzeichner, "log", …)
aktion   ∈ { umbenennen, löschen }
name-bindung = SHA-512/256(F-01-Geheimtext des Namens)    (32 Byte bei umbenennen, leer bei löschen)
```

Beide nennen als Konto den Unterzeichner selbst, mit leerer Rolle, ohne Ablaufzeit, Fingerabdruck
und `vk-bindung`, in der aktuellen Epoche; signieren darf sie nur ein Verwalter. `löschen` beendet
das Log: Danach nimmt `verifyLog` keinen Eintrag mehr an. Ein Eintrag der Version 1 trägt keine
`name-bindung`; eine angehängte, die seine Signatur nicht deckt, lehnt `verifyLog` ab. Die
Testvektoren stehen in `packages/crypto/vectors/log-v2.json`, mit libsodium und `node:crypto`
gerechnet. Ein Client, der Version 2 nicht kennt, öffnet einen Tresor mit einem solchen Eintrag
nicht (unbekannte Aktion), statt ihn zu überlesen.

Auf dem Draht heißen die Aktionen `create`, `add`, `remove`, `role`, `rotate`, `rekey`, `rename`
und `delete`.
`schlüsselerneuerung` (seit K-307 Teil e) nennt für ein Mitglied, dessen Konto seine Schlüssel
erneuert hat ([P-12](#p-12-recovery-kit)), den Fingerabdruck des neuen Bündels, mit derselben Rolle
und demselben Ablauf wie bisher; signiert vom Mitglied selbst mit dem neuen Schlüssel, gleich mit
welcher Rolle, oder von einem Verwalter. Die Kodierung des Eintrags bleibt `kennwort/log/v1`; neu ist
nur der Wert der Aktion, den die Signatur wie jeden anderen deckt.

Der Client prüft bei jedem Abruf die ganze Kette ab seinem letzten Stand:

- `seq` lückenlos, `vorgänger-hash` passend, Genesis mit `seq = 0` und Null-Hash (ausgelassen,
  vertauscht, eingeschoben: E-07);
- jede Signatur gültig, der Unterzeichner zu diesem Zeitpunkt Verwalter, sein Schlüssel und der des
  Mitglieds durch die Firma zertifiziert (unsigniert, fremd: E-06, E-07). Geprüft wird mit dem
  Zertifikat genau des Bündels, das das Log an dieser Stelle für den Unterzeichner nennt; bei
  `anlegen` und bei der eigenen `schlüsselerneuerung` mit dem Bündel des Eintrags. Ein Zertifikat
  eines Bündels, das das Konto ersetzt hat ([P-12](#p-12-recovery-kit)), gilt nur für Einträge,
  deren signierte Zeit vor der Ausstellung des nächsten Zertifikats liegt (plus die fünf Minuten
  Uhrenabweichung); so verifizieren alte Logs weiter, aber der alte Schlüssel hängt nichts mehr an.
  Ebenso gilt ein Zertifikat eines Wurzelschlüssels, den das Konto nach einem bestätigten Wechsel
  ersetzt hat ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)), nur für Einträge vor dem
  Wechsel und nur, wenn es vor ihm ausgestellt wurde. „Zu diesem Zeitpunkt“
  heißt zur signierten Zeit des Eintrags; diese Zeiten sinken nie und liegen höchstens fünf
  Minuten vor der Uhr des Prüfenden (`CLOCK_SKEW_SECONDS`), weil die Uhren der Geräte
  auseinandergehen.
  Restrisiko: Ein Verwalter, dessen Zugriff abgelaufen ist, kann noch Einträge mit einer Zeit vor
  dem Ablauf anhängen, solange niemand danach geschrieben hat;
- jeder VKₑ, den der Client entpackt, passt zur `vk-bindung` des Eintrags `anlegen` bzw.
  `schlüsselwechsel` seiner Epoche (untergeschobener Tresor-Schlüssel: E-16);
- der letzte Stand (`seq`, `hash`) wird gespeichert; ein kürzeres Log oder ein anderer Hash an
  bekannter Stelle ist ein Angriff, kein Update (zurückgespielt: E-07);
- ein Tresor gilt nur als gelöscht, wenn das geprüfte Log mit `löschen` endet. Nennt der Server
  einen Tresor gelöscht, dessen Log das nicht zeigt, meldet der Client `not-deleted` und vergisst
  nichts; liefert er das Log eines gelöschten Tresors später ohne das `löschen`, ist das ein
  Rückfall. Der Client, der löscht, merkt sich den Stand mit seinem `löschen` sofort, sodass auch
  ein Server auffällt, der das Löschen nur bestätigt und den Tresor weiter wie vorher ausliefert;
- nennt das Log für ein Mitglied ein Bündel, das dessen Konto ersetzt hat (`superseded`), oder
  folgt einer `schlüsselerneuerung` noch kein `schlüsselwechsel`, steht ein Wechsel aus
  (`rotationDue`): Wer die alten Schlüssel hat, kennt VKₑ, also schreibt bis dahin niemand.

Gegen eine Gabelung (E-08) trägt jeder signierte Eintrag und jedes signierte Schreiben eines
Eintrags den zuletzt gesehenen Log-Stand; trifft ein Client auf einen Stand, der nicht in seiner
Kette liegt, warnt er. Restrisiko: Eine Gabelung fällt erst auf, wenn die getrennten Mitglieder
wieder etwas voneinander sehen.

Umgesetzt in `packages/core/src/membership/` (`verifyLog`, Zertifikate nach F-06); wie
`packages/crypto` mit Mutation-Tests bei einer Schwelle von 100 %.

Der Server hält die Kette nur ganz, damit ein ehrlicher Server nichts speichert, was ein Client
verwirft: Den Genesis-Eintrag nimmt er nur von dem Konto, das den Tresor mit `POST /api/vaults`
angelegt hat, damit kein Kollege einen neuen Tresor vor dessen Anlegendem besetzt. Er nimmt einen
Eintrag nur vom angemeldeten Konto, mit der nächsten `seq` und dem Hash
des letzten (sonst `409`), und nur, wenn `verifyLog` die gespeicherte Kette mit dem neuen Eintrag
annimmt – mit dem Wurzelschlüssel der Firma und den Zertifikaten, die er hält. Damit gelten auf dem
Server dieselben Regeln wie im Client: gültige Signatur, Verwalter zur signierten Zeit, `aufnehmen`
nur für Nicht-Mitglieder, `rolle` und `entfernen` nur für Mitglieder, Zeiten, die nie zurückgehen
und höchstens fünf Minuten vor seiner Uhr liegen. Dazu muss der Unterzeichner nach der Uhr des
Servers gerade Mitglied sein: Ein Verwalter, dessen Zugriff abgelaufen ist, hängt auch mit einer
zurückdatierten Zeit nichts mehr an (das Restrisiko oben bleibt nur gegen einen bösartigen Server).
Welche Rechte ein aktuelles Mitglied hat, entscheidet `verifyLog` zur signierten Zeit, die nie
zurückgeht: ein Verwalter jeden Eintrag, jedes Mitglied die eigene `schlüsselerneuerung`.
Bei `löschen` löscht der Server in derselben Transaktion die Geheimtexte des Tresors: Einträge mit
allen Versionen, Freigaben, verpackte Schlüssel, Anfragen und den Namen. Es bleiben die Zeile des
Tresors, damit niemand unter derselben ID einen neuen anlegt, und das Log als Beleg: Wer beim
Löschen Mitglied war, bekommt den Tresor in `GET /api/vaults` mit `deleted` genannt und darf nur
noch das Log lesen. Schlüssel, Einträge, Freigaben, Anfragen (auch neue) und der Live-Strom des
Tresors antworten mit 404, ein weiterer Log-Eintrag wird abgelehnt (403, auf einem alten Platz
409). Tresor-Schlüssel, die in einer Notfall-Freigabe verpackt liegen ([P-14](#p-14-notfallzugriff)),
liefert der Server für einen gelöschten Tresor nicht mehr aus, und der Client der Vertrauensperson
öffnet keinen Tresor, dessen Log mit `löschen` endet. Das Gerät entfernt die Einträge und
die verpackten Schlüssel des Tresors auch aus seiner Offline-Kopie ([P-22](#p-22-offline-kopie)). Eine Frist im Papierkorb
gibt es für Tresore nicht: Sie hieße, dass der Server Geheimtexte und Schlüssel eines Tresors
behält, den ein Verwalter gelöscht hat. Restrisiko: Ob ein bösartiger Server wirklich löscht, kann
kein Client prüfen; und ein Gerät, das das `löschen` noch nie gesehen hat, bekommt von ihm das Log
davor. Lässt der Server einen Tresor einfach aus der Liste weg, sieht das für das Gerät aus wie
ein Entfernen aus dem Tresor, denn wer entfernt wurde, bekommt auch kein Log mehr: Der Tresor
verschwindet ohne Hinweis (wie schon vor #177). Als gelöscht bezeichnet ihn die App dabei nie; die
Mitteilung `vault-deleted` nennt Tresor und Person nur, wenn das Gerät das signierte `löschen`
geprüft hat, und dann die Person, die es signiert hat, nicht die, die der Server nennt; sonst sagt
sie, dass nur der Server es meldet. Den persönlichen Tresor löscht kein Client: Die Prüfung steht im Client
(`deleteVaultFor` in `packages/client/src/vaults/vault-life.ts`), weil der Server nicht weiß,
welcher Tresor der persönliche ist.

Wer entfernt und wieder aufgenommen wird, bekommt den Schlüssel neu verpackt. Einen
`schlüsselwechsel` nimmt er nur mit dem neuen VK für genau die Mitglieder des Logs
([P-11](#p-11-austritt-und-schlusselwechsel)). Ob ein
Eintrag gilt, entscheidet trotzdem jeder Client mit `verifyLog`, gleich, was der Server
durchgelassen hat.

**Wehrt ab:** E-06, E-07, E-08, E-16, E-19.

### P-07 Firmen-Wurzelschlüssel und Zertifikate

- Beim Anlegen der Firma erzeugt der Inhaber einen Ed25519-Wurzelschlüssel; der private Teil liegt
  an jeden Inhaber und Admin verpackt (F-02). Der erste Inhaber hat ihn in seinem Kontozustand.
  Gibt ein Inhaber einem anderen Konto eine Rolle (`PUT /api/members/:id/role`), signiert sein
  Client ein neues Zertifikat mit dieser Rolle und verpackt für Inhaber und Admins den privaten
  Wurzelschlüssel an das zertifizierte Bündel (F-02, Zweck `root-key`, Kontext Firmen-ID und
  Konto-ID); ein Mitarbeiter bekommt keinen, und der Server löscht einen früheren. Der Client des
  Empfängers holt ihn mit `GET /api/account/root-grant` und nimmt ihn nur, wenn sein öffentlicher
  Teil den gemerkten Fingerabdruck hat; einen Schlüssel, den der Server selbst verpackt hat, lehnt er
  ab. Danach steht er im Kontozustand, für jedes Gerät des Kontos. Rollen gibt nur ein Inhaber, und
  nie sich selbst: So bleibt immer ein Inhaber; der Server prüft den Aufrufer dafür noch einmal in
  derselben Transaktion, in der er schreibt. Ein neues Zertifikat ist immer später ausgestellt als
  das, das es ersetzt, und jeder Client merkt sich je Konto das neueste, das er gesehen hat (im
  Kontozustand); ein älteres, das der Server zurückspielt, gilt nicht mehr, auch nicht, um einen
  Wurzelschlüssel anzunehmen. Hat ein Konto seine Schlüssel erneuert ([P-12](#p-12-recovery-kit)),
  führt der Server die Zertifikate der ersetzten Bündel weiter (Tabelle `superseded_certificates`,
  in `GET /api/members` als `previous`), damit die Logs und Datensätze verifizieren, die die alten
  Schlüssel signiert haben; jeder Client prüft auch sie unter dem gemerkten Wurzelschlüssel und
  nimmt nur solche, die älter sind als das aktuelle. Liefert der Server ein aktuelles, das nicht
  stimmt, oder keines, obwohl der Client ein neueres gesehen hat als das neueste der früheren, hat
  er das Zertifikat versteckt oder verfälscht, das die früheren begrenzt: Das Konto gilt dann als
  ungültig, und die früheren zählen nicht, statt dass die alten Schlüssel wieder ohne Grenze
  signieren. Ein neues Bündel für ein bekanntes Konto nimmt
  ein Client nur mit einem neueren Zertifikat; im Kontozustand gewinnt beim Zusammenführen das
  Bündel der Seite, die das neuere Zertifikat gesehen hat, sonst bleibt ein anderes Bündel ein
  Angriff. Ein Gerät, das die neuere Rolle nie gesehen hat, kann der Server so
  noch täuschen; den lückenlosen Nachweis bringt erst ein signiertes Log der Firmenrollen. Wer zum Mitarbeiter wird, verliert den
  Wurzelschlüssel auf dem Server, nicht aber eine Kopie, die er schon hat; davor schützt der neue
  Wurzelschlüssel (unten).
- Der Wurzelschlüssel signiert die Schlüsselbündel der Mitarbeiter (F-06) und die
  Firmen-Richtlinien, darunter den Firmen-Recovery-Schlüssel und ob Firmen-Recovery an ist.
- **Namen der Mitglieder (F-06 v2).** Wen jemand beim Teilen oder Aufnehmen wählt, wählt er nach
  dem Namen. Als Name eines Kontos zeigt ein Client deshalb nur, was im geprüften Zertifikat steht
  (`checkMembers`, Feld `name`); was `GET /api/members` daneben als Namen nennt (die Beschriftung
  der Einladung, der Name vom Anmeldedienst), ist das Wort des Servers und erscheint überall, wo
  eine Person steht oder gewählt wird, nur als „… (Name unbestätigt)“ (`unconfirmedName`), und gar
  nicht, wenn es ein verstecktes Zeichen enthält oder das Konto nicht vertrauenswürdig ist. Vertauscht der
  Server die Namen zweier bestätigter Konten, ändert das an signierten Namen nichts; vertauscht er
  sie in den Zertifikaten oder die Zertifikate selbst, sind beide Konten ungültig, und kein Client
  verpackt etwas an sie.
    - Den Namen bekommt ein Konto mit seinem ersten Zertifikat: bei einer Einladung den, den der
      Einladende eingetippt hat. Sein Client merkt ihn sich dafür im Kontozustand
      (`invitationNames`), bevor der Server von der Einladung erfährt, und signiert beim Bestätigen
      diesen, nie die Beschriftung, die der Server liefert. Der erste Inhaber signiert seinen bei der
      Einrichtung selbst ([P-01](#p-01-konto-anlegen)). Bei einem Konto vom Anmeldedienst
      ([P-25](#p-25-anmeldung-uber-openid-connect)) trägt ihn der Inhaber oder Admin im Dialog des
      Codevergleichs ein; der Name vom Anmeldedienst ist nur der Vorschlag.
    - Ein neuer oder geänderter Name ist ein neues Zertifikat für dasselbe Bündel und dieselbe
      Rolle, später ausgestellt als jedes, das der signierende Client für das Konto gesehen hat
      (`nameMember`), signiert mit dem Wurzelschlüssel, den nur Inhaber und Admins halten.
      `PUT /api/members/:id/name` nimmt es nur von einem Inhaber oder Admin, nur für ein Konto mit
      Zertifikat, das noch in der Firma ist, nur mit einem Namen, mit gültiger Signatur des
      Wurzelschlüssels, den der Server hält, für dieselben Schlüssel und dieselbe Rolle und später
      als das Zertifikat, das es ersetzt; er schreibt `member-renamed` ins Audit-Log. So trägt ein
      Inhaber oder Admin auch den Namen eines Kontos nach, dessen Zertifikat noch keinen hat
      (v1, vor dieser Version bestätigt), auch den eigenen.
    - **Wem das Konto gehört**, sagt das Zertifikat nicht, nur welche Schlüssel es hat. Trägt ein
      Inhaber oder Admin einen Namen nach, zeigt der Dialog darum den Vergleichscode des Bündels
      (F-04), an das der Name signiert wird, und er vergleicht ihn mit dem Code, den die Person
      auf ihrem eigenen Gerät unter „Meinen Code zeigen“ sieht. Was der Server als Namen nennt,
      steht als dessen Wort daneben und wird nie in das Feld übernommen: Sonst signierte der
      Firmenschlüssel einen Namen, den der Server vorher vertauscht hat. Beim eigenen Konto entfällt
      der Vergleich; der Client signiert den eigenen Namen nur an die Schlüssel, die er selbst hält.
      Ein schon signierter Name lässt sich ohne Vergleich ändern: Er steht bereits an diesen
      Schlüsseln.
    - Zwei Mitgliedern, die noch in der Firma sind, signiert ein Client nicht denselben Namen
      (verglichen nach NFKC und in Kleinbuchstaben): beim Nachtragen und Ändern nicht, beim
      Anmeldedienst nicht, und eine Einladung, deren Name inzwischen vergeben ist, bestätigt er
      ohne Namen. Der Server prüft das nicht.
    - Jedes Zertifikat, das ein Client neu ausstellt, übernimmt den Namen aus dem geprüften: bei
      einer neuen Rolle, einem neuen Wurzelschlüssel und nach einer Schlüsselerneuerung
      ([P-12](#p-12-recovery-kit), aus dem neuesten früheren Zertifikat). Der Server nimmt eine
      Rolle oder einen Wurzelwechsel nur mit unverändertem Namen; einen Namen ändert allein der
      Schritt oben.
    - Ein Name unter einem Wurzelschlüssel, den die Firma ersetzt hat (Status „Alter
      Firmenschlüssel“, oder das frühere Zertifikat eines erneuerten Bündels), zählt wie das Wort
      des Servers: Wer den alten Schlüssel behalten hat, kann ein Zertifikat mit jedem Namen
      zurückdatieren.
    - Restrisiken: Spielt der Server ein früheres Zertifikat eines Kontos zurück, zeigt ein Gerät
      den früheren signierten Namen oder, bei einem Zertifikat ohne Namen, „Name unbestätigt“; nie
      den Namen eines anderen Kontos. Das neueste gesehene Zertifikat je Konto merkt sich bisher
      nur das Konto, das selbst signiert (Name, Rolle, Bestätigung); die Geräte der übrigen
      Mitglieder erkennen das Zurückspielen nicht. Wer einen Namen nachträgt, ohne den Code zu
      vergleichen, signiert, was er für richtig hält; wie bei jedem Vergleichscode schützt nur der
      Vergleich. Buchstaben verschiedener Schriften, die gleich aussehen (lateinisches a,
      kyrillisches а), bleiben möglich: Einen Namen signiert nur ein Inhaber oder Admin, und er
      sieht ihn dabei. Ein eigenes signiertes Log der Namensänderungen gibt es so wenig wie eines
      der Firmenrollen.
- Clients merken sich den Fingerabdruck des Wurzelschlüssels beim ersten Kontakt (TOFU) und zeigen
  ihn zum Vergleich an. Ein anderer Wurzelschlüssel oder ein neues Bündel für ein bekanntes Konto
  löst eine deutliche Warnung aus und wird nicht stillschweigend übernommen.

- Den öffentlichen Wurzelschlüssel schickt der erste Inhaber beim Anlegen der Firma mit; der Server
  gibt ihn unter `GET /api/company` heraus. Ein Client nimmt ihn nur, wenn sein Fingerabdruck dem
  gemerkten gleicht, und prüft damit jedes Zertifikat der Mitgliederliste (`GET /api/members`):
  bestätigt ist ein Mitglied nur mit einem Zertifikat dieses Wurzelschlüssels für genau sein Konto,
  seine Schlüssel und seine Rolle. Passt der Wurzelschlüssel nicht, vertraut der Client keinem
  Mitglied und sagt das.
- Die **Firmen-Richtlinie** (F-07) signiert ein Inhaber mit dem Wurzelschlüssel
  (`PUT /api/company/policy`); der Server nimmt sie nur von Inhabern, für diese Firma, mit einer
  gültigen Signatur des Wurzelschlüssels aus der Einrichtung und mit höherer Version, und gibt sie
  mit `GET /api/company` heraus. Jeder Client prüft sie unter dem gemerkten Wurzelschlüssel, merkt
  sich die höchste Version im Kontozustand und nimmt keine ältere mehr, auch nicht „keine
  Richtlinie“, nachdem er eine gesehen hat. Dann gilt ihre Sperrzeit, gezählt ab der letzten
  Benutzung: Kommt die Richtlinie erst nach dem Entsperren an, verschiebt ihr Eintreffen das
  automatische Sperren nicht, und ein Konto, das schon länger unbenutzt ist, sperrt sofort. Eine Richtlinie, die nicht
  besteht, ändert nichts: Der Client bleibt bei der letzten gültigen und zeigt eine Warnung. Ihre
  Sperrzeit steht dafür mit der Version im Kontozustand; auch nach einem Neuladen oder auf einem
  anderen Gerät kann der Server sie nicht verlängern, indem er die Richtlinie weglässt.
  Der **Name der Firma** steht in derselben Richtlinie (F-07 v2). Clients zeigen in Seitenleiste,
  Einstellungen und Recovery-Kit nur diesen, gemerkt im Kontozustand, und ohne ihn „Eigene Firma“;
  ein Wort des Servers dafür gibt es nicht. Ändern kann ihn, wer die Richtlinie signieren darf: ein
  Inhaber mit dem Wurzelschlüssel. Jede neue Richtlinie (Sperrzeit, Firmen-Recovery, neuer
  Wurzelschlüssel) übernimmt den Namen aus der geprüften. Einen früheren Namen kann der Server einem
  Gerät, das die neuere Version kennt, nicht unterschieben; einem, das sie nicht kennt, kann er sie
  wie jede Richtlinie vorenthalten.
  Mit `recovery = 1` nennt sie den Fingerabdruck des Firmen-Recovery-Schlüssels
  ([P-13](#p-13-firmen-recovery)); nur an diesen Schlüssel hinterlegt ein Client.
- Der gemerkte Fingerabdruck steht im Schlüsselblock unter AK
  ([Schlüsselhierarchie](#schlusselhierarchie)), nicht nur auf einem Gerät: Jedes Gerät des Kontos
  prüft gegen ihn, auch eines, das mit Passphrase, Recovery-Kit oder Firmen-Recovery entsperrt.

**Neuer Wurzelschlüssel (K-307 Teil f).** Geht ein Inhaber oder Admin aus der Firma oder wird er
zum Mitarbeiter, behält er eine Kopie des Wurzelschlüssels und könnte mit einem Server Bündel
zertifizieren oder eine Richtlinie signieren. Darum ersetzt der Client des Inhabers, der ihn
entfernt oder herabstuft, den Wurzelschlüssel sofort; von Hand geht das unter „Mitglieder“ →
„Neuen Firmenschlüssel anlegen“ (`replaceRoot` in `packages/client/src/root/root-change.ts`,
`rotateRoot` in `packages/core/src/membership/root-rotation.ts`). In einem Zug

1. erzeugt er einen neuen Ed25519-Wurzelschlüssel und signiert den Wechsel mit dem alten und dem
   neuen (F-14);
2. stellt er jedem Mitglied, das der alte Schlüssel bestätigt und das noch in der Firma ist, ein
   Zertifikat des neuen aus, für dasselbe Bündel und dieselbe Rolle und später als jedes, das er
   für das Konto gesehen hat; wer gegangen ist, bekommt keins;
3. verpackt er den neuen privaten Schlüssel an jeden Inhaber und Admin, der bleibt (F-02, Zweck
   `root-key`), auch an sich selbst: Scheitert danach das Schreiben seines Kontozustands, holt er
   ihn so zurück;
4. signiert er die nächste Richtlinie (F-07) mit derselben Sperrzeit, demselben Firmennamen und
   demselben Recovery-Schlüssel unter dem neuen Wurzelschlüssel.

`PUT /api/company/root` nimmt das in einer Transaktion, nur von einem Inhaber, nur als Wechsel von
dem Wurzelschlüssel, den der Server hält (sonst `409`: ein zweiter Wechsel vom alten Schlüssel kommt
auf einem ehrlichen Server nicht an), mit einer Zeit innerhalb der fünf Minuten Uhrenabweichung, mit
Zertifikaten für genau die Konten, die noch in der Firma sind und eines haben, mit Paketen für genau
die Inhaber und Admins darunter und mit einer Richtlinie, die den Recovery-Schlüssel nennt, den er
hält. Er führt jeden Wechsel in der Tabelle `root_changes` (Migration `0023_root_changes`) und gibt
alle mit `GET /api/company` als `rootChanges` heraus, legt die alten Zertifikate in die Geschichte
(`superseded_certificates`, in der Mitgliederliste `previous`) und ersetzt die verpackten
Wurzelschlüssel. Ein ausgetretenes Konto behält das Zertifikat des alten Schlüssels.

**Nur nach Bestätigung.** Den Wechsel kann auch signieren, wer gegangen ist. Darum nimmt kein Client
einen Wechsel wegen seiner Signaturen (`rootOf` in `packages/core/src/membership/root-change.ts`):
Führt eine Kette signierter Wechsel dieser Firma, deren Zeiten nie zurückgehen, vom gemerkten
Wurzelschlüssel zu dem, den der Server liefert, zeigt die Seite „Mitglieder“ den Vergleichscode des
neuen Schlüssels (60 Ziffern, F-04) und bittet, ihn mit einem Inhaber zu vergleichen, am besten
persönlich oder am Telefon. Jeder sieht den Code des Schlüssels, den sein Konto gemerkt hat, unter
„Firmenschlüssel“ auf derselben Seite. Bis die Person „Code stimmt, übernehmen“ wählt, vertraut
der Client keinem Mitglied, prüft keine Richtlinie und öffnet keinen Tresor. Danach steht der neue
Fingerabdruck im Kontozustand, der alte Schlüssel mit seinem Nachfolger und der Zeit des Wechsels
in `retiredRoots`, und im Schlüsselblock unter AK, den der Client neu schreibt
(`PUT /api/account/key-block`, nur in der Größe eines Schlüsselblocks und nur mit einer Signatur des
eigenen Ed25519-Schlüssels über Konto und Schlüsselblock, Zweck `key-block`: Der Schlüsselblock hält
die privaten Schlüssel, und eine Sitzung allein darf ihn so wenig ersetzen wie die Entsperr-Wege). Jedes Gerät des Kontos folgt
beim Zusammenführen des Kontozustands; ein Schlüsselblock, der noch den alten nennt, folgt beim
Entsperren der bestätigten Kette (`followRoot`). Den alten privaten Schlüssel vergisst der
Kontozustand; ein Inhaber oder Admin holt den neuen wie bei einer Rolle ab
(`GET /api/account/root-grant`). Der Inhaber, der den Wechsel anlegt, bestätigt ihn mit dieser
Handlung selbst.

**Kein zweiter Wechsel.** Einen Wechsel von einem Schlüssel, den das Konto ersetzt hat, zu einem
anderen als dem bestätigten Nachfolger, und zwei Wechsel von demselben Schlüssel nebeneinander lehnt
der Client als Gabelung ab (`root-fork`); einen ersetzten Schlüssel, den der Server weiter als
aktuellen liefert, ebenso (`root-retired`). Zwei Kontozustände mit verschiedenen Nachfolgern
desselben Schlüssels führt er nicht zusammen.

**Zertifikate des alten Schlüssels.** Nach dem Wechsel gilt ein Zertifikat des alten
Wurzelschlüssels nur, wenn es vor dem Wechsel ausgestellt wurde, und nur für Log-Einträge, deren
signierte Zeit vor dem Wechsel liegt, plus die fünf Minuten Uhrenabweichung (`verifyLog`, P-06). In
der Mitgliederliste heißt ein Konto mit einem solchen Zertifikat „Alter Firmenschlüssel“ (`former`),
nie „Bestätigt“, und kein Client verpackt etwas an sein Bündel. So verifizieren die Logs, die ein
gegangener Admin signiert hat, weiter, aber er hängt mit dem alten Schlüssel nichts mehr an. Wer
bleibt, ist im selben Zug unter dem neuen Schlüssel zertifiziert; sein altes Zertifikat zählt nur für
das, was vorher signiert wurde. Das ist die Grenze, die K-307 Teil e für ersetzte Bündel zog: alte
Zertifikate bis zur neuen Zertifizierung, danach nicht mehr. Datensätze ohne signierte Zeit (P-09)
prüft der Client weiter mit dem Bündel, das das geprüfte Log nennt.

Restrisiken des neuen Wurzelschlüssels:

- Ein Gerät, dem der Server den Wechsel nie zeigt, bleibt beim alten Schlüssel; für dieses Gerät
  kann der Gegangene mit dem Server weiter Bündel zertifizieren. Der Inhaber sagt den Mitgliedern,
  dass es einen neuen Firmenschlüssel gibt, und jedes Gerät zeigt den Code des eigenen.
- Wer „Code stimmt“ wählt, ohne zu vergleichen, nimmt auch einen Wechsel, den der Gegangene mit dem
  Server unterschiebt; wie bei jedem Vergleichscode schützt nur der Vergleich.
- Zurückdatierte Log-Einträge und Zertifikate des alten Schlüssels sind möglich, solange im Tresor
  seit dem Wechsel niemand geschrieben hat und der Client für das Konto noch kein neueres Zertifikat
  kennt, wie bei abgelaufenen Verwaltern (P-06) und ersetzten Bündeln (P-12).
- Spielt der Server Schlüsselblock und Kontozustand eines Geräts auf den Stand vor der Bestätigung
  zurück, vertraut es wieder dem alten Schlüssel, bis es den Wechsel erneut bestätigt; die
  Offline-Kopie der Web-App hält den neueren Kontozustand und führt ihn wieder zusammen.
- Firmen-Recovery (P-13) und Notfallzugriff (P-14) vergleichen den Wurzel-Fingerabdruck im
  Schlüsselblock des anderen Kontos: Ein Konto, das den Wechsel noch nicht bestätigt hat, lässt sich
  bis dahin nicht wiederherstellen, und ein Vollzugriff auf es öffnet nicht.
- Ein Admin, der bleibt, hält auch den neuen Wurzelschlüssel (siehe P-13, „Wurzelschlüssel schlägt
  Inhaber-Rolle“).

Restrisiko des ersten Kontakts (TOFU): Konten, die ohne Einladungslink entstehen (OIDC),
abgeschwächt durch den Vergleichscode. Wer per Link eingeladen wird, bekommt den Fingerabdruck im
Link ([P-08](#p-08-einladung)) und braucht auf keinem seiner Geräte TOFU; der Inhaber erzeugt den
Wurzelschlüssel selbst.

**Wehrt ab:** E-02, E-05, E-10.

### P-08 Einladung

1. Ein Verwalter erzeugt ein Einladungsgeheimnis `s` (256 Bit); der Link trägt `s` und den
   Fingerabdruck des Firmen-Wurzelschlüssels im Fragment (`#…`), das nie zum Server geht.
2. Der Client des Eingeladenen wählt seine Konto-ID selbst (16 zufällige Byte), leitet damit
   seinen Anmelde-Schlüssel ab ([P-02](#p-02-anmelden)) und schickt beim Annehmen nur den
   öffentlichen Teil; der Server bewahrt vom Einladungs-Token nur einen Hash auf. Der Client nimmt
   den Wurzelschlüssel nur an, wenn er zum Fingerabdruck im Link
   passt, und prüft damit die Firmen-Richtlinie, bevor er etwas an den Firmen-Recovery-Schlüssel
   verpackt ([P-13](#p-13-firmen-recovery)). Ein untergeschobener Wurzelschlüssel samt Richtlinie
   mit eigenem Recovery-Schlüssel scheitert hier (E-01, E-10).
3. Der Client des Eingeladenen legt das Konto an ([P-01](#p-01-konto-anlegen)) und schickt sein
   Bündel mit `HMAC-SHA-512(kdf(s, leer, "kennwort/invite/v1", einladungs-ID), bündel)`.
4. Der Client des Verwalters prüft den MAC und zertifiziert erst dann das Bündel
   ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)).

Nach dem Namen fragt die Annahme nicht: Den signiert, wer eingeladen hat, und zwar den selbst
eingetippten ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate)). Eine Angabe des Eingeladenen
käme nur als Wort des Servers an und änderte daran nichts; die Seite sagt darum, wer den Namen
vergibt. Nach dem Annehmen prüft der Client die Firmen-Richtlinie unter dem Wurzelschlüssel aus dem
Link, und das Recovery-Kit nennt den signierten Firmennamen. Die Schlüssel zeigt es sofort; solange die
Prüfung läuft oder wenn sie scheitert, fehlt die Zeile mit der Firma auf der Seite und im PDF.

Ein Bündel, das der Server unterschiebt, hat keinen gültigen MAC; ein Wurzelschlüssel, den er
unterschiebt, passt nicht zum Link. Die Einladung ist damit in beide Richtungen geprüft.

So ist es gebaut: Der Client des Verwalters wählt die Einladungs-ID (16 zufällige Byte) und `s`
selbst und hinterlegt `s` auf dem Server versiegelt unter seinem eigenen AK (F-01, Zweck
`invite-secret`, Kontext Konto-ID des Verwalters und Einladungs-ID). So kann er die Antwort auch
später und auf einem anderen seiner Geräte prüfen; der Server kann `s` nicht öffnen. Der Link
lautet `/invite/<id>#token=…&s=…&root=…`. Die App des Eingeladenen liest das Fragment einmal, bevor
sie etwas anzeigt oder anfragt, und entfernt es sofort aus Adresse, Verlauf und dem Zustand des
Routers, wie die Links von [P-04](#p-04-neues-gerat) und [P-12](#p-12-recovery-kit); so steht das
Geheimnis weder in der Adresszeile noch im Verlauf, solange die Seite offen ist oder nachdem die
Einladung angenommen ist. Der Eingeladene schickt den MAC mit seinen Schlüsseln
(`PUT /api/account/keys`, Feld `inviteMac`). `GET /api/members` zeigt jedem Mitglied der Firma Rolle,
öffentliche Schlüssel und Zertifikat jedes Kontos; die versiegelte Hinterlegung und den MAC bekommt
nur der Verwalter, der die Einladung erstellt hat, solange das Konto kein Zertifikat hat. Dem
eingeladenen Konto selbst, und nur ihm, nennt die Liste in seiner eigenen Zeile, wer die Einladung
erstellt hat (`invitedBy`, eine Konto-ID): Die App sagt damit, wer noch bestätigen muss, mit dem
Namen aus der Liste, wie überall der signierte oder „… (Name unbestätigt)“. Wer eingeladen hat,
ist das Wort des Servers und bestätigt nichts; ein Server, der hier lügt, nennt nur die falsche
Person. Ohne Zertifikat legt der Client keinen Tresor an, auch nicht
den persönlichen: Ein Log, dessen Unterzeichner kein Zertifikat hat, nimmt kein Client
(`newVault` in `packages/client/src/vaults/vaults.ts`, [P-06](#p-06-mitgliedschafts-log)). Weil ihm keine Mitteilung die
Bestätigung meldet ([P-24](#p-24-mitteilungen-und-web-push)), lädt sein Client die Tresore alle zehn
Sekunden neu (nicht, solange der Tab verborgen ist; `apps/web/src/members/own-status.ts`), bis sie
da ist; dieses Laden legt dann den persönlichen Tresor an (`apps/web/src/vaults/vault-store.ts`).
Der Client des Verwalters öffnet `s`, prüft den MAC und lädt das Zertifikat mit `PUT /api/members/:id/certificate` hoch. Der
Server nimmt es nur von Inhabern und Admins, nur für dieses Konto, diese Firma, die hochgeladenen
Schlüssel und die Rolle, die das Konto hat, und nur einmal; er schreibt dazu `member-certified` ins
Audit-Log. Mit den eigenen Schlüsseln (`PUT /api/account/keys`) nimmt er ein Zertifikat nur vom ersten
Inhaber, der die Firma mit dem Einrichtungs-Code angelegt hat, und nur mit der Rolle `owner`; ein
Eingeladener kann sich so kein eigenes Zertifikat ablegen. Offene Einladungen (nicht angenommen, nicht
abgelaufen) zeigt `GET /api/invitations` den Inhabern und Admins der Firma mit Beschriftung, Tag und
Ablauf, nie mit Token-Hash oder versiegeltem Geheimnis. Der Client nennt eine eigene Einladung mit
dem Namen aus `invitationNames`, nie mit der Beschriftung; die Beschriftung einer Einladung, die
ein anderes Konto erstellt hat, ist das Wort des Servers und steht als „… (Name unbestätigt)“.
Sonst könnte ein Server, der zwei Beschriftungen vertauscht, den Link der einen Person für die
andere kopieren lassen, und deren Konto bekäme beim Bestätigen den Namen der ersten signiert
(#190). `DELETE /api/invitations/:id` nimmt eine
offene Einladung zurück: Der Server löscht die Zeile in einer Anweisung, nur solange sie offen ist
und nur für Inhaber und Admins derselben Firma, und schreibt `invitation-revoked` ins Audit-Log; der
Token des Links passt danach zu nichts mehr, und von Zurücknehmen und Annehmen im selben Moment
gewinnt genau eines. Den fertigen Link hat nur das Gerät, das ihn erzeugt hat, im Arbeitsspeicher
bis zum Sperren; es legt ihn nirgends ab. Den Token kennt sonst niemand (der Server nur seinen
Hash), darum lässt sich der Link später nicht noch einmal bilden, auch wenn `s` versiegelt beim
Server liegt. Für den Weg über den Link gibt es keinen Vergleichscode: Der MAC unter `s` ist die
Prüfung (Schritt 4). Eine Einladung macht immer einen Mitarbeiter: Der Client zertifiziert die Rolle `member`,
gleich was der Server behauptet. Eine höhere Rolle vergibt nur ein Inhaber in einem eigenen Schritt.
Zertifizieren kann nur, wer den Wurzelschlüssel hat. Eine Einladung zertifiziert genau ein Konto:
Bevor der Client das Zertifikat hochlädt, merkt er sich Einladung und Konto im Kontozustand (und
den Fingerabdruck des Bündels unter den bekannten Bündeln). Er prüft dabei gegen den Kontozustand,
den er gerade mit dem des Servers zusammengeführt hat, also auch gegen das, was andere Geräte des
Kontos gemerkt haben: Zeigt der Server ein zweites Konto mit derselben Einladung, etwa mit jemandem,
der den Link gesehen hat, oder kennt der Kontozustand für das Konto ein anderes Bündel, lehnt der
Client ab und schreibt nichts. Zwei
Konten mit derselben Einladung in einer Liste nennt er nicht vertrauenswürdig. Den Namen, den der
Einladende eingetippt hat, signiert sein Client beim Bestätigen in das Zertifikat (F-06 v2,
[P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), „Namen der Mitglieder“): aus dem eigenen
Kontozustand, nicht aus der Beschriftung, die der Server führt. Der Server sieht den Namen wie jede
Kontoangabe; was er selbst als Namen nennt, bestätigt nichts und heißt im Client „Name
unbestätigt“. Eine Einladung aus der Zeit davor hat keinen gemerkten Namen: Ihr Konto wird ohne
Namen bestätigt (v1) und bekommt ihn danach.

Umgesetzt in `packages/crypto/src/invite.ts` (MAC), `packages/core/src/membership/invitation.ts`
(Einladung, Prüfen und Zertifizieren), `packages/core/src/membership/members.ts` (Mitgliederliste
prüfen, Namen signieren), `packages/core/src/membership/member-name.ts` (Form eines Namens), `packages/core/src/membership/root-grant.ts` (Rollen, Wurzelschlüssel verpacken und
annehmen), `packages/core/src/membership/policy.ts` (Firmen-Richtlinie),
`apps/server/src/account/members.ts`, `apps/server/src/account/member-name.ts`,
`apps/server/src/account/policy.ts` und in der Web-App in `apps/web/src/members/` und `packages/client/src/policy/` (mit der Extension geteilt).

**Wehrt ab:** E-01, E-02, E-05, E-10.

### P-09 Einträge speichern und lesen

```text
eintrag   = { tresor-ID, eintrags-ID, version, epoche, ek: F-01(VKₑ, EK), inhalt: F-01(EK, json), autor, signatur }
signatur  = F-03(autor, "entry", tresor-ID, eintrags-ID, version, epoche, SHA-512/256(enc(ek, inhalt)), zuletzt-gesehen)
```

- **Alle Felder in einem Geheimtext**: Titel, URLs, Benutzername, Passwort, TOTP, Notizen, eigene
  Felder, Tags, Favorit und frühere Passwörter. Unverschlüsselt sind nur IDs, Version, Epoche und
  Zeitpunkte. Kein Feld lässt sich einzeln tauschen oder lesen (E-11, E-14).
- **Ablaufdatum**: „Läuft ab am“ ist ein Feld des Inhalts wie jedes andere, mit der festen ID
  `expires`, der Art `text` und einem Kalendertag als `JJJJ-MM-TT`; ohne Tag fehlt das Feld. Das
  Format ändert sich dadurch nicht: Ein älterer Client zeigt es als Textfeld und behält es. Die
  Tage bis dahin zählt das Gerät (`packages/core/src/expiry.ts`); der Server sieht das Datum nicht
  und kann deshalb auch nicht daran erinnern.
- **AAD** mit Tresor-ID, Eintrags-ID und Version (E-12, E-13).
- **Versionszähler**: Der Client merkt sich die höchste Version je Eintrag und lehnt kleinere ab
  (E-13).
- **Signatur des Autors**: Der Client prüft, dass der Autor zur angegebenen Epoche laut Log
  „bearbeiten“ durfte; so kann auch ein lesendes Mitglied, das VKₑ kennt, nichts unterschieben.
  Maßgeblich ist die Rolle, wie das Log jetzt steht.
  Der Schlüssel dazu kommt nur aus einem Zertifikat, das der Firmen-Wurzelschlüssel für genau
  diesen Autor signiert hat und dessen Fingerabdruck das Log für ihn nennt (E-05).
- **Herabstufen auf „lesen“**: Damit die Einträge eines Mitglieds, das nicht mehr bearbeiten darf,
  für alle lesbar bleiben, schreibt der Client des Verwalters vor dem Log-Eintrag `rolle` jeden
  Eintrag, dessen neueste Version dieses Mitglied geschrieben hat, unverändert unter seiner eigenen
  Signatur neu, wie beim Schlüsselwechsel ([P-11](#p-11-austritt-und-schlusselwechsel)); scheitert
  das, signiert er die Rolle nicht. Danach holt er den Tresor neu: Eine Version, die das Mitglied
  zwischen dem Neuschreiben und dem Log-Eintrag noch auf den Server gebracht hat, gilt nicht mehr;
  der Client nimmt aus den gespeicherten Versionen des Eintrags die neueste, die jetzt gilt, und
  schreibt sie über der abgelehnten neu – nie eine, die nicht gilt, auch nicht, wenn er sie vorher
  angenommen hatte. Bricht das ab (offline), holt es der Client eines Verwalters nach dem nächsten
  Entsperren nach, wie einen unvollständigen Schlüsselwechsel (`packages/core/src/sync/resave.ts`,
  `apps/web/src/vaults/demote.ts`). Für einen Grabstein gilt dasselbe, mit einer Grenze: Schreibt
  das Mitglied in dieser Lücke einen Grabstein, hat der Server die früheren Versionen schon
  gelöscht, als er ihn annahm (da durfte das Mitglied nach seinem Log noch bearbeiten). Die Clients
  lehnen den Grabstein danach als `not-editor` ab und zeigen den Eintrag weiter, wie sie ihn
  kannten; es gibt aber keine Version mehr, die sich neu schreiben ließe, und über dem Grabstein
  nimmt der Server nur einen Grabstein. Der Eintrag bleibt dort ein gemeldeter, nicht änderbarer
  Rest, bis jemand, der bearbeiten darf, selbst einen Grabstein schreibt.
- **Löschen** in zwei Stufen. Der **Papierkorb** ist eine Marke im Inhalt (`trashedAt`, Zeit des
  Löschens), geschrieben als nächste Version wie jede Änderung: Der Server sieht sie nicht, der
  Eintrag behält alles und kommt zurück, indem die Marke wegfällt. Clients zeigen einen Eintrag mit
  Marke nur im Papierkorb, füllen ihn nicht aus, exportieren ihn nicht und öffnen ihn weder über
  eine Freigabe noch im Notfallzugriff. Beim Zusammenführen ([P-21](#p-21-sync)) gilt die Marke wie
  jeder Wert: Die Seite, die sie geändert hat, gewinnt.
- **Endgültig löschen** ist ein signierter **Grabstein** mit neuer Version: derselbe Datensatz mit
  leerem `ek` und leerem `inhalt`, signiert wie jede Version (F-03, Zweck `entry`). Die Signatur
  deckt über den Hash, dass beide leer sind; ein Geheimtext nach F-01 ist nie leer, also sieht kein
  Eintrag wie ein Grabstein aus, und aus einem Eintrag macht der Server keinen
  (`falsche Signatur`). Der Client prüft einen Grabstein wie jede Version: Tresor, Epoche, höhere
  Version, zertifizierter Autor, der jetzt „bearbeiten“ darf. Er merkt ihn sich (in der Web-App auch
  in der Offline-Kopie, [P-22](#p-22-offline-kopie)) und nimmt für den Eintrag danach nur noch einen
  Grabstein an: Eine ältere Version ist ein zurückgespielter Stand (E-13), ein Eintrag über dem
  Grabstein wird als `deleted` abgelehnt, auch wenn ein Bearbeiter ihn signiert hat, und ein
  Grabstein, den der Server nicht mehr zeigt, fehlt (E-15). Dasselbe gilt, wo Datensätze neben
  diesem Abruf ankommen: Die Offline-Kopie ersetzt einen Grabstein nur durch einen Grabstein, und
  ein Abruf, der begann, bevor das Gerät den Grabstein hielt, und spät beantwortet wird, bringt den
  Eintrag nicht zurück (`packages/client/src/entries/device-merge.ts`). Verschwindet ein bekannter
  Eintrag ohne Grabstein, warnt der Client ebenso (E-15). Eine eigene Änderung, die auf einen Grabstein trifft,
  verwirft der Client; ein endgültiges Löschen aus dem Papierkorb unterbleibt, wenn ein anderes
  Gerät den Eintrag inzwischen wiederhergestellt hat, auch wenn er danach erneut gelöscht wurde
  (das ist ein neues Löschen mit eigener Frist). Weil auch ein Grabstein nur zählt, solange
  sein Autor bearbeiten darf, schreibt ein Schlüsselwechsel ([P-11](#p-11-austritt-und-schlusselwechsel))
  und das Herabstufen auf „lesen“ ihn neu wie jeden Eintrag.
- **Verschieben** in einen anderen Tresor ist ein neuer Eintrag dort und ein Grabstein hier, in
  dieser Reihenfolge (`packages/client/src/entries/entry-move.ts`): Der Client versiegelt den
  Inhalt, den der nächste Abgleich im alten Tresor schriebe (eine wartende Änderung, sonst die
  bekannte Version; `leaving` in `packages/core/src/sync/move.ts`), unter einem neuen EK und dem
  VKₑ des Ziels, mit einer **neuen Eintrags-ID** (eine ID kommt nach ihrem Grabstein nicht zurück,
  also könnte ein Eintrag sonst nie zurückwandern), und schreibt erst, wenn der Server des Ziels
  ihn genommen hat, den Grabstein im alten Tresor. Die Änderungsmarken nach
  [P-11](#p-11-austritt-und-schlusselwechsel) wandern mit (`moveIn`), und wie beim nächsten
  Schreiben im alten Tresor markiert `leaving` die geheimen Felder für jeden, der ihn verlassen hat
  und die Epoche der bekannten Version lesen konnte: Was er lesen konnte, bleibt „Zum Ändern“.
  Freigaben fallen mit dem Grabstein weg. Beide Schritte sind gewöhnliche Schreibvorgänge: Der
  Server verlangt im Ziel wie in der Quelle die Rolle „bearbeiten“, den Grabstein nimmt er nur mit
  der Signatur seines Autors. Was einer der Server nicht nimmt, bleibt nicht in der Warteschlange
  (wie beim Löschen): Scheitert der erste Schritt, wird nichts gelöscht und im Ziel kommt später
  nichts an; scheitert der zweite, nennt der Client die Einträge, die jetzt in beiden Tresoren
  stehen, und schreibt den Grabstein nicht später von selbst. Ein Eintrag, den ein anderes Gerät
  im alten Tresor ändert, während dieses ihn verschiebt, endet mit dem Grabstein samt dieser
  Änderung. Wer den Eintrag im alten Tresor lesen konnte, kennt seinen Inhalt weiter; der Wechsel
  in einen kleineren Kreis ändert kein Passwort.
- **Frist im Papierkorb**: 30 Tage nach `trashedAt` zeigt kein Client den Eintrag mehr; die Web-App
  (auch als Handy-App) eines Mitglieds, das bearbeiten darf, schreibt den Grabstein, sobald sie die
  Tresore das nächste Mal lädt (`apps/web/src/app-stores.ts`,
  `packages/client/src/entries/entry-trash.ts`); Extension und CLI schreiben ihn nicht. Der Server
  kann das nicht: Er sieht die Marke nicht und kann nicht signieren.
- **Schlüssel**: EK und VKₑ entstehen nur im Client. EK bleibt über die Versionen eines Eintrags
  gleich, neu bei Schlüsselwechsel ([P-11](#p-11-austritt-und-schlusselwechsel)) und Widerruf
  einer Freigabe ([P-10](#p-10-einzelnen-eintrag-teilen)); so öffnet eine Freigabe auch spätere
  Versionen. Das Format bleibt dasselbe: Jede Version trägt EK weiter unter VKₑ versiegelt, und der
  Client hält EK nur im Speicher. Ein EK ist unter VKₑ verschlüsselt, den der
  Server nicht kennt; ein VKₑ gilt nur, wenn er zur signierten Bindung im Log passt
  ([P-06](#p-06-mitgliedschafts-log)). Einen eigenen Schlüssel kann der Server so nicht
  unterschieben (E-16).

Restrisiko: Einen neuen Eintrag, den ein Client nie gesehen hat, kann der Server diesem Client
vorenthalten. Ebenso eine neue Version und damit einen Grabstein: Zeigt der Server einem Client
weiter die letzte Version, die dieser kennt, bleibt der Eintrag dort sichtbar, bis der Client den
Grabstein einmal gesehen hat. Ein Gerät ohne Offline-Kopie (Extension, CLI) vergisst mit dem
Schließen, was es gesehen hat, und erkennt einen danach zurückgespielten Eintrag nicht.

In Web-App und Extension lädt `packages/client/src/entries/entry-store.ts` die Einträge jedes
geöffneten Tresors mit `pull` und `sync` aus `packages/core` und prüft jeden Datensatz gegen das
geprüfte Log des Tresors; entsperrte Inhalte liegen nur im Speicher.

**Wehrt ab:** E-11, E-12, E-13, E-14, E-15, E-16, E-17.

### P-10 Einzelnen Eintrag teilen

```text
freigabe  = { tresor-ID, eintrags-ID, empfänger, rolle, gültig-bis, bindung, ek: F-02(empfänger, EK), teilender, zeit, signatur }
bindung   = bindung(EK, "share", tresor-ID, eintrags-ID)
ek        = F-02(zertifiziertes Bündel des Empfängers, EK, zweck = "share", kontext = tresor-ID, eintrags-ID, empfänger-ID)
signatur  = F-03(teilender, "share", tresor-ID, eintrags-ID, empfänger, rolle, gültig-bis, bindung, ek, teilender, zeit)
```

Der Teilende verpackt EK an das zertifizierte Bündel des Empfängers (F-02, Zweck `share`, Kontext
Tresor-ID, Eintrags-ID und Empfänger-ID, sodass ein Paket nicht an einen anderen Empfänger
weitergereicht werden kann) und signiert die Freigabe mit Rolle und optionalem Ablauf
(`gültig-bis` in Sekunden, 0 für keinen). Die Rolle ist vorerst nur „lesen“; sie steht schon im
signierten Format, damit „bearbeiten“ später ohne neues Format dazukommen kann. Weil EK über die
Versionen eines Eintrags gleich bleibt ([P-09](#p-09-eintrage-speichern-und-lesen)), öffnet eine
Freigabe auch spätere Versionen. Widerrufen wechselt EK und verschlüsselt den Eintrag neu, in
dieser Reihenfolge (`revokeShare` in `apps/web/src/shares/shares.ts`):

1. Der Client des Widerrufenden holt den Tresor neu und arbeitet nur mit der neuesten Version, die
   er annimmt; eine abgelehnte oder fehlende Version des Eintrags bricht den Widerruf ab.
2. Übrig bleiben die Freigaben, die `genuineShares` unter dem EK dieser Version annimmt: von einem
   zertifizierten Mitglied mit „bearbeiten“ oder „verwalten“ laut Log signiert, für genau diesen
   Eintrag und mit der Bindung dieses EK, ohne die widerrufene. Eine Freigabe, die der Server selbst
   in die Liste legt oder die unter einem älteren EK schon widerrufen wurde, wird so nicht neu
   verpackt.
3. Er schreibt den Inhalt unverändert als nächste Version unter einem neuen EK (`rekey` in
   `packages/core/src/sync/device.ts`, auch wenn eine Version unter dem alten EK dazwischenkommt).
   Ersetzt diese Version nicht genau die geprüfte, weil ein anderes Gerät dazwischen geschrieben
   hat, verpackt er keine Freigabe neu und sagt das; ihre Empfänger bekommen den Eintrag neu
   geteilt.
4. Er verpackt den neuen EK an die übrigen Empfänger neu (`reshare` in
   `packages/core/src/sync/share.ts`), mit derselben Gültigkeit.
5. Erst dann löscht der Server die Freigabe. Scheitert die neue Version, bleibt die Freigabe
   bestehen und gelistet, und die wartende Änderung verliert ihren Anspruch auf einen neuen EK: Der
   Widerruf ist nicht geschehen und lässt sich als Ganzes wiederholen, auch nach dem Sperren; eine
   spätere Änderung vollendet ihn nicht halb, ohne die übrigen Freigaben neu zu verpacken.

Der Empfänger ist kein Mitglied des Tresors; er kennt weder VKₑ noch das Log. Bevor er den Eintrag
liest, prüft sein Client (`openShared` in `packages/core/src/sync/share.ts`):

1. Die Freigabe ist an ihn gerichtet und nach seiner Uhr nicht abgelaufen.
2. Der Teilende hat ein Zertifikat, das der Firmen-Wurzelschlüssel signiert hat, und dessen
   Schlüssel hat die Freigabe signiert (E-05).
3. Der entpackte EK passt zur Bindung `bindung(EK, "share", tresor-ID, eintrags-ID)` in der
   signierten Freigabe; einen eigenen Schlüssel kann der Server so nicht unterschieben (E-16).
4. Der Datensatz gehört zu genau diesem Tresor und Eintrag (E-12), und ein zertifizierter Autor
   hat ihn signiert.
5. Der Datensatz ist nicht älter als die höchste Version, die der Empfänger von diesem Eintrag
   schon gesehen hat (E-13); die Web-App merkt sich diese Version im verschlüsselten Kontostand
   (`versions`), also über Geräte und Sitzungen hinweg.
6. Der Inhalt öffnet sich mit EK (AAD mit Tresor-ID, Eintrags-ID und Version) und ist ein Eintrag.

Umgesetzt in `packages/crypto/src/share.ts` (Verpacken, Entpacken und Bindung; Testvektor in
`packages/crypto/vectors/wrap-v1.json`), `packages/core/src/sync/share.ts` (Format, Signatur und
die Prüfung des Empfängers) und `apps/server/src/sync/share-routes.ts` (Tabelle `entry_shares`).
Der Server-Ersatz (`packages/core/src/standin/`) antwortet gleich; der gemeinsame Vertrag
(`sync/test/share-contract.ts`) zeigt gegen beide, dass der Empfänger nur diesen Eintrag
entschlüsseln kann.

Über HTTP (mit Sitzung, nur in der eigenen Firma):

| Route | Zweck |
| --- | --- |
| `PUT /api/vaults/:id/entries/:entry/shares` | Freigabe ablegen; nur aktuelle Mitglieder mit „bearbeiten“ oder „verwalten“ (sonst 403), als Teilender die angemeldete Person, Tresor und Eintrag wie im Pfad, ein bestehender Eintrag, der Empfänger ein anderes Konto derselben Firma; ersetzt eine frühere Freigabe an denselben Empfänger |
| `GET /api/vaults/:id/entries/:entry/shares` | die Freigaben eines Eintrags, für die aktuellen Mitglieder des Tresors |
| `DELETE /api/vaults/:id/entries/:entry/shares/:empfänger` | Freigabe löschen, für Mitglieder mit „bearbeiten“ oder „verwalten“ |
| `GET /api/shared` | die eigenen Freigaben, die nach der Uhr des Servers nicht abgelaufen sind |
| `GET /api/shared/:id/:entry` | die neueste Version dieses Eintrags, nur mit einer gültigen eigenen Freigabe; sonst 404, dieselbe Antwort wie für einen Eintrag, den es nicht gibt |

Andere Einträge, Versionen, Log, Schlüssel und Live-Strom des Tresors bekommt der Empfänger nicht.

In der Web-App öffnet **Teilen** im Eintrag den Dialog dazu (`apps/web/src/shares/`); den
Empfänger zeigt „Mit mir geteilt“ nur, was `openShared` angenommen hat, und eine Freigabe, deren
Datensatz sich nach einem Widerruf nicht mehr öffnet, zeigt sie nicht.

Restrisiken:

- Ohne das Log kann der Empfänger nicht prüfen, ob der Autor des Datensatzes den Tresor bearbeiten
  darf. Einen Datensatz unter EK kann aber nur bauen, wer EK kennt, also ein Mitglied des Tresors
  oder ein Empfänger einer Freigabe; der Server allein kann es nicht.
- **Alte Versionen:** Kennt der Empfänger einen geteilten Eintrag noch nicht oder hat er seinen
  Kontostand verloren, kann ihm der Server eine ältere Version des Eintrags ausliefern, die mit
  demselben EK verschlüsselt ist; erst ab der ersten gesehenen Version lehnt sein Client ältere ab
  (Schritt 5). Neuere Versionen kann der Server ihm vorenthalten.
- **Schlüsselwechsel:** Ein Schlüsselwechsel ([P-11](#p-11-austritt-und-schlusselwechsel))
  gibt jedem Eintrag des Tresors einen neuen EK. Der Client des Verwalters verpackt danach jede
  Freigabe neu, die unter dem EK der ersetzten Version echt ist (`genuineShares` gegen das Log nach
  dem Austritt), wie beim Widerruf mit `reshare`; Freigaben, die die ausgetretene Person signiert
  hat oder die an sie gingen, nicht. Hat ein anderes Gerät den Eintrag dazwischen geschrieben,
  bleibt seine Freigabe unter dem alten EK und öffnet die neue Version nicht.
- **Teilender verlässt den Tresor:** Der Server liefert eine Freigabe weiter aus, auch wenn ihr
  Teilender den Tresor inzwischen verlassen hat oder nur noch lesen darf; der Empfänger kennt das
  Log nicht und merkt es nicht. Nach dem Entfernen folgt ein Schlüsselwechsel (P-11), der ihre
  Freigaben nicht neu verpackt; danach öffnen sie keine neue Version mehr. Bis dahin
  liest der Empfänger, was er vorher auch lesen konnte. Die Mitglieder sehen eine solche Freigabe
  im Dialog nicht mehr, weil `genuineShares` nur Freigaben aktueller Bearbeiter annimmt, und können
  sie dort darum nicht entfernen; ein Widerruf einer anderen Freigabe des Eintrags verpackt sie
  aber nicht neu, sodass auch er sie beendet.
- **Widerruf:** Ein Widerruf ohne neuen EK nimmt dem Empfänger nur, was der Server ihm noch
  ausliefert; erst der neue EK schützt spätere Versionen. Was der Empfänger vor dem Widerruf
  gelesen hat, kennt er weiter, auch das Passwort; es gilt erst nach einer Änderung wieder als
  sicher. Ein Server, der dem Widerrufenden einen abgespaltenen, älteren Stand als neuesten zeigt
  (eine Gabelung wie E-08 beim Log), kann ihn eine unter dem damaligen EK widerrufene Freigabe neu
  verpacken lassen; das verhindert erst ein Abgleich der Versionen über alle Geräte. Geht die
  Antwort auf die neue Version verloren, obwohl der Server sie gespeichert hat, sind die übrigen
  Freigaben nicht neu verpackt und müssen neu geteilt werden.
- **Kontostand:** Lehnt der Server das Schreiben des Kontostands ab, merkt sich der Empfänger die
  gesehene Version nur bis zum Sperren; danach kann ihm der Server wieder eine ältere ausliefern.

**Wehrt ab:** E-05, E-12, E-13, E-16.

### P-11 Austritt und Schlüsselwechsel

Wer geht, behält, was er schon entschlüsselt hat, und die Tresor-Schlüssel der Epochen, in denen er
Mitglied war; davor schützt kein Protokoll (ETH-Studie, E-26; ebenso die Whitepaper von Bitwarden,
1Password und Passbolt). Der Schlüsselwechsel sorgt dafür, dass er nichts liest, was danach
geschrieben wird, und die Änderungs-Markierung dafür, dass das, was er lesen konnte, geändert wird.

1. **Entfernen und Schlüsselwechsel**: Ein Verwalter signiert `entfernen` und gleich danach
   `schlüsselwechsel` (Epoche e + 1) im Log. Der Eintrag `schlüsselwechsel` nennt den
   Unterzeichner als Konto, ohne Fingerabdruck und Rolle, mit der Bindung von VKₑ₊₁ (F-02).
2. **Neuer Tresor-Schlüssel**: Der Client erzeugt VKₑ₊₁ und verpackt es an **jedes** Mitglied, das
   das geprüfte Log nach dem Entfernen noch nennt, auch an eines, dessen Zeit abgelaufen ist (ein
   späteres `rolle` lässt es wieder herein, und der Server gibt Schlüssel nur aktuellen
   Mitgliedern). Verpackt wird nur an ein Bündel, dessen Zertifikat der Firmen-Wurzelschlüssel für
   genau dieses Konto signiert hat und dessen Fingerabdruck das Log für das Mitglied nennt; fehlt
   eines, bricht der Wechsel ab, statt jemanden still auszulassen oder an einen fremden Schlüssel
   zu verpacken (E-05).
3. **Neu verschlüsseln**: Jeder Eintrag wird als nächste Version in Epoche e + 1 geschrieben, mit
   neuem EK unter VKₑ₊₁ (EK wechselt mit der Epoche, P-09). Das ausgetretene Mitglied kennt die
   alten EK; mit ihnen liest es keine spätere Version, auch nicht das geänderte Passwort.
4. **Änderungs-Markierung**: Ersetzt die neue Version eine, die in einer Epoche lag, deren Schlüssel
   die Person hatte, markiert der Client jedes geheime Feld (Art `secret` oder `totp` mit Wert), das
   noch den Wert jener Version hat, „Zum Ändern“; ein Passwort, das eine wartende Änderung neu
   setzt, hat die Person nie gesehen. Die Markierung steht im Inhalt des Eintrags (P-09), also verschlüsselt, mit jeder
   Version signiert und für alle Mitglieder sichtbar; der Server kann sie nicht unbemerkt
   entfernen:

   ```text
   toChange = [ { account: Konto-ID (base64url), at: Zeit des Wechsels (Unix-Sekunden),
                  fields: [ IDs der geheimen Felder ] }, … ]          (fehlt, wenn leer)
   ```

   Ein Feld verlässt die Markierung, sobald sein Wert sich ändert oder es gelöscht wird; mit dem
   letzten Feld geht die Markierung. Die Markierungen gehören dem Kern, nicht dem Dialog: Eine
   Änderung übernimmt die Markierungen der Version, die sie ändert, und ein Dialog, der sie nicht
   kennt, kann keine verlieren. Beim Zusammenführen (P-21) bleibt eine Markierung des gemeinsamen
   Stands nur mit den Feldern, die beide Seiten behalten haben; eine neue mit den Feldern, die eine
   Seite markiert hat – aber nur, solange der zusammengeführte Wert der markierte ist: Ein Passwort,
   das die andere Seite inzwischen geändert hat, hat die Person nie gesehen. Weil die Markierung
   erst beim Schreiben gesetzt wird, nach dem Zusammenführen, markiert sie auch eine Änderung, die
   ein anderes Mitglied kurz vorher noch in der alten Epoche geschrieben hat.
5. **Austritts-Bericht**: Eine reine Funktion auf dem Gerät des Verwalters (`exitReport`) nennt je
   Tresor die Rolle der Person, seit wann und bis wann sie Mitglied war, und jeden Eintrag, den sie
   lesen konnte, mit den Namen seiner geheimen Felder. Lesen konnte sie einen Eintrag, dessen
   neueste Version in einer ihrer Epochen liegt (vom ersten `aufnehmen` bis zum letzten `entfernen`,
   abgelaufen oder nicht), oder der nach dem Wechsel noch ihre Markierung trägt. Der Server sieht
   den Bericht nie.

**Was der Client prüft.** Aus dem Log weiß jeder Client, ob ein Wechsel aussteht (`rotationDue`:
ein `entfernen` ohne späteren `schlüsselwechsel`). Er nimmt einen Tresor-Schlüssel nur gegen die
Bindung seiner Epoche (`openRings`): Fehlt der Schlüssel der aktuellen Epoche, hält der Server den
Wechsel zurück (`key-withheld`); ein alter Schlüssel als neuer ausgegeben passt nicht zur Bindung
(`not-committed`, E-16); ein Schlüssel einer Epoche, die das Log nicht zeigt, verrät ein gekürztes
Log (`no-epoch`, E-07). Ältere Schlüssel behält er nur zum Lesen von Versionen, die noch nicht neu
verschlüsselt sind; geschrieben wird nur unter dem Schlüssel der aktuellen Epoche des Logs, sonst
schreibt der Abgleich nichts (`stale-key`). Ein Datensatz einer Epoche, die das geprüfte Log nicht
erreicht, ist ein zurückgehaltener Wechsel oder ein zurückgespieltes Log (`newer-epoch`), kein
Update. Einen Datensatz, den die Person nach dem Austritt noch mit dem alten Schlüssel schreibt,
lehnt jeder Client ab: Sie ist laut Log kein Mitglied mehr (`not-editor`), gleich, ob sie in der
alten Epoche bearbeiten durfte und welche Version sie angibt; auch eine Version, die sie damals
selbst geschrieben hat, nimmt ein Client nach ihrem Austritt nicht mehr neu an.

**Die Epoche eines Eintrags geht nie zurück.** Ein Client nimmt keine neuere Version eines
Eintrags an, deren Epoche älter ist als die der Version, die er schon hat (`older-epoch`). Ein
ehrlicher Schreiber versiegelt die nächste Version unter dem Schlüssel der aktuellen Epoche, und
der Server nimmt nur sie; eine neuere Version in einer älteren Epoche hat also jemand geschrieben,
dem der Server den Wechsel vorenthalten hat (Gabelung, E-08). Sie ist echt – von einem Mitglied
signiert, das bearbeiten darf, gebunden an Tresor, Eintrag, Version und Epoche –, aber die
ausgetretene Person kann sie mit dem alten Schlüssel lesen, und sie trägt die Markierungen des
Wechsels nicht. Ohne die Regel verdrängte sie beim Abgleich die neu verschlüsselte Version samt
Markierung; jetzt bleibt die Version der neueren Epoche, der Abgleich meldet den Angriff und
schreibt nichts darauf. Was ein Mitglied offline geändert hat, bevor es vom Wechsel erfuhr, wartet
als Inhalt, nicht als Geheimtext, in der Warteschlange: Versiegelt wird erst beim Abgleich, unter
dem Schlüssel der Epoche, die das geprüfte Log dann nennt, zusammengeführt mit der neu
verschlüsselten Version und markiert. Ein schon versiegelter Datensatz wird nie neu verschlüsselt
übernommen. Eine ältere Version derselben Epoche bleibt lesbar, solange keine neuere Epoche des
Eintrags bekannt ist: So liest der Client einen Eintrag, den der Server vor dem rotierenden Gerät
versteckt hat. Bringt eine Antwort mehrere Versionen eines Eintrags, wägt der Client sie in der
Reihenfolge ihrer Versionen, damit die Reihenfolge des Servers die Regel nicht umgeht. Die Regel
steht in `pull` (`packages/core/src/sync/device.ts`), für die Offline-Kopie in `keepRecords`
([P-22](#p-22-offline-kopie)) und dort, wo ein Abgleich, der von einem älteren Stand ausging, in
den Stand im Speicher kommt (`newestOf` in `packages/client/src/entries/device-merge.ts`).

**Austritt aus der Firma.** `DELETE /api/members/:id` (Inhaber für alle anderen, Admins nur für
Mitarbeiter, nie sich selbst) markiert das Konto als ausgetreten (`accounts.left_at`), löscht
sofort alle seine Sitzungen, Zugriffsanfragen, Freigaben an es, einen
verpackten Wurzelschlüssel und die offenen Einladungen, die es erstellt hat (es kennt Token und
Geheimnis), und schreibt `member-left` ins Audit-Log. Danach kommt es mit keiner Sitzung mehr unter
`/api`, und ein Live-Stream, den es noch offen hat, endet vor der nächsten Meldung. Schlüssel und Zertifikat bleiben, denn die Logs, die es signiert hat,
müssen weiter prüfbar sein; `GET /api/members` nennt die Zeit des Austritts (`leftAt`). Aus den
Tresoren entfernen und den Schlüssel wechseln kann nur der Client eines Verwalters; was er noch
schuldet, sagt `dueExits` aus dem geprüften Log und den Ausgetretenen.

**Auf dem Server.** `POST /api/vaults/:id/log` nimmt einen `schlüsselwechsel` nur mit
`wrappedKeys`: dem neuen Schlüssel für genau die Mitglieder, die das Log nach dem Eintrag nennt, je
einmal und in der Größe eines verpackten Schlüssels; jeder andere Eintrag trägt keine solche Liste.
Er legt die Schlüssel unter der neuen Epoche ab (Tabelle `vault_keys`) und löscht bei `entfernen`
alle Schlüssel der Person für diesen Tresor, auch die alten. `PUT /api/vaults/:id/records` nimmt
eine Version nur in der Epoche des neuesten Log-Eintrags, sonst `409` mit `error: "epoch"` und dem
aktuellen Stand: Wer noch mit dem alten Schlüssel schreibt, schreibt für jemanden, der gegangen
ist. Der Server-Ersatz antwortet gleich (Vertrag `sync/test/rotation-contract.ts`).

**In der Web-App** (K-307 Teil b, `apps/web/src/vaults/exit.ts`):

1. **Aus dem Tresor entfernen** nimmt die Person heraus und mit ihr jeden, den das Log noch nennt
   und der laut Mitgliederliste die Firma verlassen hat, damit der neue Schlüssel keinen von ihnen
   erreicht. Es prüft jedes `entfernen` gegen das Log, wie es danach steht
   (`verifyLog`), signiert danach den `schlüsselwechsel` (`rotateVaultKey`) und schickt beides der
   Reihe nach; nimmt der Server einen Eintrag nicht, geht der Rest nicht hinaus, und ein Entfernen
   ohne Wechsel holt der Verwalter-Client später nach. Danach versiegelt er den Namen des Tresors
   unter VKₑ₊₁; bis dahin liest jeder Client einen Namen mit dem Schlüssel seiner eigenen Epoche.
2. Er lädt den Tresor neu, holt die Einträge vom Server und schreibt jeden, der noch in einer
   früheren Epoche liegt, und jede wartende Änderung neu (`rotateEntries`); was schon in der
   aktuellen Epoche liegt, bekommt keine neue Version.
3. Er verpackt die Freigaben der neu geschriebenen Einträge neu (P-10), aber keine von oder an
   jemanden, der den Tresor oder die Firma verlassen hat, auch wenn der Server sie noch auflistet.
4. **Aus der Firma entfernen** ruft `DELETE /api/members/:id`; danach lädt der Client die Tresore
   neu. Nach jedem Laden der Tresore holt ein Verwalter-Client nach, was seine Tresore schulden
   (`dueExits` mit den Konten, die laut Mitgliederliste ausgetreten sind): ein Entfernen mit
   Wechsel, einen Wechsel nach einem Entfernen, das der Server ohne ihn behalten hat, und Einträge
   einer früheren Epoche, etwa weil das Neuschreiben scheiterte oder der Server sie dem
   rotierenden Gerät verborgen hatte. Jeder Tresor kommt dabei je Stand des Logs einmal dran, und
   immer nur ein Austritt zur Zeit, damit ein Neuladen mitten im Austritt nicht dieselben Einträge
   zugleich schreibt.
5. **Jedes Schreiben kennt die früheren Austritte**: Der `SyncContext` trägt sie
   (`exposures`, aus dem geprüften Log mit `pastExposures`: wer entfernt wurde und nicht wieder
   aufgenommen ist, wann, und die Epochen seiner Schlüssel). Ersetzt eine Version eine aus einer
   dieser Epochen, markiert der Kern die geheimen Felder mit unverändertem Wert für diese Person,
   gleich, ob ein Schlüsselwechsel sie gesehen hat. Ein Eintrag, den der Server vor dem
   rotierenden Gerät versteckt hat, bekommt so seine Markierung, sobald ihn jemand schreibt (Test
   gegen den lügenden Server in `packages/core/src/adversary/exit.test.ts`).
6. **Solange ein Wechsel aussteht** (`rotationDue`), schreibt kein Client: Der Abgleich bricht ab
   (`rotation-due`), die Web-App nimmt eine Änderung gar nicht erst in die Warteschlange, bietet
   weder Anlegen noch Bearbeiten an und zeigt den Hinweis, dass im Tresor ein Schlüsselwechsel
   aussteht. Lesen bleibt möglich, auch aus der Offline-Kopie.
7. Die Markierungen stehen unter **Zum Ändern** mit dem Namen der Person, dem Tag und den Feldern;
   der **Austritts-Bericht** (`exitReport`) liegt in den Mitgliedern neben jeder ausgetretenen
   Person und rechnet aus den Tresoren, die das Gerät öffnen kann.

Umgesetzt in `packages/core/src/membership/rotation.ts` (`rotateVaultKey`, `removeAndRotate`,
`openRings`, `dueExits`), `membership/exit-report.ts` (`exitReport`, `pastExposures`),
`sync/change-marks.ts`, `sync/device.ts` (`rotateEntries`, ältere Schlüssel zum Lesen,
`exposures`, `newer-epoch`, `older-epoch`, `stale-key`, `rotation-due`), mit Mutation-Tests bei 100 %, in
`apps/server/src/sync/log-routes.ts`, `sync/scope.ts` und `apps/server/src/account/members.ts`
(Migration `0019_members_left`), in `packages/client/src/vaults/vaults.ts` (Schlüssel aller
Epochen über `openRings`), `packages/client/src/entries/entry-rotation.ts` und in der Web-App unter
`apps/web/src/vaults/exit.ts` und `apps/web/src/members/member-exit.tsx`.

Restrisiken:

- **Vor dem Wechsel versteckter Eintrag:** `rotateEntries` verschlüsselt nur die Einträge neu, die
  das rotierende Gerät kennt. Hält der Server einen Eintrag vor diesem Gerät zurück, bleibt er in
  der alten Epoche, bis ein Verwalter-Client ihn sieht und neu schreibt oder jemand ihn ändert;
  markiert wird er dann so oder so (Schritt 5). Bis dahin lesen ihn die Mitglieder mit dem alten
  Schlüssel, den auch die ausgetretene Person hat; neu ist für sie daran nichts.
- Bis ein Verwalter-Client den Wechsel macht, entscheidet der Server allein; die Person kennt bis
  dahin den Schlüssel der aktuellen Epoche. Darum schreibt solange kein Client (Schritt 6), und
  ein Verwalter-Client holt den Wechsel nach, sobald er die Tresore lädt. Geht kein Verwalter
  online, bleibt der Tresor nur lesbar.
- **Austritt nach dem Wort des Servers:** Wer die Firma verlassen hat, sagt die Mitgliederliste
  des Servers (`leftAt`), unsigniert. Behauptet ein Server das zu Unrecht, entfernt ein
  Verwalter-Client die Person aus seinen Tresoren und wechselt den Schlüssel, nie aber das eigene
  Konto, mit dem er angemeldet ist. Das nimmt Zugriff,
  gibt aber keinen; die Person lässt sich wieder aufnehmen, und das Log zeigt, wer sie wann
  entfernt hat. Den Zugang zum Server kann ein Server ohnehin jederzeit nehmen.
- Der Austritts-Bericht kennt nur die Tresore, die das Gerät des Verwalters öffnen kann; ein
  Tresor, in dem er nicht Mitglied ist, fehlt darin.
- Was die Person vor dem Austritt gelesen hat, kennt sie weiter; diese Passwörter gelten erst nach
  ihrer Änderung als sicher.
- Ein Server kann einem Mitglied, das sich den neueren Stand nie gemerkt hat, das Log von vor dem
  Austritt zeigen. Es schreibt dann unter dem alten Schlüssel, was ein ehrlicher Server ablehnt;
  sobald es einen neu verschlüsselten Eintrag sieht, merkt es den Angriff (`newer-epoch`). Was es
  bis dahin schreibt, kann die ausgetretene Person lesen. Jedes Mitglied, das den Eintrag schon in
  der neuen Epoche hat, lehnt diese Versionen ab (`older-epoch`); ein Gerät, das den Eintrag noch
  nie gesehen hat, kann es nicht wissen und zeigt sie (wie das Restrisiko in
  [P-09](#p-09-eintrage-speichern-und-lesen)). Sein nächstes Schreiben geht trotzdem unter den neuen
  Schlüssel mit neuem EK und markiert, was die Person lesen konnte (Schritt 5); spätere Änderungen
  liest sie nicht.
- Clients älterer Versionen kennen `toChange` nicht und verlieren die Markierung beim nächsten
  Schreiben.
- Freigaben einzelner Einträge (P-10) verpackt der Verwalter-Client nach dem Wechsel neu; eine
  Freigabe eines Eintrags, den ein anderes Gerät mitten im Wechsel geschrieben hat, öffnet die
  neue Version nicht mehr und muss neu geteilt werden.
- War die Person der einzige Verwalter eines Tresors, kann niemand den Schlüssel wechseln; das löst
  erst die Firmen-Recovery (Teil c); der Notfallzugriff (Teil d) lässt nur lesen.

**Wehrt ab:** E-26, E-16, E-07.

### P-12 Recovery-Kit

Ein Recovery Key (256 Bit) verschlüsselt AK (F-01, Weg `recovery`). Das Kit ist ein Blatt,
gedruckt oder als PDF, mit Firmenname (F-07 v2, ohne ihn „Eigene Firma“; die Zeile fehlt, solange das Gerät die Richtlinie nicht geprüft hat), Server-Adresse, Konto, Secret Key und Recovery Key und QR-Code. Der Recovery Key
steht als `R1-` und 52 Zeichen Crockford-Base32 in Fünfergruppen mit einem Prüfzeichen (mod 37) da,
das jeden einzelnen Tippfehler erkennt. Es wird auf dem Gerät erzeugt und nie hochgeladen. Wer das Kit nutzt,
legt danach einen neuen Recovery Key an.

Passphrase vergessen: Das Gerät meldet sich mit dem Recovery Key an ([P-02](#p-02-anmelden)), lädt
die Geheimtexte und öffnet AK mit dem Recovery Key. Dann wählt der Benutzer eine neue Passphrase,
und das Gerät erzeugt ein neues Konto-Salt und einen neuen Recovery Key, verpackt AK unter beiden neu
und ersetzt in einem Schritt (`PUT /api/account/unlock`) beide Geheimtexte, das Salt und beide
Anmelde-Schlüssel. Der Server nimmt das nur mit einer Signatur des bisherigen Recovery-Anmelde-
Schlüssels über Konto und alle neuen Werte an (Zweck `unlock-renewal`) und nur mit Geheimtexten in
der Größe eines verpackten AK: Eine Sitzung allein, etwa ein gestohlenes Token, ersetzt nichts.

Danach melden die alte Passphrase und der alte Recovery Key nicht mehr an. AK bleibt aber derselbe,
damit nichts anderes neu verpackt werden muss; wer den alten Recovery-Geheimtext aufbewahrt hat –
der Server oder wer eine frühere Antwort mitgelesen hat –, öffnet AK mit dem alten Recovery Key
weiterhin. Ist das Kit in fremde Hände geraten, schützt erst die Erneuerung von AK und der
Benutzer-Schlüssel (unten, K-307 Teil e).

Ein Gerät, das das Konto kennt, behält seinen Secret Key, sodass die übrigen Geräte weiter
funktionieren; ein fremdes Gerät kennt ihn nicht und erzeugt einen neuen, den das neue Kit zeigt.

Der QR-Code enthält nur einen Link auf die Entsperr-Seite des Servers mit Konto-ID und Secret Key im
Fragment (`/unlock#account=…&secret=…`), das der Browser nicht an den Server schickt; die App liest
es beim Öffnen und entfernt es sofort aus der Adresse und dem Eintrag im Verlauf, ob danach entsperrt
wird oder nicht, auch wenn der Link in einem Tab aufgeht, der schon auf `/unlock` steht
([P-04](#p-04-neues-gerat)). Der
Recovery Key steht nie im QR-Code: Ein Foto des Codes allein öffnet kein Konto, es braucht weiter die
Passphrase. Das PDF schreibt die Web-App selbst (`apps/web/src/kit/`), ohne PDF-Bibliothek; den
QR-Code erzeugt `uqr`.

**Drucken** druckt denselben Inhalt über den Druckdialog des Browsers (`kit-sheet.tsx`): ein eigenes
Element neben der App, das nur im Druck sichtbar ist und dann als Einziges, solange das Kit auf dem
Bildschirm steht. Seine Druckseite hat keinen Rand, damit der Browser weder Adresse noch Titel dazudruckt.
Secret Key und Recovery Key stehen nie im Titel, in der Adresse oder im Dateinamen. Was der
Druckertreiber oder ein Drucker im Netz zwischenspeichert, liegt außerhalb von Kennwort. In der
Mobile-App fehlt der Knopf: `wry` bringt den WebViews von Android und iOS keinen Druckdialog mit.

#### Schlüssel erneuern nach einem Kit in fremden Händen (K-307 Teil e)

Das Kit trägt Secret Key und Recovery Key. Wer beides hat und dazu einen Recovery-Geheimtext (der
Server, ein Dieb der Datenbank, wer eine frühere Antwort mitgelesen hat), öffnet AK und damit den
Schlüsselblock: die privaten X-Wing- und Ed25519-Schlüssel. Mit dem X-Wing-Schlüssel entpackt er
jeden Tresor-Schlüssel, der je an das Konto verpackt wurde und auf dem Server liegt. Ein neuer AK
allein hilft darum nicht; es braucht neue Benutzer-Schlüssel und in jedem Tresor des Kontos einen
Schlüsselwechsel. Vorbild sind das Neu-Erzeugen des Secret Key bei 1Password und der Wechsel des
Kontoschlüssels bei Bitwarden: Beide verschlüsseln alles unter neuen Schlüsseln und melden die
anderen Geräte ab; anders als dort bezeugt hier nicht der alte Schlüssel das neue Bündel.

1. **Neue Schlüssel** (**Einstellungen → Schlüssel erneuern**, `renewKeys` in
   `packages/client/src/account/renewal.ts`, `rekeyAccount` in `packages/core/src/account/rekey.ts`):
   Das entsperrte Gerät fragt die Passphrase noch einmal ab und prüft sie gegen den Geheimtext auf
   dem Server, bevor es etwas ändert, denn ein Tippfehler sperrte das Konto für immer. Dann erzeugt
   es AK′, einen neuen Secret Key, ein neues Konto-Salt, neue X-Wing- und Ed25519-Schlüssel und einen
   neuen Recovery Key; die Passphrase bleibt und wird mit dem neuen Secret Key neu abgeleitet (F-05).
   Schlüsselblock und Kontozustand (zusammengeführt mit dem des Servers, Zähler um eins höher) kommen
   unter AK′, AK′ unter Passphrase und Recovery Key. Jeden Tresor-Schlüssel, den das Gerät hält, jeder
   Epoche, verpackt es an das neue Bündel (F-02), damit es weiter liest, bis jeder Tresor wechselt.
   Die ID des persönlichen Tresors, die aus dem alten AK abgeleitet war, steht danach im
   Kontozustand (`personalVault`).
2. **Auf dem Server** (`PUT /api/account/rekey`, `apps/server/src/account/rekey.ts`): ersetzt in
   einer Transaktion Bündel, Schlüsselblock, Kontozustand, beide Geheimtexte von AK, das Salt, beide
   Anmelde-Schlüssel und die verpackten Tresor-Schlüssel des Kontos, nur mit dem Beweis nach F-11
   durch den bisherigen Ed25519-Schlüssel, nur auf dem Zähler, den er hält (sonst `409`), und nur mit
   Tresor-Schlüsseln, die das Konto schon hält, je einmal. Er legt das bisherige Zertifikat in die
   Geschichte (`superseded_certificates`), führt das Konto ohne Zertifikat, löscht alle anderen
   Sitzungen (die anderen Geräte koppeln neu, P-04), alle Passkeys des Kontos (wer das Kit hatte,
   konnte mit einer Sitzung der alten Schlüssel einen eigenen anlegen) und alles, was die alten Schlüssel öffnen oder
   signiert haben: die Hinterlegung der Firmen-Recovery, an das alte Bündel verpackte Wurzel- und
   Recovery-Schlüssel, Freigaben und Notfallzugriffe an das Konto und von ihm. Gegen jemanden, der
   die alten Geheimtexte schon kopiert hat, hilft das Löschen nicht, nur gegen einen späteren
   Diebstahl.
3. **Das Gerät** öffnet das Konto unter AK′ mit derselben Sitzung, merkt sich den neuen Secret Key,
   ersetzt die Offline-Kopie ([P-22](#p-22-offline-kopie)) ganz, hinterlegt AK′ für die
   Firmen-Recovery neu (P-13), signiert `account-rekey` mit dem neuen Schlüssel ins Audit-Log (P-20)
   und zeigt das neue Recovery-Kit mit dem Vergleichscode des neuen Bündels (F-04).
4. **Neues Zertifikat** (`certifyRenewed` in `packages/core/src/membership/members.ts`): Die
   Mitgliederliste zeigt das Konto als „Neue Schlüssel“ (Status `renewed`: kein Zertifikat, aber ein
   früheres des gemerkten Wurzelschlüssels). Ein Inhaber oder Admin vergleicht den Code mit der
   Person, am besten persönlich oder am Telefon, und stellt erst dann ein Zertifikat für das neue
   Bündel aus, mit der Rolle des Kontos und später als jedes, das er für das Konto gesehen hat; der
   Server nimmt es nur später als jedes frühere. Hält das Konto selbst den Wurzelschlüssel (Inhaber
   oder Admin), zertifiziert es sein neues Bündel sofort selbst: Es ist dieselbe Person.
5. **In jedem Tresor** (`apps/web/src/vaults/renewals.ts`, `rekeyMember` und `dueRekeys` in
   `packages/core/src/membership/renewal.ts`): Sobald das neue Zertifikat steht, signiert der Client
   des Kontos mit dem neuen Schlüssel eine `schlüsselerneuerung` in jedem seiner Tresore, gleich mit
   welcher Rolle; für andere tut das der Client eines Verwalters. Danach steht ein Wechsel aus, den
   ein Verwalter-Client wie nach einem Austritt signiert ([P-11](#p-11-austritt-und-schlusselwechsel)):
   VKₑ₊₁ an jedes Mitglied, also an das neue Bündel, alle Einträge neu verschlüsselt, Freigaben neu
   verpackt. Markiert wird nichts, denn niemand ist gegangen. Bis beides im Log steht, schreibt in dem
   Tresor niemand (`superseded`, `rotationDue`), und jeder Client warnt.

**Warum `schlüsselerneuerung` statt `entfernen` und `aufnehmen`:** Ist die Person der einzige
Verwalter eines Tresors, wie immer im persönlichen Tresor, kann sie sich nicht entfernen und dann
wieder aufnehmen: Nach dem Entfernen ist niemand mehr Verwalter. Ein eigener Eintrag tut beides in
einem Schritt, mit derselben Rolle und demselben Ablauf, und das Mitglied darf ihn mit dem neuen
Schlüssel selbst signieren.

**Was andere Clients prüfen.** Ein Client nimmt das neue Bündel nur mit einem neueren Zertifikat des
gemerkten Wurzelschlüssels (P-07); ein Server, der das alte weiter als aktuelles ausliefert, ist
entlarvt, sobald der Client das neue einmal gesehen hat (ungültig), und ein Log mit einer
`schlüsselerneuerung` verifiziert ohne das neue Zertifikat nicht. Mit dem alten Schlüssel signierte
Log-Einträge gelten nur bis zur Ausstellung des neuen Zertifikats (P-06), Datensätze nur, solange das
Log das alte Bündel nennt, und danach bis zum Wechsel (P-09, ohne signierte Zeit): Was die Person
vorher schrieb, muss ein Gerät, das es noch nicht hatte, vor dem Wechsel öffnen, sonst schriebe der
Wechsel eine ältere Fassung darüber. Freigaben und Notfallzugriffe, die der alte
Schlüssel signiert hat, gelten nicht mehr: Wer das Kit hat, kann mit ihm beliebig zurückdatierte
signieren, und ein Client, der sie mit dem neuen Schlüssel neu verpackte, bezeugte die Fälschungen.
Die Person gibt sie neu; die Seite sagt das vorher.

Kein Format der Geheimtexte ändert sich: AK′, Schlüsselblock, Tresor-Schlüssel und Log-Einträge nutzen
F-01, F-02, F-03 und P-06 wie bisher. Neu sind F-11 mit eigenen Testvektoren, der Vergleichscode nach
F-04 und die Aktion `schlüsselerneuerung` im Log.

Restrisiken:

- **Zwischen Erneuerung und neuem Zertifikat** verifiziert das alte Zertifikat Log-Einträge ohne
  zeitliche Grenze, denn das Ende des alten Bündels sagt nur der Server, unsigniert. Ein ehrlicher
  Server nimmt vom alten Schlüssel nichts mehr an, weil die alten Anmelde-Schlüssel und Sitzungen weg
  sind; ein bösartiger Server, der mit dem Dieb zusammenarbeitet, kann bis dahin Log-Einträge im
  Namen der Person einschieben. Die Tresore schreiben in dieser Zeit nichts.
- **Datensätze ohne Zeit:** Bis ein Tresor nach der `schlüsselerneuerung` den Wechsel hat, nimmt
  ein Client einen Datensatz, den der alte Schlüssel signiert, als von der Person. Ein ehrlicher
  Server nimmt ihn nicht (keine Sitzung, kein Passkey), und niemand schreibt in dem Tresor, bis
  Erneuerung und Wechsel stehen.
- **Zurückdatierte Log-Einträge** des alten Schlüssels sind möglich, solange im Tresor seit dem neuen
  Zertifikat niemand geschrieben hat und die Zeit noch vor dem Zertifikat liegt (wie das Restrisiko
  abgelaufener Verwalter in P-06).
- **Andere Geräte** werden abgemeldet; ihre Offline-Kopie öffnet weiter mit altem Secret Key und
  Passphrase den alten Stand, nichts Neueres. „Dieses Gerät abmelden“ löscht sie.
- **Inhaber und Admins** halten den privaten Wurzelschlüssel und als Inhaber den
  Firmen-Recovery-Schlüssel im Kontozustand bzw. an ihr Bündel verpackt; ist ihr Kit in fremden
  Händen, sind auch diese verraten. Den Wurzelschlüssel ersetzt dann ein Inhaber mit „Neuen
  Firmenschlüssel anlegen“ (P-07), den Recovery-Schlüssel „Neuen Recovery-Schlüssel anlegen“ (P-13).
- **Wer erneuert, ehe der Dieb es tut:** Der Dieb kann mit dem alten Schlüssel selbst erneuern und
  die Person aussperren; ein neues Zertifikat bekommt er ohne den Vergleich mit einem Inhaber oder
  Admin aber nicht, und die Person meldet sich dort.

**Wehrt ab:** E-01, E-05, E-07.

### P-13 Firmen-Recovery

Standard für Firmen, pro Firma abschaltbar (Projektplan, Entscheidungen): Wer Passphrase,
Recovery-Kit und Geräte verloren hat, bekommt über einen Inhaber wieder Zugang. Vorbild sind die
„Account Recovery“ von Bitwarden (der Schlüssel des Benutzers an den öffentlichen Schlüssel der
Organisation verpackt) und die Account Recovery von Passbolt (eine Anfrage, die ein Admin freigibt);
anders als dort prüfen die Clients jeden Schritt gegen die vom Wurzelschlüssel signierte
Richtlinie, nicht gegen das Wort des Servers. Die Verpackung ist F-02 (X-Wing als KEM wie im
Basismodus von RFC 9180, mit Bindung an den Empfänger).

**Schlüssel anlegen, Schalter in der Richtlinie.** Der Client eines Inhabers erzeugt ein
X-Wing-Schlüsselpaar, verpackt den privaten Teil an jeden zertifizierten Inhaber (F-02, Zweck
`company-recovery-key`, Kontext Firmen-ID und Konto-ID) und signiert die nächste Richtlinie (F-07)
mit `recovery = 1` und dem Fingerabdruck des Schlüssels (F-04). `PUT /api/company/recovery-key`
nimmt alle drei in einem Schritt, nur von einem Inhaber, nur mit Paketen für genau die aktuellen
Inhaber, nur mit einer neueren, vom Wurzelschlüssel signierten Richtlinie, deren Fingerabdruck der
mitgeschickte öffentliche Schlüssel hat; `GET /api/company` gibt den öffentlichen Teil heraus. Ein
Inhaber nimmt seinen Teil (`GET /api/account/recovery-grant`) nur, wenn dessen öffentlicher Teil den
Fingerabdruck der gültigen Richtlinie hat; einen Schlüssel, den der Server selbst verpackt hat,
lehnt er ab. Ausschalten ist eine neue Richtlinie mit `recovery = 0` (`PUT /api/company/policy`);
dann löscht der Server Schlüssel, Pakete und alle Hinterlegungen. Eine Richtlinie mit Recovery an
nimmt diese Route nur mit dem Fingerabdruck des Schlüssels, den der Server schon hält (etwa für eine
neue Sperrzeit). Wird jemand Inhaber, verpackt der Client des Inhabers, der die Rolle gibt, den
privaten Teil mit (`recoveryGrant` an `PUT /api/members/:id/role`); der Server verlangt das, solange
die Firma einen Recovery-Schlüssel hat, und löscht das Paket, wenn jemand kein Inhaber mehr ist oder
geht.

**Hinterlegen (F-08).** Jedes Konto hält seine Hinterlegung beim Öffnen selbst aktuell: Es lädt die
Richtlinie, prüft sie unter dem gemerkten Wurzelschlüssel und gegen die höchste gesehene Version
(P-07) und verpackt AK nur an den öffentlichen Schlüssel, dessen Fingerabdruck die Richtlinie nennt
(`depositFor` in `packages/core/src/membership/recovery-deposit.ts`). Liefert der Server einen
anderen Schlüssel oder keinen, entsteht keine Hinterlegung, und die Seite „Mitglieder“ sagt das.
Die Hinterlegung, die der Server hält (`GET /api/account/recovery-deposit`), prüft der Client
selbst: von ihm signiert, für den Fingerabdruck in Kraft, mit der Bindung an seinen AK. Eine ältere
für einen früheren Schlüssel, eine, die der Server erfunden hat, oder keine ersetzt er
(`PUT /api/account/recovery-deposit`; der Server prüft die Signatur mit dem Ed25519-Schlüssel des
Kontos und den Fingerabdruck des Schlüssels, den er hält). Die Extension hinterlegt nicht; das macht
die Web-App beim nächsten Entsperren. Erneuert ein Konto seine Schlüssel (P-12), löscht der Server
die alte Hinterlegung, und das Gerät hinterlegt AK′ gleich danach neu.

**Wiederherstellen.** Das neue Gerät des Mitarbeiters („Alles verloren? Über die Firma
wiederherstellen“) startet eine Kopplung wie in P-04 und zeigt den QR-Code mit Kopplungs-ID,
Fingerabdruck des Einmal-Schlüssels und dem Kopplungs-Geheimnis `r`. Der Inhaber öffnet den Link auf
„Gerät hinzufügen“ und wählt unter „Gerät für“ das Mitglied. Sein Client

1. nimmt den Einmal-Schlüssel nur mit dem Fingerabdruck aus dem QR-Code und verlangt wie in P-04
   die Zustimmung des Inhabers, bevor er den Recovery-Schlüssel auch nur lädt: den Gerätecode vom
   Gerät des Mitglieds und die Passphrase des Inhabers; der Satz im Dialog nennt, dass das andere Gerät das ganze Konto des Mitglieds bekommt
   und bei ihm liegen muss. Geprüft wird die Passphrase gegen das Stammkonto: Ist die Firma eine
   weitere des Kontos ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)), hat
   ihr Konto eine Passphrase, die das Gerät erzeugt hat und die der Inhaber nie sieht,
2. öffnet seinen Recovery-Schlüssel (nur mit dem Fingerabdruck der gültigen Richtlinie),
3. lädt Hinterlegung, versiegelten Schlüsselblock und Kontozustand des Mitglieds
   (`GET /api/members/:id/recovery`, nur für Inhaber) und prüft: Die Signatur stammt vom
   zertifizierten Bündel des Mitglieds und nennt Firma, Konto und den Fingerabdruck in Kraft, AK passt
   zur Bindung, AK öffnet den Schlüsselblock, dessen Schlüssel dem Zertifikat und dessen
   Wurzel-Fingerabdruck dem eigenen gleichen, und AK öffnet den Kontozustand unter dem gelieferten
   Zähler (`approveRecovery`),
4. verpackt AK, Konto-ID und den Hash des versiegelten Kontozustands an den Einmal-Schlüssel
   (F-02, Zweck `recovery-device`, Kontext `r`; ohne Secret Key, den der Inhaber nie kannte) und
   antwortet (`PUT /api/pairings/:id` mit `accountId`; der Server nimmt das nur von einem Inhaber,
   für ein Mitglied seiner Firma mit Hinterlegung und nur in der Größe eines Recovery-Pakets).

Der Server behält das Paket und nennt dem neuen Gerät bis zur Bestätigung nur den Vergleichscode
aus P-04; beide Geräte zeigen ihn. Die Firmen-Recovery hatte dieselbe Lücke wie P-04 (Issue #175):
Wer eine Kopplung anmeldete und ihren Link einem Inhaber schickte, bekam den AK des Mitglieds,
das der Inhaber auswählte, schon nach „Verbinden“ (Angriffstests in
`apps/server/src/adversary/pairing-attacks.test.ts` und `apps/web/src/recovery/recovery.test.ts`).
Erst nach „Code stimmt“ auf beiden signiert der Inhaber das Ereignis `recovery` ins Audit-Log (P-20, Gegenstand Konto-ID und Kopplungs-ID) und
bestätigt; nur wer geantwortet hat, kann bestätigen, nur solange er Inhaber ist und erst, wenn sein
Ereignis `recovery` für genau diese Kopplung im Log steht (sonst lehnt der Server ab; eine
Wiederherstellung ohne Spur im Audit-Log gibt es so nicht). Die nächste Abfrage gibt dem neuen Gerät
das Paket und eine Sitzung für das Mitglied. Das neue Gerät öffnet nur ein Paket, das an `r`
gebunden ist – ein AK, den der Server selbst an den Einmal-Schlüssel verpackt, scheitert. Dann prüft es: Konto-ID und
Hash des Kontozustands passen zu dem, was der Server liefert, AK öffnet Schlüsselblock und
Kontozustand, und der Wurzelschlüssel der Firma hat den Fingerabdruck aus dem Schlüsselblock und hat
genau dessen Schlüssel für dieses Konto zertifiziert (`checkRecovered`). Danach wählt der
Mitarbeiter eine neue Passphrase; das Gerät erzeugt einen neuen Secret Key und einen neuen Recovery
Key und ersetzt die Entsperr-Wege wie in P-12 (`PUT /api/account/unlock`), bewiesen mit dem
Ed25519-Schlüssel des Kontos aus dem Schlüsselblock (Zweck `unlock-renewal-account`), da weder
Passphrase noch Recovery Key da sind. Das neue Recovery-Kit wird gezeigt. AK bleibt derselbe; der
Inhaber kannte ihn ohnehin (das ist der Sinn der Hinterlegung).

**Neuer Schlüssel, wenn ein Inhaber geht.** Er hatte den privaten Recovery-Schlüssel und damit jeden
hinterlegten AK. Entfernt ein Inhaber einen anderen Inhaber aus der Firma oder nimmt ihm die Rolle,
erzeugt sein Client sofort einen neuen Schlüssel und eine neue Richtlinie (auch von Hand: „Neuen
Recovery-Schlüssel anlegen“); der Server löscht alle Pakete und Hinterlegungen des alten, und jedes
Konto hinterlegt beim nächsten Öffnen neu. Wer die alten kopiert hat, öffnet mit ihnen nur die
alten AK, die aber gültig bleiben: Für ein Konto, dessen AK der Gehende öffnen konnte, gilt dasselbe
wie für ein Kit in fremden Händen (P-12, K-307 Teil e), wenn der Inhaber nicht ehrlich ging. Den
Wurzelschlüssel, den er ebenfalls hatte, ersetzt derselbe Client vorher (P-07, K-307 Teil f).

Umgesetzt in `packages/crypto/src/company-recovery.ts` (F-08), `packages/core/src/membership/recovery-key.ts`,
`recovery-deposit.ts` und `recovery-wire.ts`, `packages/core/src/account/pairing.ts` (Recovery-Paket),
`apps/server/src/account/company-recovery.ts`, `apps/server/src/auth/pairings.ts`,
`packages/client/src/policy/recovery.ts` und in der Web-App in `apps/web/src/recovery/`,
`apps/web/src/policy/recovery-section.tsx` und `apps/web/src/account/recover-company-page.tsx`.

Restrisiko: Wer einmal Inhaber war, kann die AK, die er damals öffnen konnte, behalten. Das neue
Gerät hat beim Wiederherstellen nichts Eigenes, gegen das es prüfen könnte: Es vertraut dem
Vergleichscode und dem Inhaber, dem es den QR-Code zeigt. Einen Server, der die Hinterlegung
löscht oder verweigert, erkennt der Client und hinterlegt neu, kann ihn aber nicht zwingen, sie zu
behalten.

Weitere Restrisiken (Review von K-307 Teil c):

- **Wurzelschlüssel schlägt Inhaber-Rolle:** Den Wurzelschlüssel, der die Richtlinie signiert,
  halten auch Admins. Ein Admin kann zusammen mit einem bösartigen Server eine Richtlinie
  signieren, die seinen eigenen Recovery-Schlüssel nennt, und so alle AK einsammeln. Seit K-307
  Teil f verliert er diese Macht, sobald er geht oder zum Mitarbeiter wird: Der Client des
  Inhabers ersetzt dann den Wurzelschlüssel, und eine Richtlinie des alten nimmt kein Client mehr,
  der den Wechsel bestätigt hat (P-07). Solange er Admin ist, setzt die Grenze zwischen Inhaber
  und Admin nur der Server durch.
- **Ältere Richtlinie für neue Mitglieder:** Ein Konto, das noch keine Richtlinie gesehen hat,
  nimmt jede ältere an, die der Wurzelschlüssel signiert hat, den es gemerkt hat. Nach einem
  Wechsel des Wurzelschlüssels gilt das nur noch unter dem neuen; eine Richtlinie des alten, den
  ein gegangener Inhaber oder Admin noch hat, nimmt kein Client, der den Wechsel bestätigt hat.
- **Erneuerung wiederholbar:** Eine Erneuerung, die mit dem eigenen Ed25519-Schlüssel des Kontos
  signiert ist, ist nicht an den aktuellen Stand der Entsperrwege gebunden; wer eine Sitzung und
  die mitgeschnittene Anfrage hat, kann sie wiederholen.

**Wehrt ab:** E-01, E-02, E-10.

### P-14 Notfallzugriff

Eine Person des Vertrauens kommt nach einer Wartezeit an die Einträge des Gebenden, wenn ihm etwas
zustößt. Vorbild ist der „Emergency Access“ von Bitwarden (eine Vertrauensperson, eine Wartezeit, in
der der Gebende widersprechen kann, „View“ oder „Takeover“) und das Notfall-Kit von 1Password; die
Verpackung ist F-02 (X-Wing als KEM wie im Basismodus von RFC 9180, an den Empfänger gebunden).
Anders als bei Bitwarden kann der Server keinen eigenen Schlüssel unterschieben: Jeder Schlüssel
muss zu einer Bindung passen, die der Gebende signiert hat (F-09), bei Tresor-Schlüsseln zusätzlich
zu der im Log des Tresors.

**Geben.** Der Gebende wählt unter **Einstellungen → Notfallzugriff** eine Person, deren Bündel der
gemerkte Wurzelschlüssel zertifiziert hat (E-05), einen Umfang und eine Wartezeit von einem bis 30
Tagen:

- **Ansehen**: ausgewählte Tresore. Sein Client verpackt den aktuellen VKₑ jedes Tresors an die
  Person (F-09, Zweck `emergency`).
- **Vollzugriff**: das ganze Konto. Sein Client verpackt AK an die Person (Zweck
  `emergency-account`); mit AK öffnet sie den Schlüsselblock und damit jeden Tresor, in dem der
  Gebende Mitglied ist, auch den persönlichen.

Er signiert die Freigabe (F-09) über Firma, beide Konten, den Fingerabdruck des Bündels der Person,
Umfang, Wartezeit, Zeit und die Bindungen der Schlüssel. `PUT /api/emergency/:person` nimmt sie nur
vom Gebenden, für ein anderes Mitglied derselben Firma, mit einer gültigen Signatur seines
Ed25519-Schlüssels, für das Bündel, das der Server für die Person hält, mit einem Paket für genau
jeden genannten Tresor, in dem der Gebende gerade Mitglied ist, und nur mit einer neueren Zeit als
die Freigabe, die er schon hält (je Paar gibt es eine). Die Pakete legt der Server getrennt ab;
`GET /api/emergency` zeigt beiden Seiten die Freigabe ohne sie.

**Anfragen, widersprechen, früher freigeben.** Die Person fragt mit einer Anfrage an, die sie mit
ihrer eigenen Uhrzeit signiert (Zweck `emergency-request`); der Server nimmt sie nur, wenn die Zeit
höchstens fünf Minuten von seiner abweicht, und startet die Wartezeit. Er zeigt die Anfrage dem
Gebenden: auf der Seite und als Hinweis über jeder Seite der App, solange sie läuft (geladen beim
Öffnen, mit der Seite und alle fünf Minuten). Bis zum Ende der Wartezeit kann der Gebende
**widersprechen** (Zweck `emergency-objection`) oder **jetzt freigeben** (Zweck
`emergency-approval`), beides signiert und an die Zeit der Anfrage gebunden. Jede Aussage nennt
genau die Freigabe, um die es geht (F-09); der Server nimmt nur Aussagen, die die gespeicherte
Freigabe nennen. Ein Widerspruch sperrt diese Anfrage für immer; eine neue Anfrage beginnt eine neue
Wartezeit. Speichert der Gebende eine neue Freigabe (neue Bedingungen oder eine Erneuerung), endet
eine laufende Anfrage samt Widerspruch und früherer Freigabe: Sie nennen die alte Freigabe und
gelten für die neue nicht, auch nicht noch einmal eingereicht; die Person fragt neu an.
**Zurückziehen** löscht die Freigabe; die signierte Rücknahme (Zweck `emergency-revocation`, an die
Zeit der Freigabe gebunden) bleibt für die Person sichtbar.

**Herausgeben.** `GET /api/emergency/:geber/release` gibt die Pakete erst heraus, wenn eine Anfrage
läuft, ihr nicht widersprochen wurde und die Wartezeit nach der Uhr des Servers vorbei ist oder der
Gebende früher freigegeben hat; beim Vollzugriff dazu den versiegelten Schlüsselblock des Gebenden.
`GET /api/emergency/:geber/vaults` gibt danach die genannten Tresore (beim Vollzugriff alle, mit
seinen verpackten Schlüsseln), beide nur, solange der Gebende in ihnen Mitglied ist, mit Log, Namen
und der neuesten Version jedes Eintrags.

**Prüfen.** Der Client der Person nimmt eine Freigabe nur (`checkGrant`), wenn sie an ihr Konto und
genau ihr Bündel geht, ein vom gemerkten Wurzelschlüssel zertifiziertes Mitglied derselben Firma
sie signiert hat und sie nicht älter ist als die neueste Freigabe dieses Gebenden, die sie gesehen
hat, und nicht genau diese nach einer Rücknahme. Was sie gesehen hat, merkt sie sich im
Kontozustand (`emergency`: je Gebendem die Zeit der neuesten Freigabe, ob sie zurückgenommen ist,
und die neueste Anfrage, der widersprochen wurde). Die herausgegebenen Pakete nutzt sie nur
(`checkRelease`), wenn die Anfrage ihre eigene ist und genau die geprüfte Freigabe nennt, ihr nach
dem, was sie gesehen hat, nicht widersprochen wurde und die Wartezeit nach ihrer eigenen Uhr vorbei
ist oder eine signierte Freigabe des Gebenden für genau diese Anfrage und diese Freigabe vorliegt. Dann prüft sie jedes Log mit `verifyLog`
und nimmt einen Tresor-Schlüssel nur, wenn er zur Bindung der Freigabe passt und das Log dieselbe
Bindung für die Epoche signiert hat (`openEmergencyVault`; so gibt der Gebende nur Schlüssel
weiter, die er wirklich hat), AK nur, wenn er den Schlüsselblock des Gebenden öffnet, dessen
Schlüssel dem Zertifikat und dessen Wurzel-Fingerabdruck dem eigenen gleichen
(`openEmergencyAccount`, wie P-13 eine Hinterlegung prüft). Die Einträge zeigt sie nur zum Lesen;
jede Öffnung signiert sie als Ereignis `emergency-access` ins Audit-Log.

**Nach einem Schlüsselwechsel** (P-11) erneuert der Client des Gebenden nach jedem Laden der Tresore
jede Ansehen-Freigabe, die einen älteren VKₑ trägt, mit den aktuellen Schlüsseln und denselben
Bedingungen (`renewGrants`). Wie jede neue Freigabe beendet das eine laufende Anfrage: Der
Gebende ist offenbar da und kann eine neue Anfrage sofort freigeben. Bis dahin öffnet der
Notfallzugriff nur, was vor dem Wechsel geschrieben wurde. Verlässt der Gebende oder die Person die
Firma, löscht der Server Freigabe und Rücknahme, ebenso, wenn einer von beiden seine Schlüssel
erneuert ([P-12](#p-12-recovery-kit)): Die Pakete sind an das alte Bündel verpackt oder tragen den
alten AK, die Signatur den alten Schlüssel. Der Gebende gibt den Zugriff neu.

**Audit-Log** (P-20): Der Server schreibt `emergency-granted`, `emergency-revoked`,
`emergency-requested`, `emergency-objected` und `emergency-released` (bei früherer Freigabe mit dem
Gebenden als Handelndem, sonst beim ersten Abholen nach der Wartezeit); die Person signiert
`emergency-access` selbst.

Umgesetzt in `packages/crypto/src/emergency.ts` (F-09), `packages/core/src/membership/emergency.ts`,
`emergency-open.ts` und `emergency-wire.ts`, `packages/core/src/account/emergency-seen.ts`,
`apps/server/src/account/emergency.ts`, `emergency-store.ts` und `emergency-vaults.ts`,
`packages/client/src/emergency/` und in der Web-App in `apps/web/src/emergency/`.

Restrisiken:

- **Die Wartezeit setzt der Server durch.** Ein bösartiger Server kann sie verkürzen oder einen
  Widerspruch verschweigen, den die Person noch nicht gesehen hat, aber nur zugunsten der Person,
  die der Gebende selbst gewählt hat: E-04 ist damit auf die Wartezeit begrenzt, nie auf eine fremde
  Person. Ein ehrlicher Client der Person zählt die Wartezeit nach seiner eigenen Uhr ab der Zeit,
  die er selbst signiert hat; eine Person, die mit dem Server zusammenarbeitet, umgeht das.
- **Eine Rücknahme, die die Person nie gesehen hat,** kann der Server verschweigen und die alte
  Freigabe weiter herausgeben. Wer sicher gehen will, wechselt nach der Rücknahme die Schlüssel der
  Tresore (P-11): Der alte VKₑ öffnet dann nichts Neues mehr. Beim Vollzugriff hilft das nicht
  gegen eine Person, die AK schon hat; dafür ist der Wechsel von AK da (P-12, Teil e).
- **Vollzugriff gibt AK heraus.** Wer AK hat, kann im Namen des Gebenden signieren; der Server lässt
  die Person nur lesen, aber nach der Freigabe ist das ein Versprechen, keine Grenze. Darum steht der
  Vollzugriff in der Oberfläche als „das ganze Konto“ da.

**Wehrt ab:** E-04, E-05, E-16.

### P-15 Was der Server sieht

| Sieht der Server | Sieht er nicht |
| --- | --- |
| Konten, Firmen, Geräte, Sitzungen, Anmeldezeiten, IP-Adressen | Passphrase, Secret Key, PRF-Ausgabe, AK, private Schlüssel |
| Tresor-IDs, Mitglieder, Rollen (im signierten Log) | Tresor-Namen und -Beschreibungen (verschlüsselt mit VKₑ) |
| Eintrags-IDs, Versionen, Größen, Zeitpunkte, Autor; dass ein Eintrag endgültig gelöscht wurde (Grabstein, [P-09](#p-09-eintrage-speichern-und-lesen)) | Titel, URLs, Benutzernamen, Passwörter, TOTP, Notizen, Tags, Favoriten; ob ein Eintrag im Papierkorb liegt |
| öffentliche Schlüssel, Zertifikate mit den Namen der Mitglieder, Firmen-Richtlinie mit dem Namen der Firma, Fingerabdrücke | Recovery Key, Einladungsgeheimnis, Schlüssel von Einmal-Links |
| Audit-Ereignisse (wer, was, wann) | Inhalte der Ereignisse, die Einträge betreffen |
| mit OpenID Connect: Issuer, `sub` und Name der Person beim Anmeldedienst ([P-25](#p-25-anmeldung-uber-openid-connect)) | Token des Anmeldedienstes (nicht gespeichert); einen Schlüssel gibt der Anmeldedienst nie |
| Mitteilungen: Art, IDs, Zeit, gelesen; Push-Adressen der Geräte ([P-24](#p-24-mitteilungen-und-web-push)) | Namen von Tresoren und Einträgen in Mitteilungen; einen Inhalt in Pushes gibt es nicht |
| mehrere Firmen in einem Konto: je Firma ein eigenes Konto; dass sie einer Person gehören, nur aus Geräte-ID, Adresse und Zeit ([P-27](#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten)) | die Zugänge zu den weiteren Konten (versiegelt im Kontozustand des Stammkontos), die Namen, die die Person den weiteren Firmen gibt |
| nach dem Löschen eines Kontos: Konto-ID, Firma, Rolle, Austrittszeit, öffentliche Schlüssel und Zertifikate, Audit-Ereignisse mit der Konto-ID ([P-28](#p-28-konto-loschen-und-daten-herunterladen)) | alles andere des Kontos: gelöscht |
| nur bei eingeschalteter Datenleck-Prüfung: die ersten 5 Hex-Zeichen von SHA-1 je Passwort, von welchem Konto ([P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung)) | Passwörter, ihre vollen Hashes, Treffer; die Wahl selbst steht versiegelt im Kontozustand (er sieht nur, ob Anfragen kommen) |

Ein Server kann viele Firmen tragen (Projektplan, Entscheidungen). Sie sind dort strikt getrennt:
Jede Route unter `/api` liest nur über den Bereich der Firma, zu der die Sitzung gehört
(`apps/server/src/tenancy/`), und ein Test je Endpunkt prüft, dass keiner Daten einer anderen Firma
liefert. Die Trennung schützt vor Fehlern und neugierigen Mitarbeitern anderer Firmen; gegen einen
bösartigen Server schützt, wie überall, erst die Prüfung im Client.

Die Größe der Geheimtexte verrät die ungefähre Länge eines Eintrags; Inhalte werden vor dem
Verschlüsseln auf ein Vielfaches von 256 Byte aufgefüllt.

**Wehrt ab:** E-14, E-24.

### P-16 Ausgelieferter Code

- **PWA**: Jede Version hat ein Release-Manifest (Datei → SHA-256), signiert mit dem
  Release-Schlüssel (Ed25519, F-03, Zweck `release`). Der Service Worker kennt den öffentlichen
  Schlüssel seit der Installation und aktiviert ein Update erst, wenn Signatur und alle Hashes
  stimmen. Der Loop signiert mit einem Test-Schlüssel; der echte kommt zur Veröffentlichung.
  Der Build ist reproduzierbar: Jeder kann einen Commit nachbauen und die Hashes mit dem
  veröffentlichten Release-Manifest vergleichen (K-408). Einzelheiten unten.
- **Extension**: Klartext-Oberfläche in der Extension, reproduzierbarer Build je Browser (K-408,
  „Nachbauen und vergleichen“ unten), Prüfung der Web-App durch die Extension.
- **Abhängigkeiten**: etwa sechs Laufzeitpakete auf einer Liste mit Begründung (K-102), exakt
  gepinnt, keine Install-Skripte.

#### Signierte Releases der PWA

Der Build (`apps/web`, `bun run build`) legt neben die Dateien mit Hash im Namen drei Dateien mit
festem Namen:

```text
release.json  = { format: 1, version, sequence, files: { "/pfad": sha256-hex, … } }
release.sig   = hex(sign(release-sk, "release", Bytes von release.json))       F-03
sw.js         = der Service Worker, der öffentliche Release-Schlüssel eingebaut
```

- `files` nennt jede Datei des Builds außer diesen dreien, auch `index.html`, das Web-App-Manifest
  und die Icons. `version` sind die ersten 16 Hex-Zeichen des SHA-256 über die Liste der Hashes,
  derselbe Inhalt ergibt also dieselbe Version. `sequence` ist `SOURCE_DATE_EPOCH`, sonst folgt
  sie der Commit-Zeit entlang der Geschichte (`git log --first-parent --reverse --format=%ct`):
  Jeder Commit bekommt seine Commit-Zeit, aber mindestens eins mehr als der Commit davor;
  außerhalb eines Git-Checkouts die Bauzeit, jeweils in Sekunden. Die Commit-Zeit allein kann von
  einem Commit zum nächsten stehen bleiben oder zurückgehen (zwei Commits in einer Sekunde, eine
  nachgehende Uhr, ein später übernommener älterer Commit); dann nähme der Service Worker das neue
  Release nie, und einer, der frisch auf dem neuen installiert wurde, nähme das alte als Update.
  So wächst die Zahl mit jedem Commit auf `main`, und derselbe Commit ergibt in einem vollständigen
  Klon dieselbe Zahl (siehe „Nachbauen“ unten).
- Signiert werden genau die Bytes von `release.json`; der Service Worker prüft die Signatur, bevor
  er die Datei überhaupt liest.
- `sw.js` baut Bun außerhalb von Vite und ohne Hash im Namen. Es bleibt Byte für Byte gleich,
  solange sich sein Code und der Schlüssel nicht ändern; der Browser tauscht es dann nie aus, und
  jede neue Version der App kommt über die Prüfung unten.

Ablauf:

1. **Installation**: Der Service Worker holt `release.json` und `release.sig` am HTTP-Cache vorbei,
   prüft die Signatur, holt jede genannte Datei und prüft ihren Hash. Erst dann legt er die
   geprüften Bytes in einen Cache, der nach der Version heißt. Schlägt etwas fehl, scheitert die
   Installation, und aus dem Service Worker kommt nichts. Er merkt sich die höchste `sequence`, die
   er je geprüft hat; ein neuer `sw.js` installiert kein älteres Release als dieses, so lässt sich
   auch über einen Wechsel des Service Workers kein altes Release zurückspielen.
2. **Ausliefern**: Jede Navigation bekommt `index.html` der aktuellen geprüften Version, jede andere
   Datei kommt aus den geprüften Caches: erst der aktuellen Version, dann der davor, dann aus jedem
   geprüften Cache, der noch da ist. Solange eine Version gilt, geht nichts davon ans Netz: Was
   kein geprüfter Cache hat, beantwortet der Service Worker mit einem Fehler (404, bei einer
   Navigation 503). Ein Tab, der mehrere Versionen zurückliegt, bekommt dann einen Fehler statt
   ungeprüftem Code und muss neu laden.
3. **Pfade des Servers**: Anfragen der App an `/api` und `/auth` gehen unverändert an den Server.
   Eine Navigation dorthin, etwa über einen Link in einer Mail, und jede Navigation, die kein GET
   ist, etwa ein Formular, das eine fremde Seite abschickt, liefe sonst als Dokument des Servers
   ungeprüft unter der Herkunft der App, mit Zugriff auf ihren Speicher und ihre Caches.
   Der Service Worker gibt deshalb Weiterleitungen unverändert weiter, wie Anmeldeabläufe über
   `/auth` sie brauchen, und jede andere Antwort nur als Text in einer Sandbox
   (`Content-Type: text/plain`, `Content-Security-Policy: sandbox`, `nosniff`). Ein künftiger
   Anmeldeablauf über OpenID Connect muss darum mit einer Weiterleitung in die App enden, nicht mit
   einer eigenen Seite.
4. **Update**: Die Seite bittet beim Laden, wenn sie wieder sichtbar wird, und stündlich um eine
   Prüfung; der Service Worker prüft eins nach dem anderen. Nur ein Release mit höherer `sequence`
   als die höchste je geprüfte zählt; ein altes, korrekt signiertes Release kann der Server so nicht
   zurückspielen. Der Service Worker prüft Signatur und alle Hashes, legt die Dateien in einen neuen
   Cache und meldet dann „Neue Version bereit“. Aktiv wird die Version erst bei der nächsten
   Navigation, nie unter einer laufenden Seite; die Version davor bleibt für offene Tabs, ältere
   Caches löscht er. Schlägt eine Prüfung fehl, bleibt alles, wie es war, und nichts wird als
   bereit gemeldet.
5. **Gleichzeitig**: Der Zustand (aktuelle, bereite und vorige Version, höchste `sequence`) liegt
   im Speicher des Service Workers und dahinter im Cache Storage. Jede Änderung gilt sofort und
   ganz für den Zustand, wie er dann ist; eine Prüfung, die lange auf den Server wartet, macht eine
   Navigation in der Zwischenzeit also nicht rückgängig. Einen Cache, den eine Prüfung gerade füllt,
   löscht kein Aufräumen, bevor der Zustand ihn nennt.

Schlüssel: Ohne `KENNWORT_RELEASE_KEY` (Ed25519-Seed, hex) signiert der Build mit dem Test-Schlüssel
des Loops, dessen Seed öffentlich im Repository steht, und sagt das. Der Service Worker vertraut
`KENNWORT_RELEASE_PUBLIC_KEY`, sonst der öffentlichen Hälfte des signierenden Schlüssels. Den echten
Release-Schlüssel erzeugt und verwahrt ein Mensch zur Veröffentlichung.

Restrisiko:

- Die erste Installation: Was der Server beim ersten Besuch ausliefert, auch `sw.js` mit seinem
  Schlüssel, nimmt der Browser ungeprüft. Dasselbe gilt, wenn der Browser den Speicher der Seite
  räumt; dann ist auch die höchste `sequence` vergessen.
- Ein geänderter `sw.js`: Der Browser vergleicht `sw.js` bei jeder Navigation mit dem Server und
  installiert eine andere Fassung ohne Rückfrage. Ein Service Worker kann seinen eigenen Austausch
  nicht verhindern; ein Server, der einen eigenen `sw.js` ausliefert, umgeht also die Prüfung. Die
  Prüfung schützt gegen veränderte Dateien der App, nicht gegen einen Server, der gezielt den
  Service Worker ersetzt. Dagegen soll die Extension helfen, die die Web-App prüft (oben).
- Dokumente, die eine fremde Seite einbettet: Ein `<object>` oder `<embed>` auf eine Adresse des
  Servers ist eine Anfrage der fremden Seite, die der Service Worker von Kennwort nie sieht. Ein
  HTML-Dokument, das der Server darauf antwortet, liefe unter der Herkunft der App; verhindern
  können das nur Kopfzeilen des Servers, dem Kennwort nicht vertraut. Ein ehrlicher Server sendet
  sie (`frame-ancestors 'none'`, `X-Frame-Options`, `Cross-Origin-Resource-Policy`, die Sandbox für
  seine eigenen Antworten, siehe „CSP und Sicherheits-Kopfzeilen“).
- Die PWA am Handy ohne Extension.

#### CSP und Sicherheits-Kopfzeilen

Die Web-App läuft unter einer strengen Content Security Policy. Sie hilft nicht gegen einen
bösartigen Server (der schickt die Kopfzeilen selbst und könnte sie weglassen), sondern gegen alles,
was über einen ehrlichen Server unter die Herkunft der App gerät: eingeschleustes HTML in einem
Eintrag, einem Import oder einem Namen, eine fremde Seite, die die App in einen Frame lädt, ein
Link mit Geheimnis im Fragment, dessen Adresse als Referrer abfließt. Eine Tabelle in
`packages/core/src/headers/security-headers.ts` legt die Kopfzeilen fest; Server und Service Worker
nehmen beide sie, sodass sie nicht auseinanderlaufen.

Wer sie setzt:

- **Der Server**, wenn er die gebaute Web-App selbst ausliefert (`KENNWORT_WEB_ROOT=<Pfad zu
  apps/web/dist>`): jede Datei des Builds und jede Seite der App (jeder Pfad ohne Dateiendung, etwa
  `/entries/…` oder `/s/<id>`, bekommt `index.html`) mit den Kopfzeilen der App. Seine eigenen
  Antworten (`/api`, `/auth`, `/health`, auch Fehler und Weiterleitungen) bekommen dieselben
  Kopfzeilen, aber die Policy `default-src 'none'; frame-ancestors 'none'; sandbox`: Als Seite
  geöffnet, läuft darin nichts. `/assets/…` (Name nach Inhalt) darf ein Jahr im Cache bleiben, alles
  andere, auch `sw.js`, `release.json` und `release.sig`, nur mit `no-cache`.
- **Der Service Worker** setzt die Kopfzeilen der App auf jede Antwort aus seinen geprüften Caches.
  Er legt dort nur die geprüften Bytes ab, nie die Antworten des Netzes mit ihren Kopfzeilen; ohne
  das liefe jede Seite nach der Installation ohne Policy. Die Kopfzeilen sind damit Teil von
  `sw.js`, nicht des Release-Manifests: `release.json` nennt die Dateien des Builds, keine
  Kopfzeilen. HSTS setzt er nicht, das nehmen Browser nur aus dem Netz.

Die Policy der App, jede Direktive mit ihrem Grund:

| Direktive | Grund |
| --- | --- |
| `default-src 'none'` | alles verboten, was unten nicht steht: Frames, Medien-Adressen, Plugins, Prefetch |
| `script-src 'self'` | nur die gebauten Skripte; kein Inline-Skript, kein `eval`, kein `'wasm-unsafe-eval'`, weil Argon2id aus `@noble/hashes` reines JavaScript ist und nichts sonst WASM braucht. Zod würde beim Anlegen eines Schemas `new Function` ausprobieren; die Web-App schaltet das vor jedem Schema ab (`jitless`), sonst meldete jeder Versuch einen Verstoß |
| `style-src 'self'` | nur die gebaute CSS-Datei von Tailwind. Kein `'unsafe-inline'`: Solid setzt `style`-Werte (Anker der Popover und Menüs) über das CSSOM (`style.setProperty`), das `style-src` nicht regelt, und die Templates enthalten keine `style`-Attribute |
| `img-src 'self'` | Icons und Manifest-Bilder; QR-Codes sind SVG-Elemente, gelesene QR-Bilder gehen über `createImageBitmap`, also weder `data:` noch `blob:` |
| `font-src 'self'` | Geist und Geist Mono liegen im Build (`@fontsource-variable`), nichts von Google Fonts |
| `connect-src 'self'` | nur der eigene Server (`/api`, `/auth`, Live-Sync, `release.json`) |
| `manifest-src 'self'`, `worker-src 'self'` | das Web-App-Manifest und `sw.js` |
| `object-src 'none'`, `base-uri 'none'` | kein Plugin, kein eingeschleustes `<base>`, das relative Adressen umlenkt |
| `form-action 'self'` | ein eingeschleustes Formular schickt nichts an eine fremde Adresse |
| `frame-ancestors 'none'` | keine fremde Seite legt die App in einen Frame (Clickjacking) |
| `upgrade-insecure-requests` | nur hinter https (`KENNWORT_PUBLIC_URL` mit `https://`, im Service Worker eine https-Herkunft); über http auf `localhost` (Entwicklung, E2E) bräche es jede Anfrage |

Die Kamera des QR-Scanners (K-306) braucht keine Direktive: Ihr Bild kommt über `srcObject`, keine
Adresse. Speichern (Recovery-Kit, Export) geht über einen `blob:`-Link mit `download`, den die
Policy nicht regelt.

Nicht in der Policy: `require-trusted-types-for 'script'`. Solid baut jedes Template über
`innerHTML` eines `<template>`, und die Registrierung des Service Workers übergibt eine Zeichenkette;
unter Trusted Types rendert die App nichts (ausprobiert mit `e2e/csp.spec.ts`). Eine Default-Policy,
die jede Zeichenkette durchlässt, schützte nur zum Schein.

Die übrigen Kopfzeilen, auf jeder Antwort:

| Kopfzeile | Wert und Grund |
| --- | --- |
| `X-Content-Type-Options` | `nosniff`: der Browser nimmt den Typ, den der Server nennt; er nennt ihn für jede Datei ausdrücklich |
| `Referrer-Policy` | `no-referrer`: keine Adresse der App geht an eine andere Seite, auch nicht `/s/<id>` (P-18) |
| `Cross-Origin-Opener-Policy` | `same-origin`: ein Fenster, das die App öffnet oder das sie öffnet, bekommt keinen Griff auf sie |
| `Cross-Origin-Resource-Policy` | `same-origin`: fremde Seiten binden keine Datei der App und keine Antwort des Servers ein; die Extension ruft die API mit CORS, das davon nicht betroffen ist |
| `X-Frame-Options` | `DENY`, für Browser ohne `frame-ancestors` |
| `Permissions-Policy` | alles verboten außer `camera=(self)` für den QR-Scanner, `clipboard-write=(self)` zum Kopieren und zum Leeren der Zwischenablage (`clipboard-read` bleibt verboten, die Web-App leert ohne zu lesen und nur in einer Nutzergeste), `autoplay=(self)` für das stumme Kamerabild, das erst nach der Freigabe der Kamera startet, oft lange nach dem Klick, und `publickey-credentials-get=(self)` und `-create=(self)` für das Entsperren mit Passkey (K-707); ein Frame anderer Herkunft bekommt kein WebAuthn |
| `Strict-Transport-Security` | `max-age=31536000`, nur wenn `KENNWORT_PUBLIC_URL` mit `https://` beginnt; ohne `includeSubDomains`, weil andere Hosts unter der Domain des Betreibers vielleicht kein https haben |

Antworten des Servers, die der Service Worker bei einer Navigation weitergibt (`/api`, `/auth`,
siehe Ablauf oben), macht er weiter zu Text mit `Content-Security-Policy: sandbox`. Anhänge gibt es
noch nicht; zeigt die App sie einmal an, dann ebenso in einer Sandbox mit opaker Herkunft.

**Für Betreiber.** Am einfachsten liefert der Server die Web-App selbst aus
(`KENNWORT_WEB_ROOT`), und der Reverse Proxy reicht alles unverändert an ihn durch, etwa mit Caddy:

```text
kennwort.example.de {
  reverse_proxy localhost:8100
}
```

Caddy holt das Zertifikat, der Server setzt mit `KENNWORT_PUBLIC_URL=https://kennwort.example.de`
und `KENNWORT_BEHIND_PROXY=true` HSTS und `upgrade-insecure-requests` selbst. Der Proxy soll die
Kopfzeilen nicht ein zweites Mal setzen: Zwei CSP-Kopfzeilen gelten beide, und zwei
`Strict-Transport-Security` sind ein Fehler. Wer `includeSubDomains` oder `preload` will, ersetzt
HSTS im Proxy (`header Strict-Transport-Security "max-age=31536000; includeSubDomains"`). Liefert
der Proxy die Web-App selbst aus statt des Servers, muss er genau die Kopfzeilen der Tabelle oben
senden; die Installation (K-703) bringt dafür eine fertige Konfiguration mit
(`docker/Caddyfile.static`, ein Test vergleicht jeden Wert mit der Tabelle im Code; die
Standard-Konfiguration `docker/Caddyfile` reicht nur durch und setzt keine Kopfzeile, siehe
[Installation](installation.md)). Der Entwicklungsserver
von Vite (Port 5175) sendet keine Policy, weil er Skripte und Styles inline nachlädt; die E2E-Tests
laufen gegen den Server mit dem Build und damit unter der Policy.

Geprüft wird das in CI: Ein Server-Test prüft jede Kopfzeile auf `/`, einem tiefen Pfad, `/s/<id>`,
den Dateien des Builds und den Antworten des Servers (`apps/server/src/web/web.test.ts`), ein
Vitest prüft die Antworten des Service Workers, und `e2e/csp.spec.ts` (desktop und `@phone`) legt
eine Firma an, schreibt einen Eintrag, entsperrt neu und öffnet einen Einmal-Link, ohne dass ein
einziger Verstoß (`securitypolicyviolation`) oder Konsolenfehler auftritt; ein eingeschleustes
Inline-Skript läuft dabei nicht. Alle übrigen E2E-Tests laufen ebenfalls unter der Policy.

Restrisiko:

- Die Policy kommt vom Server und, nach der Installation, aus `sw.js`, also aus derselben Quelle wie
  der Code; gegen einen bösartigen Server hilft sie nicht (siehe oben, P-16).
- Ohne Trusted Types prüft der Browser nicht, was in `innerHTML` landet. Die App setzt nie Text des
  Benutzers als HTML (Solid schreibt Text als Textknoten); ein Fehler dort bliebe aber an
  `script-src 'self'` hängen, nicht an Trusted Types.
- Firefox und Safari kennen die `Permissions-Policy` nur zum Teil; dort gilt, was der Browser von
  sich aus erlaubt.
- Der erste Abruf über http, bevor HSTS gilt, ist ungeschützt, solange die Domain nicht in der
  Preload-Liste steht.

#### Nachbauen und vergleichen (K-408)

Der Build ist reproduzierbar: Derselbe Commit ergibt Byte für Byte dieselben Dateien, egal wann, in
welchem Ordner, in welcher Zeitzone und mit welcher Locale. Damit kann jeder ohne Vertrauen in den
Server oder in uns prüfen, ob ein signiertes Release aus dem öffentlichen Quelltext stammt:

```sh
git clone https://github.com/Speicherstadt/kennwort && cd kennwort
git checkout <Commit des Releases>
bun install --frozen-lockfile          # dieselbe Bun-Version wie in package.json, packageManager
curl -o veroeffentlicht.json https://<server>/release.json
bun run reproducible --release veroeffentlicht.json
```

`bun run reproducible` baut zweimal von einem sauberen Stand, das zweite Mal mit `TZ` und `LC_ALL`
auf anderen Werten, hasht jede Datei mit SHA-256 und bricht mit der Liste der abweichenden Dateien
ab, bei Text mit der ersten abweichenden Zeile. Mit `--release` vergleicht es danach die Web-App mit
einem veröffentlichten `release.json`: `version` und den Hash jeder Datei. `sequence` und die
Signatur bleiben dabei außen vor, weil der Nachbau mit dem Test-Schlüssel signiert. Wer die Signatur
selbst prüfen will, nimmt `release.sig` und den öffentlichen Release-Schlüssel (F-03, Zweck
`release`). `version` ist der Hash über die Zeilen `<sha256>  <pfad>` in sortierter Reihenfolge,
dasselbe Format wie die Ausgabe von `sha256sum`.

Verglichen wird alles, was `bun run build` baut:

| Ausgabe | Reproduzierbar |
| --- | --- |
| `apps/web/dist` mit `release.json`, `release.sig` und `sw.js` | ja |
| `apps/extension/dist/chrome`, `firefox`, `safari` | ja (ZIP-Dateien baut der Build keine; verpackt wird für die Stores von Hand) |
| `apps/server/dist/kennwort-server` (`bun build --compile`) | ja, bei derselben Bun-Version und Plattform; das Binary enthält die Laufzeit von Bun |

Was sonst von Build zu Build wechseln könnte, ist ausgeschlossen: Die Folgenummer kommt aus der
Geschichte des Commits statt aus der Uhr, Ed25519 signiert ohne Zufall (RFC 8032), dasselbe Manifest mit demselben
Schlüssel ergibt also dieselbe `release.sig`; `release.json` sortiert die Dateien, Vite und Bun
benennen Dateien nach ihrem Inhalt und schreiben keine absoluten Pfade und keine Bauzeit. CI baut im
`unit`-Job nach `bun run build` ein zweites Mal und vergleicht (`bun run reproducible --reuse`); ein
Build, der davon abweicht, kommt nicht auf `main`.

Restrisiko: Der Nachbau beweist, dass der Quelltext dieses Commits genau diese Dateien ergibt, nicht,
dass der Quelltext und seine Abhängigkeiten (`bun.lock`) gutartig sind; dagegen helfen die
Prüfungen unter „Abhängigkeiten“ oben und ein Audit.

**Wehrt ab:** E-22, E-17.

### P-17 Ausfüllen

- Nur nach Klick oder Enter auf einen Eintrag im Inline-Menü, nie beim Laden einer Seite und nie
  auf ein Ereignis, das ein Skript der Seite erzeugt (`isTrusted`).
- Nur bei exakt passendem Host: Die Adresse des Frames wird mit dem URL-Parser normalisiert und mit
  `tldts` gegen die Public Suffix List gelesen; sie muss genau der Host einer gespeicherten Adresse
  des Eintrags sein, ohne Eltern- oder Subdomain, und ein öffentliches Suffix (`co.uk`,
  `github.io`) ist nie eine Website. Ein für https gespeichertes Passwort geht nicht in eine Seite,
  die über http kommt. Die Adressen kommen aus dem verschlüsselten Eintrag, nicht vom Server
  (E-14). Popup, Menü und Service Worker nutzen dieselbe Funktion.
- Nie in einen Frame einer anderen Herkunft: Gefüllt wird nur der oberste Frame oder ein Frame
  derselben Herkunft wie jeder Frame über ihm. Der Service Worker liest dazu bei jeder Anfrage den
  Frame-Baum des Browsers (`webNavigation`), nicht, was eine Seite oder Nachricht behauptet, und
  prüft die Adresse des Frames im Moment des Ausfüllens. Das Passwort geht nur an das eine geprüfte
  Dokument (`frameId`, `documentId`); ein Frame, der inzwischen navigiert hat, bekommt nichts.
- Das Inline-Menü ist ein iFrame der Extension in einem eigenen Element mit geschlossenem Shadow
  Root, im Top Layer. Die Seite kann weder hineinsehen noch die Adresse des Menüs lesen. Die
  Menü-Seite ist die einzige Seite der Extension, die Websites laden dürfen, in Chrome nur unter
  einer Adresse, die jede Browser-Sitzung wechselt (`use_dynamic_url`); Firefox und Safari
  kennen das nicht (unten, „Je Browser“). Jedes Menü trägt eine
  zufällige Nonce (128 Bit), die nur das Content Script und sein Menü-Frame kennen; der Service
  Worker lässt sich von genau einem Content Script bestätigen, dass es das Menü mit dieser Nonce
  geöffnet hat, und das Content Script füllt nur für seine eigene Nonce.
- Clickjacking (DOM-basiertes Clickjacking auf Extension-Menüs, Marek Tóth, DEF CON 33, 2025): Ein
  Klick zählt nur, wenn der Browser das Menü seit 500 ms ohne Unterbrechung als sichtbar meldet
  (IntersectionObserver v2, `trackVisibility`: nicht abgedeckt, ganz im Bild) und 300 ms nach dem
  Klick noch immer. Vor dem Schreiben prüft das Content Script von der Seite aus: Menü offen im Top
  Layer und ganz im Bild, weder das Element noch ein Vorfahre durchsichtig, gefiltert, beschnitten
  oder maskiert, kein Element nach dem Menü in den Top Layer gekommen (nur dort kann etwas über
  ihm liegen, auch mit `pointer-events: none`), und der Hit-Test der Seite trifft das Menü in der
  Mitte und nahe jeder Ecke. Chromiums v2 erkennt Abdeckungen, aber keine Deckkraft, die die Seite
  setzt; die Prüfung des Content Scripts erkennt sie. Restrisiko: eine Abdeckung, die nur kürzer
  als etwa 100 ms um den Klick liegt, und Abdeckungen in einem geschlossenen Shadow Root der Seite
  mit `pointer-events: none`, die v2 erst nach seiner Verzögerung meldet. Firefox und Safari
  kennen v2 nicht; dort füllt das Menü nicht aus und sagt das.
- Nur in Felder, die die Seite zeigt: Das Menü öffnet nur auf einem sichtbaren Login-Feld, und
  gefüllt werden nur Felder, die beim Ausfüllen noch sichtbar sind, also angezeigt, nicht
  `visibility: hidden`, mit allen Deckkräften bis zur Wurzel zusammen mindestens 0,2, mindestens
  4 × 4 Pixel groß und nicht links oder oberhalb der Seite. Ein verstecktes Passwortfeld hinter
  einem sichtbaren Benutzernamen-Feld bekommt nichts; das Skript der Seite läse sonst ein Passwort,
  das der Nutzer nie hat hineingehen sehen.
- Das Menü öffnet das Konto, das das Popup entsperrt hat, verschiebt die Sperrzeit aber nie: Sonst
  hielte eine Seite die Extension offen, indem sie immer wieder ein Login-Feld fokussiert. Das
  Content Script hält keine Geheimnisse und liest keinen Speicherbereich.
- Das Popup der Extension (K-402) zeigt Einträge nach derselben Regel und kopiert nur auf Klick;
  ausfüllen kann es nicht. Die Adresse des Tabs sieht es nur über `activeTab`, also nach einem
  Klick auf das Symbol.
- Der Einmalcode (TOTP) wird behandelt wie das Passwort. Popup und Menü rechnen ihn auf dem Gerät
  aus dem Schlüssel im entschlüsselten Eintrag, mit derselben Funktion wie Web-App und CLI
  (RFC 6238); der Schlüssel verlässt diese Seiten in keiner Nachricht, nur der Code des
  Augenblicks. Ausgefüllt wird er über denselben Weg mit denselben Prüfungen wie das Passwort
  (Klick oder Enter mit `isTrusted` bei sichtbarem Menü, exakter Host am Frame-Baum im Moment des
  Ausfüllens, nie ein Frame anderer Herkunft, nur das eine Dokument, Nonce, Menü unverdeckt, Feld
  sichtbar), aber in einer eigenen Nachricht, die nur sechs bis acht Ziffern trägt: Mit dem Login
  reist nie ein Code, und in ein Feld für den Code schreibt das Content Script nichts anderes.
  Als Feld für den Code gilt nur, was die Seite selbst mit `autocomplete="one-time-code"`
  auszeichnet; geraten wird nicht. „Kopieren“ im Menü zählt nur mit denselben Prüfungen gegen
  Clickjacking wie das Ausfüllen, damit eine Seite niemanden in ein verdecktes Menü klicken lässt;
  nach dem Ausfüllen kopiert das Menü den Code nur, wenn der Nutzer das eingeschaltet hat (aus per
  Vorgabe), und erst, nachdem Service Worker und Content Script das Ausfüllen angenommen haben.
  Der iFrame des Menüs darf dafür in die Zwischenablage schreiben (`allow="clipboard-write *"`,
  mit `*`, weil Chrome das Menü unter der wechselnden Adresse lädt und die Herkunft des Dokuments
  eine andere ist); das gibt einem Dokument in diesem Rahmen nichts, was die Seite nicht selbst
  hat, und lesen kann das Menü die Zwischenablage nicht. Restrisiko: Ein im Menü kopierter Code bleibt
  in der Zwischenablage, bis etwas anderes kopiert wird (das Menü schließt sich, bevor es ihn
  leeren könnte); er gilt einen Schritt lang, in der Regel 30 Sekunden (RFC 6238), und so lange
  darüber hinaus, wie der Dienst nachsieht.
  Die Einstellung liegt in `chrome.storage.session` (`kennwort-settings`) und ist kein Geheimnis.
- Das Tastenkürzel (`commands`, `_execute_action`) öffnet nur das Popup. Ein eigenes Kommando, das
  ausfüllt, gibt es nicht und lässt die Build-Regel nicht zu: Ausgefüllt wird weiter nur nach der
  Wahl eines Eintrags im Menü.
- Am Handy kopiert Kennwort nur auf Tipp; die App leert die Zwischenablage nach 30 Sekunden und
  markiert sie als sensibel. Die Web-App liest die Zwischenablage nie (`clipboard-read=()`,
  [P-16](#p-16-ausgelieferter-code)) und darf sie ohne Nutzergeste nicht beschreiben. Sie leert
  deshalb ohne Vergleich: nach 30 Sekunden, wenn eine Geste noch gilt, sonst mit dem nächsten
  Klick oder Tastendruck in Kennwort, außer im selben Fenster wurde seither etwas anderes aus ihr
  kopiert. Das trifft auch eine fremde Kopie aus der Zwischenzeit; ohne Rückkehr zu Kennwort
  bleibt die Kopie liegen. Gemerkt wird nur der Zeitpunkt (`sessionStorage`, in der Extension
  nur im Speicher), nie der Wert ([Handy](handy.md#zwischenablage-und-bildschirmschutz)).

**Speichern und Aktualisieren (K-404).** Nach einer Anmeldung bietet die Extension an, ein neues
Login zu speichern oder ein geändertes Passwort zu aktualisieren:

- Erfasst wird nur ein Absenden, das der Browser zustellt (`isTrusted`) und das höchstens eine
  Sekunde nach einem echten Klick oder Tastendruck des Nutzers auf das Login selbst kommt: in sein
  Formular oder auf einen Knopf dieses Formulars, auf den Knopf eines Logins ohne Formular, in das
  Feld, in dem Enter fiel. `form.submit()` (ohne Ereignis) und `requestSubmit()` eines Skripts
  erfassen nichts, auch nicht direkt nach einem Klick des Nutzers anderswo (etwa auf ein
  Cookie-Banner) oder auf ein Label, das die Seite mit dem Knopf des Formulars verknüpft.
  Gelesen werden nur Felder, die die Seite zeigt (dieselbe Regel wie beim Ausfüllen), nur im
  obersten Frame oder einem Frame derselben Herkunft wie jeder Frame über ihm.
- Das Content Script gibt Benutzername und Passwort sofort per Nachricht an den Service Worker und
  behält nichts; ins DOM der Seite kommt das Passwort nie. Der Service Worker prüft den Frame am
  Frame-Baum des Browsers (`webNavigation`, `frameId`, `documentId`), nimmt den Host von dort, nicht
  aus der Nachricht, und hält das Login nur im Arbeitsspeicher, in keinem Speicherbereich, je Tab
  das neueste. Er bietet es einmal dem obersten Frame des Tabs an, der innerhalb von 30 Sekunden
  danach fragt, und gibt es einmal an die Leiste, deren Nonce dieser Frame bestätigt; danach und
  spätestens nach einer Minute hat er es nicht mehr, ebenso wenn der Browser ihn beendet.
- Die Leiste ist wie das Menü eine Seite der Extension in einem eigenen Element mit geschlossenem
  Shadow Root im Top Layer, mit eigener Nonce und unter `use_dynamic_url`; sie öffnet sich
  unsichtbar, öffnet das Konto, das das Popup entsperrt hat (ohne die Sperrzeit zu verschieben),
  vergleicht mit den Einträgen für den exakten Host und erscheint nur, wenn es etwas anzubieten gibt.
  Entschlüsselte Einträge gibt es so nur in Seiten der Extension, nie im Service Worker oder Content
  Script.
- Speichern, Aktualisieren und „Nie für diese Seite“ zählen nur mit denselben Prüfungen wie das
  Ausfüllen gegen Clickjacking: Klick vom Browser zugestellt, Leiste seit 500 ms laut
  IntersectionObserver v2 sichtbar und 300 ms später noch immer, und das Content Script findet ihr
  Element unmittelbar vor dem Schreiben offen, unverdeckt und undurchsichtig. In Firefox speichert die
  Leiste darum nicht.
- Geschrieben wird über den Eintrags-Speicher der Web-App (P-09): verschlüsselt, signiert, an
  Eintrag, Tresor und Version gebunden; Leser und Tresore mit ausstehendem Schlüsselwechsel (P-11)
  schreiben nichts. Beim Aktualisieren geht das alte Passwort in die Historie des Eintrags.
- „Nie für diese Seite“ steht als Liste exakter Hosts im Kontozustand (`neverSave`), verschlüsselt
  unter AK; zwei Geräte führen ihre Listen zusammen (Vereinigung). Die Liste gilt erst nach dem
  Entsperren: Gesperrt bietet die Leiste „Entsperren und speichern“ an und schließt sich nach dem
  Entsperren, wenn der Host auf der Liste steht.
- Restrisiko: Eine fehlgeschlagene Anmeldung, nach der die Seite eine neue Seite lädt, bietet das
  falsche Passwort an; beim Aktualisieren bleibt das richtige dann in der Historie.

**Phishing-Warnung (K-405).** Tippt jemand ein gespeichertes Passwort auf einer Seite ein, deren Host
zu keinem Eintrag mit diesem Passwort passt, warnt die Extension. Vorbild ist Googles Password Alert
(`google/password-alert`: ein gesalzener SHA-1, von dem 37 Bit bleiben); anders als dort schickt
das Content Script keine Tastendrücke an den Service Worker. 1Password und Bitwarden schützen laut
ihren Sicherheits-Whitepapern über den Abgleich der Adresse beim Ausfüllen, wie K-403 hier; die
Warnung deckt den Fall ab, in dem jemand das Passwort selbst eintippt oder einfügt.

- Seiten der Extension, die die Einträge entschlüsselt haben (Popup, Inline-Menü, Leiste), legen
  die Alarmliste an: je Eintrag mit Passwort und Website den F-10-Tag des Passworts und die
  Host-Tags seiner Websites, unter einem Salt, der bei jedem Entsperren neu ist. Sie liegt nur in
  `chrome.storage.session` (`kennwort-alert`) und nur, solange Schlüssel dort liegen: Wer sie
  schreibt, prüft das davor und danach; das Sperren, der Alarm der Sperrzeit und der Service Worker
  bei jeder Anfrage nehmen sie ohne Schlüssel weg. Weder Service Worker noch Content Script sehen
  ein gespeichertes Passwort.
- Das Content Script zählt nur einen Wert, den der Nutzer selbst eingegeben hat, in einem
  Passwortfeld, das die Seite zeigt (dieselbe Regel wie beim Ausfüllen), nur im obersten Frame oder
  einem Frame derselben Herkunft wie jeder Frame über ihm. `isTrusted` allein genügt dafür nicht:
  `document.execCommand("insertText")` löst in Chromium ein vertrauenswürdiges `input` ohne jede
  Handlung des Nutzers aus (Review von K-405). Tippen, Einfügen und Ziehen melden ihre Änderung
  vorher mit einem vertrauenswürdigen `beforeinput`, `execCommand` nicht; ein `input` zählt daher nur
  direkt nach einem `beforeinput` im selben Feld, dessen Auslieferung beendet ist (nicht aus dem
  Handler der Seite heraus geschrieben) und das die Seite nicht abgebrochen hat. Geprüft wird der
  Wert direkt nach dieser Eingabe und nur, solange das Feld ihn noch hält: Ändert die Seite ihn
  danach, prüft es nichts. Erst wenn der Nutzer das Feld verlässt, Enter drückt oder das Formular
  abschickt, bildet es mit dem Salt (beim Fokus geholt, damit auch ein Absenden, das wegnavigiert,
  noch prüft) den Tag und schickt nur die vier Byte. Den Wert hält es bis dahin im Speicher, wie das
  Feld selbst, und nach der Prüfung nicht mehr; danach prüft dasselbe Feld erst nach neuer Eingabe
  wieder.
- Der Service Worker prüft den Frame am Frame-Baum des Browsers (`webNavigation`, `frameId`,
  `documentId`), nimmt den Host von dort (auch einen, der selbst eine öffentliche Endung ist, etwa
  `s3.amazonaws.com`, oder nur ein Label: Für ihn ist kein Eintrag gespeichert, eine Phishing-Seite in
  einem Bucket dort warnt also), vergleicht den Tag mit der Liste und den Host-Tag der Seite
  mit den Host-Tags der passenden Einträge. Warnung nur, wenn der Tag passt und keiner dieser
  Einträge für genau diesen Host gespeichert ist; einmal je Tab, Host und Passwort, solange
  entsperrt. Die Warnung (Host, Adresse, IDs der Einträge, kein Geheimnis) hält er wie ein Login
  zum Speichern im Arbeitsspeicher und bietet sie der Leiste des obersten Frames an; die Leiste lädt
  die Einträge, prüft den exakten Host noch einmal und erscheint erst dann. Das Login, das auf
  einer Seite mit Warnung abgeschickt wurde, bietet sie nicht zum Speichern an.
- Die Leiste mit der Warnung hält sich oben: Liegt etwas der Seite im Top Layer über ihr, hat die
  Seite das Popover geschlossen oder ihr Element umgestylt, holt das Content Script sie alle 250 ms
  wieder nach oben und setzt ihren Stil zurück. „Trotzdem fortfahren“ und × zählen nur mit denselben
  Prüfungen wie das Speichern gegen Clickjacking. Die Seite bleibt bedienbar.
- **Was die Tags verraten**: Vier Byte trennen ein eingetipptes Passwort von einigen Hundert
  gespeicherten gut genug (ein Fehlalarm etwa einmal in zehn Millionen Prüfungen, und auch dann nur
  auf einer fremden Seite), lassen aber zu jedem Tag etwa 2^(Entropie − 32) Passwörter übrig: Ein
  Tag allein bestätigt kein geratenes Passwort, ein erzeugtes Passwort mit 60 Bit und mehr bleibt
  ganz offen. Ein schwaches Passwort aus einem Wörterbuch mit weniger als 2^32 Einträgen ließe sich
  mit Liste und Salt eingrenzen; Argon2id kostet je Versuch 1 MiB und einige Millisekunden, und wer
  den Sitzungsbereich lesen kann, hat dort ohnehin den Account Key. Der Seite verrät die Warnung nur,
  dass das getippte Passwort für eine andere Website in Kennwort steht; das Passwort selbst hat sie
  ja schon. Eine Seite kann nicht durchprobieren: Werte, die sie selbst einsetzt oder nach der
  Eingabe des Nutzers ändert, prüft die Extension nicht, und je Eingabe des Nutzers gibt es höchstens
  eine Prüfung. Eine Seite, die eine Taste des Nutzers abfängt und im eigenen `beforeinput`-Handler
  den Wert umschreibt, bevor der Browser die Taste einfügt, kommt so auf höchstens einen geratenen
  Wert je Tastendruck.
- Restrisiko: Eine Seite, die es auf Kennwort anlegt, kann das Element der Warnung aus dem DOM
  nehmen (lesen oder fälschen kann sie es nicht), oder sie immer wieder überdecken, sodass die
  Warnung flackert; „trotzdem fortfahren“ zählt dann nicht. Ein Passwort, das jemand so schnell
  eintippt und abschickt, dass die Alarmliste noch nicht angelegt ist (gleich nach dem Entsperren),
  wird nicht geprüft. Frühere Passwörter und Einträge ohne Website deckt die Warnung nicht ab, ebenso
  wenig Formulare in einem fremden Frame. Solange die Warnung oben gehalten wird, füllt das
  Inline-Menü auf dieser Seite nicht aus (es meldet, es sei verdeckt). In Firefox lässt sich die
  Warnung nicht wegklicken, weil die Sichtbarkeit nicht prüfbar ist; sie geht mit der Seite.

**Passkeys (K-406).** Die Extension ist ein WebAuthn-Authenticator für Websites: Sie legt Passkeys
als Einträge an (F-12) und meldet damit an. Vorbild ist Bitwardens Extension
(`bitwarden/clients`, `apps/browser/src/autofill/fido2`), die `navigator.credentials` in der Seite
ersetzt und sonst an den Browser abgibt; der Code ist Kennworts eigener.

- Ein Skript im Hauptkontext der Seite (`world: "MAIN"`, `document_start`, in jedem http(s)-Frame)
  tritt vor `navigator.credentials.create` und `get`. Es nimmt nur `publicKey`-Zeremonien ohne
  `mediation: "conditional"`, schickt sie mit einem neuen `MessageChannel` an das eigene Fenster,
  wo nur das Content Script desselben Frames sie annimmt (`event.source`), und baut aus der Antwort
  ein `PublicKeyCredential`. Was dieses Skript kann, kann die Seite auch: Es entscheidet nichts,
  hält nichts und erreicht die Extension nicht selbst. Eine Seite, die die Nachricht selbst schickt,
  kommt so weit wie mit `navigator.credentials` und nicht weiter.
- Das Content Script prüft Form und Größen (`user.id` höchstens 64 Byte, höchstens 64
  Credential-IDs, Zeitlimit höchstens zehn Minuten) und gibt die Zeremonie an den Service Worker.
  Der nimmt sie nur von einem Frame, der nach dem Frame-Baum des Browsers (`webNavigation`) der
  oberste ist oder dieselbe Herkunft hat wie jeder Frame über ihm, dieselbe Regel wie beim Ausfüllen,
  und nur für das Dokument, das gefragt hat (`documentId`). Die Herkunft nimmt er aus dem Frame-Baum,
  nicht aus der Nachricht, und wo der Browser die eigene Herkunft des Dokuments nennt (Chrome:
  `sender.origin`), muss sie dieselbe sein: Ein Dokument in einer Sandbox (`<iframe sandbox>` oder
  CSP `sandbox`, wie Websites Anhänge zeigen) hat unter derselben Adresse eine opake Herkunft, und
  das WebAuthn des Browsers lehnt es ab. Dasselbe prüft das Content Script an `window.origin`.
  Die rpId muss der Host des Frames sein oder ein registrierbares Suffix
  davon, gelesen mit `tldts` gegen die Public Suffix List samt privatem Teil: `portal.example.test`
  darf `example.test` beanspruchen, aber nie `test`, `co.uk`, `github.io` oder die Domain einer
  anderen Website; sonst endet die Zeremonie in `SecurityError`, ohne dass etwas erscheint. Ein
  fremder Frame, eine Seite ohne sicheren Kontext (https, http nur auf `localhost`), eine IP-Adresse
  und eine Registrierung ohne ES256 gehen an das WebAuthn des Browsers, das die Permissions Policy
  (`publickey-credentials-get`/`-create`) für fremde Frames selbst prüft.
- Die geprüfte Zeremonie hält der Service Worker nur im Arbeitsspeicher, je Tab eine; eine neue
  beendet die ältere mit `NotAllowedError`. Er lässt den obersten Frame die Leiste von K-404 öffnen
  (neue Nonce, geschlossenes Shadow DOM, `use_dynamic_url`) und gibt ihr die Zeremonie einmal.
  Nimmt sie keine Leiste innerhalb von zehn Sekunden, übernimmt der Browser; nach dem Zeitlimit der
  Seite (sonst fünf Minuten) endet sie mit `NotAllowedError`, ein Abbruch der Seite (`AbortSignal`)
  sofort. Die Seite bekommt erst eine Antwort, wenn die Leiste geantwortet hat.
- Die Leiste öffnet das Konto, das das Popup entsperrt hat (ohne die Sperrzeit zu verschieben), und
  lädt die Einträge. Gesperrt oder ohne geladene Einträge gibt sie unsichtbar an den Browser ab;
  die Seite erfährt so nur, dass Kennwort gesperrt ist. Sonst bietet sie „Passkey speichern“ mit
  der Wahl des Tresors oder „Anmelden als …“ je Passkey für genau diese rpId (bei
  `allowCredentials` nur unter den erlaubten Credential-IDs) an, dazu immer „Anderes Gerät
  verwenden“ (Browser) und × (`NotAllowedError`). Passt kein Passkey, erscheint sie trotzdem und
  sagt das: Die Seite sieht, ob die Leiste erscheint und wie groß ihr Frame ist, und erführe sonst
  vor jeder Zustimmung, ob Kennwort einen Passkey für eine Credential-ID hält, die sie ausprobiert
  (WebAuthn Level 3, §14.5.2). Darum hat die Leiste auch immer dieselbe Höhe und rollt, was nicht
  hineinpasst. Liegt ein Passkey aus `excludeCredentials` schon
  in Kennwort, sagt sie das und bietet nur „Anderes Gerät verwenden“ an.
- Speichern und Anmelden zählen nur mit denselben Prüfungen gegen Clickjacking wie das Speichern
  eines Logins: Klick vom Browser zugestellt, Leiste seit 500 ms laut IntersectionObserver v2
  sichtbar und 300 ms später noch immer, und das Content Script findet ihr Element unmittelbar davor
  offen, unverdeckt und undurchsichtig. Benutzer verifiziert (UV) heißt darum: entsperrt und dieser
  Klick; `userVerification` jeder Stufe ist damit erfüllt. In Firefox, das v2 nicht kennt, signiert
  die Leiste nicht und verweist auf ein anderes Gerät.
- Beim Speichern entstehen Schlüssel und Credential-ID in der Leiste; der Passkey geht über den
  Eintrags-Speicher von P-09 in den gewählten Tresor (Leser und Tresore mit ausstehendem
  Schlüsselwechsel schreiben nichts), und erst danach bekommt die Seite die Registrierung. Beim
  Anmelden prüft die Leiste die rpId des Eintrags noch einmal, signiert mit dem Schlüssel aus dem
  entschlüsselten Eintrag und überschreibt ihre Kopie. Der Zähler bleibt 0, ein Anmelden schreibt
  also nichts. Kein privater Schlüssel kommt in den Service Worker, das Content Script, die Seite
  oder einen Speicherbereich.
- Restrisiko: Eine Seite kann die Funktionen des Browsers über `CredentialsContainer.prototype`
  selbst aufrufen und Kennwort so umgehen; das nimmt ihr nur den Passkey aus Kennwort. Eine Seite kann eine Zeremonie anstoßen, ohne dass der Nutzer etwas getan
  hat; die Leiste erscheint dann, signiert aber nichts ohne Klick. `excludeCredentials` erkennt nur
  Passkeys in Tresoren, die der Nutzer lesen kann.

Getestet mit Playwright und geladener Extension gegen Testseiten (`e2e/extension-fill.spec.ts`):
Ausfüllen auf dem exakten Host per Klick und per Enter; eine Phishing-Domain (Bindestrich statt
Punkt) bekommt keine Treffer, und selbst eine erzwungene Anfrage des Menüs lehnt der Service Worker
ab; ein fremdes iFrame auf einer passenden Seite bekommt kein Menü und keine Daten und kann die
Menü-Seite nicht selbst einbetten; ein abgedecktes Menü (undurchsichtig oder mit
`pointer-events: none`) und ein fast durchsichtiges (am Element oder an der ganzen Seite) füllen
nichts aus, derselbe Klick ohne Trick schon; ein Passwortfeld, das die Seite außerhalb der Seite,
durchsichtig oder ein Pixel groß versteckt, bleibt leer. Zu Einmalcodes
(`e2e/extension-totp.spec.ts`): eine Anmeldung in zwei Schritten wird ausgefüllt, der Code stimmt
mit RFC 6238 überein; eine Seite, die das Code-Feld selbst fokussiert und Klicks und Tasten
vortäuscht, bekommt nichts, ein verstecktes Code-Feld kein Menü; eine ähnlich aussehende Domain,
eine Subdomain und die übergeordnete Domain bekommen keine Treffer, und eine erzwungene Anfrage
lehnt der Service Worker ab; ein fremdes iFrame und die eigene Seite in einem fremden Rahmen
bekommen kein Menü und keinen Code; ein durchsichtiges Menü füllt nichts; die Zwischenablage
bleibt nach dem Ausfüllen unberührt, solange die Einstellung aus ist. Das Tastenkürzel öffnet auf
einen echten Tastendruck das Popup und füllt nichts (`e2e/extension-shortcut.spec.ts`). Zum Speichern (`e2e/extension-save.spec.ts`):
ein neues Login wird angeboten, gespeichert und im Popup gezeigt, ein geändertes Passwort
aktualisiert und das alte steht in der Historie; dasselbe Passwort, ein verstecktes Passwortfeld,
`form.submit()` und `requestSubmit()` eines Skripts, auch nach einem Klick des Nutzers auf ein
Cookie-Banner oder ein Label daneben, eine Seite auf der Liste „Nie für diese Seite“
und eine verdeckte Leiste speichern nichts, und weder `chrome.storage.local` noch der
Sitzungsbereich enthalten Passwort oder Host im Klartext. Zur Phishing-Warnung
(`e2e/extension-alert.spec.ts`): Das Passwort des Portals, eingetippt auf einer ähnlich aussehenden
Domain, warnt; auf dem Portal selbst, mit einem anderen Passwort, in einem versteckten Feld, für
einen Wert, den die Seite selbst einsetzt (auch über `execCommand`) oder nach dem Tippen austauscht,
und gesperrt warnt nichts; eine Seite unter `s3.amazonaws.com` warnt; eine überdeckte oder
durchsichtig gemachte Warnung kommt wieder nach oben, und „trotzdem fortfahren“ zählt verdeckt
nicht; der Sitzungsbereich hält weder Passwort noch Host im Klartext und verliert die Alarmliste
beim Sperren. Zu Passkeys (`e2e/extension-passkey.spec.ts`), gegen eine Test-Relying-Party, die jede Registrierung
und Anmeldung mit dem Server von SimpleWebAuthn prüft: Ein Passkey wird nach dem Klick in die Leiste
gespeichert und meldet an; eine ähnlich aussehende Domain, die die rpId des Portals beansprucht,
bekommt `SecurityError` und keine Leiste; ein fremder Frame, „Anderes Gerät verwenden“ und ein
gesperrtes Kennwort gehen an das WebAuthn des Browsers (ein virtueller Authenticator); eine
verdeckte Leiste signiert nichts, und kein Speicherbereich hält etwas vom Passkey. Die Regeln selbst
prüfen Vitest-Tests neben dem Code (`apps/extension/src/fill`, `save`, `alert`, `content`, `menu`,
`prompt`, `page`, `passkey`, den Abgleich in `packages/client/src/autofill`) und die Testvektoren von F-10 und F-12.

**Je Browser (K-407):** Ein Manifest aus `apps/extension/src/manifest.ts` für drei Builds
(`dist/chrome` für Chrome und Edge, `dist/firefox` für Firefox auf dem Desktop und Android,
`dist/safari` für Safari auf macOS und iOS). Jede Eigenschaft oben gilt in jedem Browser oder ist
durch etwas Gleichwertiges ersetzt; wo nicht, steht das Restrisiko hier.

| Eigenschaft | Chrome, Edge | Firefox (Desktop, Android) | Safari (macOS, iOS) |
| --- | --- | --- | --- |
| Entsperrte Schlüssel nur in `storage.session` | ja, `setAccessLevel(TRUSTED_CONTEXTS)` | ja; `setAccessLevel` fehlt, der Bereich ist für Content Scripts aber ohnehin gesperrt und lässt sich nicht öffnen | ja, `setAccessLevel` ab Safari 17.1 |
| Kontozustand auf der Platte (`storage.local`) für Content Scripts geschlossen ([P-03](#p-03-entsperren)) | ab Chrome und Edge 140, davor kennt `setAccessLevel` nur den Sitzungsbereich und der Bereich bleibt offen | nein, `setAccessLevel` fehlt | ab Safari 27.2, davor offen |
| Sperr-Alarm | `alarms`, Service Worker | `alarms`, Hintergrundseite (Event Page) | `alarms`, Service Worker |
| Adresse von Menü und Leiste | wechselt je Browser-Sitzung (`use_dynamic_url`) | zufällige UUID je Profil, fest bis zur Neuinstallation | wechselt bei jedem Start von Safari |
| Klick nur bei sichtbarem Menü (IntersectionObserver v2) | ja | fehlt: kein Ausfüllen, Speichern, Signieren | fehlt: kein Ausfüllen, Speichern, Signieren |
| Exakter Host, kein fremder Frame, nur auf Klick, nur sichtbare Felder | ja | ja | ja |
| Nur ein Dokument (`documentId`) | ja | ab Firefox 153, davor nur `frameId` | ab Safari 18.4, davor nur `frameId` |
| Tastenkürzel öffnet nur das Popup (`_execute_action`) | ja | ja; Firefox für Android kennt keine Kommandos | ja |

- **Kein Ausfüllen ohne v2.** Ohne die Bestätigung des Browsers, dass Menü oder Leiste sichtbar
  sind, ist die Prüfung des Content Scripts allein (Deckkraft, Top Layer, Hit-Test) die einzige
  Abwehr gegen Clickjacking; sie übersieht Abdeckungen in einem geschlossenen Shadow Root der Seite
  mit `pointer-events: none` (oben). Darum füllen Menü und Leiste in Firefox und Safari nicht aus,
  speichern nicht und signieren keinen Passkey; das Popup kopiert, die Phishing-Warnung zeigt sich
  und lässt sich nur nicht wegklicken. Die Prüfungen von Content Script und Service Worker laufen
  trotzdem in beiden Engines und sind dort getestet (`e2e/engines/fill.spec.ts`): Sie stehen
  zwischen einer Seite und einem Login, sobald ein Browser v2 nachliefert.
- **Feste Adresse in Firefox.** Firefox liest `use_dynamic_url` nicht; es gibt jeder Installation
  eine zufällige UUID (`moz-extension://<uuid>`), die erst eine Neuinstallation ändert. Restrisiko:
  Kennt eine Seite diese Adresse, kann sie die Menü- oder Leisten-Seite selbst einbetten und
  erkennt, dass Kennwort installiert ist. Füllen, speichern oder signieren kann so ein Rahmen
  nichts: Ohne die Nonce eines Content Scripts beantwortet der Service Worker keine seiner
  Nachrichten (`unknown-frame`), und in Firefox füllt das Menü ohnehin nicht. Die Seiten laden
  nichts von Websites; nur der Server der Firma sieht die Adresse als Herkunft ihrer Anfragen.
- **Ein Dokument erst ab Firefox 153 und Safari 18.4.** Davor meldet der Frame-Baum keine
  `documentId`; der Service Worker schickt dann an `frameId` und prüft die Adresse des Frames wie
  sonst unmittelbar vorher. Restrisiko: ein Frame, der genau zwischen Prüfung und Zustellung auf
  eine andere Seite navigiert; sein neues Dokument hat aber kein Menü mit dieser Nonce und schreibt
  nichts.
- **Server und Herkunft.** Der Server beantwortet CORS für `chrome-extension://<id>`,
  `moz-extension://<uuid>` und `safari-web-extension://<uuid>` (die UUID in beliebiger
  Schreibweise, Safari schreibt sie groß), wie für die anderen nur auf `/api` und dem
  Anmelde-Schlüssel und nie mit Cookies: Jede Anfrage trägt ihr Token selbst, eine fremde
  Extension bekommt so nichts, was sie nicht schon hätte. Der Service Worker nimmt Nachrichten der
  eigenen Menü- und Leisten-Seite unter allen drei Schemata an, immer nur mit der eigenen
  Extension-ID.
- **Ohne Fenster.** Firefox für Android und Safari auf iOS haben keine `windows`-API: Das Popup
  findet die Seite als aktiven Tab des zuletzt benutzten Fensters, und „Zum Entsperren öffnen“
  öffnet es, wo `action.openPopup` nicht geht, in einem Tab. Beides ändert nichts an dem, was die
  Extension lesen darf (`activeTab` nach einem Klick).
- **Prüfung je Build.** Jeder Build prüft sein fertiges Manifest
  (`apps/extension/build/manifest-rules.ts`): dieselben vier Berechtigungen in jedem Browser, keine
  optionalen Berechtigungen, keine Hosts, kein `<all_urls>`, keine für Websites ladbare Popup-Seite,
  `use_dynamic_url` nur in Chrome, `gecko` und `gecko_android` nur in Firefox, Safaris
  Mindestversion nur in Safari. Den Firefox-Build prüft zusätzlich `addons-linter` von Mozilla.
  Was nur ein echter Browser zeigt – Firefox auf einem Android-Gerät, Safari auf dem Mac –, prüft
  vor einem Release eine Person.

**In der App unter Android (K-802):** Der Autofill-Dienst der App (`KennwortAutofillService`,
`apps/mobile/src-tauri/gen/android`, Paket `app.kennwort.autofill`) hält dieselben Regeln ein:

- Nur nach einer Handlung der Person: Der Dienst gibt Android einen einzigen Vorschlag
  („Mit Kennwort ausfüllen“), der keinen Wert trägt, nur eine Anmelde-Activity. Android füllt erst,
  wenn diese Activity einen Datensatz zurückgibt, und das tut sie nur auf die Antwort der App für
  genau die offene Anfrage (eine zufällige UUID je Anfrage, `PendingFills.kt`); eine andere Antwort,
  eine ältere Anfrage oder ein Abbruch füllt nichts. Die App listet die Einträge erst im geöffneten
  Konto, also nach dem normalen Entsperren, und füllt erst nach dem Tippen auf einen Eintrag.
- Nur bei exakt passendem Ziel: Eine Website erkennt der Dienst an der Web-Domain, die ein
  bekannter Browser meldet (`FillTarget.kt`), und nur, wenn die App mit dem Zertifikat dieses
  Browsers signiert ist (SHA-256 der Signaturzertifikate aus dem `PackageManager`, `Signers.kt`,
  gegen die Liste in `FillTarget.kt`); jede andere App bekommt ihr eigenes Paket als Ziel,
  auch wenn sie eine Web-Domain an ihre Ansichten schreibt, denn das kann jede App. Den Host
  gleicht die App mit derselben Funktion ab wie die Extension (`packages/client/src/autofill`),
  eine App über `android://Paketname` in einem Adressfeld des Eintrags, nur genau dieses Paket.
  Eine Seite, die der Browser als http meldet, bekommt nichts; meldet er kein Schema (vor Android
  9), zählt nur die Domain.
- Nie in einen fremden Frame: Liegt ein erkanntes Feld in einem anderen Dokument als dem obersten
  (ein Frame einer anderen Domain oder eines anderen Schemas, etwa ein http-Frame auf einer
  https-Seite), füllt der Dienst gar nichts.
- Nur die angefragten Felder: Die Antwort trägt nur Benutzername und Passwort, soweit angefragt;
  Kotlin prüft das ein zweites Mal (`BridgeJson.kt`). Einmal-Codes füllt der Dienst nie.
- Speichern: Bestätigt die Person Androids „In Kennwort speichern?“, hält der Dienst die Daten im
  Speicher und öffnet den Editor der App vorausgefüllt; gespeichert wird erst dort.
- Schlüssel: Der Dienst hält keinen Schlüssel und kein Geheimnis auf dem Gerät. Biometrie und
  Keystore nutzt er noch nicht: Ein Geheimnis hinter Biometrie im Keystore wäre ein neuer Weg zu
  AK, den P-03 nicht vorsieht („nie AK“ auf dem Gerät); er kommt nur mit einem eigenen Abschnitt
  hier und einem Review. Bis dahin entsperrt die App mit Passphrase oder Passkey wie die Web-App.
- Eine App unter dem Paketnamen eines bekannten Browsers, aber mit einem anderen Zertifikat
  signiert, gilt nicht als Browser: Sie bekommt ihr Paket als Ziel, nie eine Web-Domain.
  Restrisiko: Signiert ein Browser-Hersteller mit einem neuen Zertifikat, füllt Kennwort in diesem
  Browser nichts, bis die Liste nachgezogen ist.

**In der App unter iOS:** Die AutoFill-Erweiterung (Credential Provider,
`apps/mobile/plugins/autofill/ios`) hält dieselben Regeln ein; gebaut wird sie von einer Person auf
einem Mac und ist bis dahin nicht übersetzt.

- Nur nach einer Handlung der Person: iOS öffnet die Erweiterung erst, wenn die Person im
  Passwort-Menü Kennwort wählt. `provideCredentialWithoutUserInteraction` lehnt immer mit
  `userInteractionRequired` ab, und Kennwort trägt keine Logins in den `ASCredentialIdentityStore`
  ein (der hielte Hosts und Benutzernamen unverschlüsselt auf dem Gerät).
- Übergabe: Eine Erweiterung kann ihre App nicht öffnen. Sie legt deshalb eine Anfrage ohne
  Geheimnis in die gemeinsame App Group (eine Datei, Schutzklasse „complete“, nicht im Backup),
  dazu den öffentlichen Teil eines X25519-Schlüssels, den sie für genau diese Anfrage erzeugt und
  nur im Speicher hält. Die Person wechselt zu Kennwort, entsperrt wie gewohnt und wählt einen
  Eintrag; die App nimmt die Anfrage dabei aus der Datei (gelesen heißt gelöscht, nach drei Minuten
  verworfen), prüft die Antwort gegen sie und legt sie mit HPKE versiegelt zurück (RFC 9180,
  DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, ChaCha20-Poly1305 aus CryptoKit; `info`
  `kennwort/ios-autofill-handover/v1`, AAD die Anfrage-ID). Kein Passwort liegt im Klartext auf
  der Platte, und eine Antwort für eine beendete Erweiterung öffnet niemand mehr.
- Nur bei exakt passendem Ziel: iOS nennt eine Seite über ihre URL, eine App über eine Domain
  ihrer Associated Domains, die Apple gegen die Website prüft. Die Erweiterung nimmt nur
  https-Adressen und Domains; nennt iOS mehrere verschiedene Hosts, füllt sie nichts. Den Host
  gleicht die App mit derselben Funktion ab wie Extension und Android.
- Nur die angefragten Felder: Swift prüft die Antwort in der App und noch einmal in der
  Erweiterung (Version, Anfrage-ID, nur Benutzername und Passwort, höchstens 4096 Zeichen je Wert);
  alles andere füllt nichts.
- Schlüssel: keiner im Schlüsselbund, keiner hinter Biometrie (P-03). Der Schlüssel der Übergabe
  lebt nur im Speicher der Erweiterung, so lange sie wartet.

**Wehrt ab:** E-14.

### P-18 Einmal-Links

Ein Mitglied schickt einen Eintrag oder einen freien Text an jemanden ohne Konto (K-601):

1. **Erstellen.** Der Client baut den Inhalt (beim Eintrag jedes Feld mit Wert außer dem Schlüssel
   eines Einmalcodes; aus einem Passkey nichts), zieht ein neues Geheimnis und verschlüsselt nach
   [F-15](#f-15-einmal-link-v1), auf Wunsch zusätzlich unter einer Passphrase. Er schickt nur den
   Geheimtext mit Ablauf (5 Minuten bis 7 Tage) und Zahl der Abrufe (1 bis 10) an
   `POST /api/links`. Der Server nimmt das nur mit Sitzung, höchstens 64 KiB, je Konto
   höchstens 50 gültige Links und mit Ratenbegrenzung je Konto, und antwortet mit zwei zufälligen
   IDs zu 128 Bit: die öffentliche ID, unter der der Ersteller den Link sieht und widerruft, und
   die Abruf-ID für die Adresse. Von der Abruf-ID speichert er nur SHA-256, so verrät weder die
   Datenbank noch das Timing der Suche eine Adresse; das Log der Anfragen schreibt statt ihrer
   `/auth/links/:fetchId`. Der Client setzt die Adresse
   `/s/<abruf-ID>#<geheimnis>` zusammen und zeigt sie einmal. Ein Link aus einem Eintrag geht nur
   für Einträge eines Tresors, in dem das Konto bearbeiten oder verwalten darf, wie beim Teilen
   ([P-10](#p-10-einzelnen-eintrag-teilen)).
2. **Öffnen.** Die Seite `/s/<abruf-ID>` der Web-App braucht kein Konto. Die App nimmt das
   Fragment vor dem ersten Rendern aus Adresse, Verlauf und Router (`takeStartFragment`, wie beim
   Kit, der Kopplung und der Einladung) und lädt sonst nichts. Nach einem Abruf, den der Server
   gezählt hat, merkt sich der Tab im `sessionStorage` die Abruf-ID (nie das Geheimnis), damit
   die Seite nach einem Neuladen sagen kann, dass der Link hier schon geöffnet wurde. Erst ein Klick auf **Anzeigen**
   ruft `POST /auth/links/<abruf-ID>/open` auf. Zwei Schritte mit Absicht: Linkvorschauen in
   Chats und Mailprogrammen und Scanner, die jede Adresse laden, holen nur die statische Seite,
   und selbst wer sie mit JavaScript rendert, klickt nicht; der Abruf ist ein POST, den kein
   Prefetch und kein Cache von sich aus schickt. Der Abruf läuft unter `/auth` wie das Abfragen
   der Kopplung (P-04), weil alles unter `/api` eine Sitzung braucht und der Service Worker nur
   `/api` und `/auth` an den Server lässt. Er geht ohne Geräte-ID und ohne Sitzung.
3. **Zählen.** Der Server zieht einen Abruf in einer Transaktion ab, nur solange der Link gilt und
   Abrufe übrig hat (`UPDATE … WHERE remaining > 0 AND expires_at > now`); der Abruf, der den
   letzten nimmt, löscht die Zeile, ebenso jeder Versuch auf einen abgelaufenen Link, und jeder
   Aufruf von Erstellen und Liste räumt Abgelaufenes ab. Unbekannte, falsch geformte,
   abgelaufene, verbrauchte und widerrufene IDs bekommen dieselbe Antwort (404 mit
   `{"error":"not-found"}`) auf demselben Weg (die ID wird immer gehasht und gesucht); die
   Ratenbegrenzung je Adresse bremst das Raten, das bei 128 Bit ohnehin aussichtslos ist.
   Antworten zu Links tragen `Cache-Control: no-store` und `Referrer-Policy: no-referrer`, die
   Web-App setzt `no-referrer` für jede Seite; CORS gibt es für diese Wege nicht.
4. **Lesen.** Der Client prüft den Geheimtext nach F-15 und den Inhalt nach seinem Schema. Fragt
   der Link nach einer Passphrase, bleibt der abgerufene Geheimtext im Speicher; eine falsche
   Passphrase kostet keinen weiteren Abruf. Geheime Felder stehen als Punkte bis zum Aufdecken.
5. **Widerrufen und Audit.** `GET /api/links` zeigt dem Ersteller seine gültigen Links (ohne
   Adresse), `DELETE /api/links/:id` löscht einen davon, nur den eigenen. Erstellen, jeder
   erfolgreiche Abruf und jeder Widerruf stehen im Audit-Log ([P-20](#p-20-audit-log)) als
   `link-created`, `link-opened`, `link-revoked` mit dem Ersteller und der öffentlichen ID, nie mit
   Abruf-ID, Geheimnis oder Inhalt.

Der Server sieht den Geheimtext, seine ungefähre Länge (auf 256 Byte), Ablauf, Zahl der Abrufe,
wer den Link erstellt hat und wann er abgerufen wurde, und von wo. Er sieht nie das Geheimnis,
die Passphrase oder den Inhalt.

Restrisiko, ehrlich: **Ablauf und Zahl der Abrufe setzt nur ein ehrlicher Server durch**, wie bei
Bitwarden Send und jedem Dienst dieser Art. Ein bösartiger Server kann den Geheimtext öfter und
länger ausliefern, ihn zurückhalten oder einem Abruf einen anderen Geheimtext geben; öffnen kann
er ihn nicht, und einen fremden oder veränderten Geheimtext erkennt der Empfänger am Tag
(`apps/server/src/adversary/link-attacks.test.ts`). Wer den ganzen Link hat, liest den Inhalt,
solange der Server ihn ausliefert; dagegen hilft nur die Passphrase auf einem zweiten Weg. Ein
Gerät, das die Seite geöffnet hat, behält, was es angezeigt hat. Eine Firmen-Richtlinie für
Einmal-Links (etwa sie abzuschalten) gibt es noch nicht.

**Wehrt ab:** E-20.

### P-19 Import und Export

Der Import liest die Datei nur im Client und verschlüsselt jeden Eintrag nach
[P-09](#p-09-eintrage-speichern-und-lesen).

Exportieren dürfen nur Inhaber und Admins der Firma (K-504), einen Tresor oder alle, die ihr Gerät
öffnet. Der Ablauf:

1. Der Client prüft die eigene Rolle am Zertifikat, das der gemerkte Wurzelschlüssel bestätigt;
   wer nicht Inhaber oder Admin ist, bekommt keinen Export angeboten.
2. Er signiert das Audit-Ereignis `export` ([P-20](#p-20-audit-log)) mit dem Gegenstand
   `format/umfang/export-ID`, also etwa `kdbx/vault:<tresor-ID>/<16 zufällige Byte>` oder
   `kennwort-json/all/…`, und schickt es mit `POST /api/audit`. Der Server nimmt es nur von
   Inhabern und Admins, nur mit einem Gegenstand dieser Form und nur für einen Tresor der eigenen
   Firma (`apps/server/src/audit/export-access.ts`).
3. Erst wenn der Server das Ereignis angenommen hat, schreibt der Client die Datei, auf dem
   Gerät: das eigene verschlüsselte JSON ([F-13](#f-13-verschlusselter-export-v1)), KDBX 4
   (Argon2id mit 64 MiB und drei Durchläufen, ChaCha20 für Inhalt und inneren Strom, ohne
   Packen, mit denselben Bausteinen aus `packages/crypto/src/kdbx.ts` wie der Leser) oder CSV in
   Bitwardens Spalten, unverschlüsselt und nur nach einer Warnung.
4. Die Datei geht als Blob direkt in den Download, die Adresse widerruft der Client sofort, die
   Bytes überschreibt er mit Nullen. Zum Server geht nichts außer dem Ereignis.

Restrisiko: Was ein Gerät entschlüsseln kann, kann ein veränderter Client auch ohne Ereignis
aufschreiben; die Prüfung des Servers hält den ehrlichen Client an das Log, nicht einen, der es
umgeht. Gegen einen Server, der ein Ereignis annimmt und später verschweigt, hilft die Hash-Kette
mit dem gemerkten Stand (P-20). Eine Exportdatei ist so sicher wie ihre Passphrase; die CSV-Datei
ist es gar nicht, die App warnt und verlangt eine Bestätigung.

Die Parser (`packages/core/src/import/`, K-502) sind reine Funktionen ohne Netz, Speicher oder
Logs: Datei rein, Einträge raus, Fehler als Werte. Kaputte oder böswillige Dateien lassen sie weder
abstürzen noch hängen (ein Durchgang ohne Rekursion, kein XML mit Dokumenttyp, also keine
Entitäten, die wachsen); Fuzzing mit fast-check prüft das. Verschlüsselte Fremdexporte erkennen sie
und lesen sie nicht, außer KeePass' KDBX 4 mit dem Master-Passwort und Bitwardens
passwortgeschütztem JSON mit dem Export-Passwort (unten). Bei KDBX: Die Bausteine (Argon2d/id,
AES-KDF, AES-256-CBC, ChaCha20, Salsa20, HMAC-SHA-256) stehen in `packages/crypto/src/kdbx.ts` auf
`@noble` mit Testvektoren, die Rahmung in `packages/core`. Kopf-Prüfsumme, Kopf-HMAC und jeder
HMAC-Block werden vor dem Entschlüsseln geprüft; die Kosten der Schlüsselableitung (Argon2 bis
1 GiB, 100 Durchläufe, 8 GiB Arbeit, 256 Lanes; AES-KDF bis 100 Millionen Runden) und die entpackte Größe
(64 MiB) haben Grenzen, damit eine böswillige Datei das Gerät nicht lahmlegt.

Bitwardens passwortgeschütztes JSON (K-502 Teil 4) liest der Client nach Bitwardens eigenem Code
(`bitwarden/clients`: `base-vault-export.service.ts`, `bitwarden-password-protected-importer.ts`;
`bitwarden/sdk-internal`: `kdf.rs`, `utils.rs`, `encrypted_json.rs`):

    material = PBKDF2-SHA256(passwort, salz, n, 32)                    (kdfType 0)
             | Argon2id(passwort, SHA-256(salz), t, m · 1024 KiB, p, 32) (kdfType 1)
    enc, mac = HKDF-Expand-SHA256(material, "enc", 32), HKDF-Expand-SHA256(material, "mac", 32)
    EncString = "2." iv "|" ct "|" HMAC-SHA256(mac, iv ‖ ct)          (ct = AES-256-CBC, PKCS#7)

Das Salz ist der Base64-Text der Datei als UTF-8, nicht seine Bytes. Die Bausteine stehen in
`packages/crypto/src/bitwarden.ts` auf `@noble`, mit Bitwardens eigenen Testvektoren und solchen
aus einem unabhängigen Generator; die Rahmung in `packages/core/src/import/bitwarden-protected.ts`.
Die Reihenfolge: erst die KDF-Parameter gegen die Grenzen, dann der Schlüssel, dann der HMAC des
Prüfwerts `encKeyValidation_DO_NOT_EDIT` (passt er nicht: `wrong-password`), dann der HMAC des
Inhalts (passt er nicht: `damaged`), beide in konstanter Zeit, und erst danach AES; das PKCS#7 sieht
also nur authentische Daten und taugt nicht als Orakel. Nur EncStrings vom Typ 2 zählen, Typ 0 ohne
HMAC endet als `unsupported` (E-17). Die Grenzen sind die Bereiche, die Bitwarden selbst importiert
(`password-protected-kdf-config.ts`, `kdf-config.ts`), `BITWARDEN_LIMITS`: PBKDF2 mit 5 000 bis
2 000 000 Iterationen, Argon2id mit 2 bis 10 Durchläufen, 16 bis 1 024 MiB und 1 bis 16 Threads.
Darunter schreibt kein Bitwarden eine Datei (`unsupported`), darüber endet sie, bevor gerechnet
wird (`too-costly`); im schlimmsten Fall (Argon2id mit 1 GiB und zehn Durchläufen) rechnet das
Gerät etwa anderthalb Minuten, ein Viertel mehr als die Obergrenze bei KDBX, und ein Handy mit
wenig Speicher kann daran scheitern.
Den kontobeschränkten Export, verschlüsselt mit dem Schlüssel des Bitwarden-Kontos, kann nur
dieses Konto öffnen: Er endet als `account-encrypted` mit der Bitte um einen passwortgeschützten
Export. Ein Export ist so sicher wie sein Export-Passwort; Kennwort liest ihn, schützt ihn aber
nicht.

**Wehrt ab:** E-17, E-18, E-21, E-23.

### P-20 Audit-Log

Jedes Ereignis ist ein Glied einer Hash-Kette (`hash = SHA-512/256(enc("kennwort/audit/v1",
vorgänger-hash, ereignis))`); Ereignisse, die ein Client auslöst (Export, Recovery,
Schlüsselwechsel, Zugriff im Notfall), signiert er. Clients merken sich den letzten Stand, der
Export für Prüfer enthält die Kette, und die Prüfung findet jede geänderte, fehlende oder
eingeschobene Zeile.

Ein Ereignis ist `enc("kennwort/audit-event/v1", firma, nr, zeit, wer, was, worum, signatur)`; die
Kette beginnt bei 32 Null-Bytes und hat je Firma eigene Nummern ab 0. Der Server schreibt selbst:
Anmeldung (jede neue Sitzung), die Sperre einer Herkunft nach einer Serie falscher Anmeldungen
(`sign-in-locked`; `wer` ist das Konto, `worum` der Weg: `passphrase`, `recovery` oder `delete`),
Einladung erstellt und angenommen, Tresor angelegt und gelöscht (`vault-deleted`, wenn er das
signierte `löschen` eines Verwalters speichert, P-06), eine geänderte Passphrase
(`passphrase-changed`, [P-03](#p-03-entsperren)) und die Schritte des Notfallzugriffs (P-14). Ein
Client signiert `sign("audit", firma, wer, was, worum)` mit seinem
Ed25519-Schlüssel (Handlungen: `export`, `recovery`, `key-rotation`, `emergency-access`, seit
K-307 Teil e `account-rekey` und `audit-export`); nach einer Erneuerung der Schlüssel (P-12) prüft `verifyAudit` eine
Handlung gegen jeden Schlüssel, den das Konto hatte; `worum` ist eine ID, die er einmal wählt, dieselbe Handlung mit derselben ID
zweimal gilt als wiederholt. Beim Export nennt `worum` auch Format und Umfang
(`format/umfang/export-ID`, P-19, `packages/core/src/audit/export-subject.ts`), so steht unter der
Signatur, wer was wann exportiert hat. Der Export des Protokolls selbst ist `audit-export` mit
`format/zeilen/export-ID` (`packages/core/src/audit/audit-export-subject.ts`); der Server nimmt ihn
wie `export` nur von Inhabern und Admins.

Text steht in jeder Zeile wohlgeformt und schon in NFC, sonst gilt die Zeile als fehlerhaft: So haben
dieselben Worte nur eine Form, und eine wiederholte Handlung lässt sich nicht hinter einer anderen
Schreibweise verstecken.

Die Prüfung (`verifyAudit`) meldet die erste Zeile, an der etwas nicht stimmt: andere Firma, Lücke in
den Nummern, falscher Vorgänger, geänderter Inhalt, fehlende oder falsche Signatur, wiederholte
Handlung. Weil der Server kein Geheimnis kennt, könnte er die ganze Kette neu berechnen; dagegen
hilft der Stand, den sich ein Client gemerkt hat: Ist die Kette kürzer, ist sie gekürzt, steht an
seiner Stelle ein anderer Hash, ist sie umgeschrieben.

`GET /api/audit` gibt Inhabern und Admins die Kette ihrer Firma als Export für Prüfer, in Seiten
von höchstens 500 Ereignissen: `?from=<Folgenummer>` nennt den Anfang, `?limit=` eine kleinere
Seite, und `next` in der Antwort die Folgenummer der nächsten Seite (`null` nach der letzten).
`?before=end` gibt stattdessen die neueste Seite, `?before=<Folgenummer>` die davor, und `previous`
nennt die Folgenummer für die nächstältere (`null` am Anfang der Kette). Wer die Kette vorwärts prüft,
liest alle Seiten und prüft sie am Stück. `POST /api/audit` nimmt eine signierte
Handlung eines Clients an, je Konto höchstens 1 000 in 24 Stunden (danach `429`).

**Die Seite „Protokoll“** (#184) liest rückwärts und prüft jede Seite für sich und an der Naht zur
nächstjüngeren (`packages/core/src/audit/stretch.ts`): Eine Zeile, die der Server mitten in einer Seite
oder genau zwischen zweien weglässt, ist eine Lücke; hört er vor der Nummer 0 auf, fehlt der Anfang.
Gefiltert wird nur auf dem Gerät, über die geprüften Zeilen; einen Filter am Server gibt es nicht, denn
eine Zeile, die er weglässt, sähe dann aus wie eine, die nicht passt. Länge und letzter Hash liegen
danach im Kontozustand (`auditSeen`), und die Seite lädt beim nächsten Mal mindestens bis dorthin: Ein
gekürztes oder neu berechnetes Log fällt auf jedem Gerät auf, das diesen Stand kennt. Dieser Vergleich
(`compareSeen`) läuft getrennt von der Kette: Weicht das Log vom gemerkten Stand ab, lädt und prüft die
Seite es trotzdem bis zur Nummer 0 und meldet beides, auch im JSON-Export (`problem` für die Kette,
`seenBefore` für den Vergleich). Ein eingespieltes Backup verdeckt so keine geänderte Zeile. Sehen zwei
Geräte bei gleicher Länge verschiedene Hashes, merkt sich das Zusammenführen einen Hash aus Nullen, den
kein Log hat. Auch ein längerer Stand ersetzt ihn nicht: Eine erkannte Gabelung meldet die Seite, bis
eine Person einen neuen Stand annimmt.

Von selbst kommt ein Stand nur in den Kontozustand, wenn die Prüfung nichts gefunden hat und das Log
den Stand fortsetzt, den das Konto in diesem Moment hat: Vor jedem Speichern holt das Gerät den
Kontozustand vom Server und vergleicht das Log mit dem Stand darin (`headToKeep` in
`apps/web/src/audit/audit-remember.ts`), auch wenn es selbst nichts Neues zu merken hat. Ein anderes Gerät
kann inzwischen mehr gesehen haben. Setzt das Log dessen Stand nicht fort, ersetzt das Gerät ihn nicht,
lädt das Log neu bis dorthin und meldet, was dann nicht passt. Dasselbe prüft es vor der Datei eines
Exports; lässt sich das Log dabei nicht noch einmal laden, gibt es keine Datei. Den Stand eines anderen
Geräts behält das Gerät danach auch selbst. Nicht abgewehrt: Der Server liefert dem Gerät einen älteren
Kontozustand (seine Frische beweist nichts, [P-03](#p-03-entsperren)) oder gar keinen. Dann erfährt es
vom neueren Stand nichts, und nur ein Gerät, das ihn schon gemerkt hat, bemerkt den Widerspruch. Zeigt
der Server ihm das gegabelte Log, meldet es die Gabelung und markiert sie im Kontozustand. Die anderen
Geräte melden sie, sobald sie diesen Kontozustand bekommen; auch den kann der Server ablehnen oder
zurückhalten. Hat eine Person inzwischen auf einem anderen Gerät einen neuen Stand angenommen, übernimmt
das Gerät diesen, statt weiter zu warnen. Hat es vor dem Öffnen
schon den längeren, gegabelten Stand übernommen (etwa beim Entsperren), fehlt ihm das Log zum
Vergleichen, und der längere gewinnt.

**Neuen Stand annehmen:** Nach einem eingespielten Backup passt das Log nie mehr zum gemerkten Stand. Ob
es ein Backup war oder ein Angriff, weiß nur, wer den Server betreibt. Ist die Kette selbst bis zur
Nummer 0 geladen und heil, bietet die Seite deshalb an, den Stand zu ersetzen, nach einem Dialog, der
sagt, was fehlt oder ersetzt sein kann, und zuerst nach dem Backup fragen lässt. `auditSeen` trägt dafür
den Zähler `accepted`: Beim Zusammenführen gewinnt der höhere, bei Gleichstand eine Gabelung, dann der
längere Stand. So setzt ein Gerät mit dem alten, längeren Stand die Entscheidung nicht zurück, und
danach fällt ein erneut gekürztes Log wieder auf. Hat ein anderes Gerät inzwischen einen anderen Stand
gespeichert, nimmt das Gerät nichts an und zeigt erst diesen. Nehmen zwei Geräte zugleich verschiedene
Logs an, ist das wieder eine Gabelung, sobald beide gleich lang sind; sonst gewinnt das längere. Die
Annahme gilt für ein Konto. Wer sie nach einem Angriff bestätigt, verliert die Meldung darüber.

**Unterschriften, die zu keinem bekannten Schlüssel passen** (`packages/core/src/audit/evidence.ts`):
Ein Gerät kennt nur Schlüssel mit Zertifikat unter einem bestätigten Wurzelschlüssel. Ein ehrliches Log
enthält auch andere: Wer seine Schlüssel zweimal erneuert, bevor jemand sie bestätigt, hat mit dem
mittleren unterschrieben, für den es nie ein Zertifikat gibt. Lässt sich ein Schlüssel belegen, zählt
er: Wer erst nach einem Wechsel des Wurzelschlüssels dazukam, erkennt den alten daran, dass der
bestätigte neue den Wechsel mitunterschrieben hat (F-14, `earlier-roots.ts`), und prüft damit auch
Zertifikate von davor. Das gilt nur für das Audit-Log, nicht für Rollen, Namen oder Tresore. Für alles
andere gilt: Schlüssel gehen nur vorwärts. Eine unpassende Unterschrift ist **falsch** und bleibt ein
Alarm, wenn

- das Log bis zu dieser Zeile schon eine Zeit erreicht hat, zu der der heutige Schlüssel des Kontos
  bestätigt war (plus 5 Minuten für die Uhren); es zählt die späteste Zeit bis dahin, eine
  zurückdatierte Zeile am Ende entgeht dem also nicht;
- davor eine Zeile des Kontos mit dem heutigen Schlüssel steht; oder
- die nächsten geprüften Zeilen des Kontos davor und danach denselben Schlüssel tragen.

Sonst ist sie **nicht prüfbar**: Die Zeile trägt ein Badge, die Prüfung nennt die Anzahl und wird nicht
grün, das JSON zählt die Nummern unter `unchecked` auf und sagt `whole: false`. Kommen ältere oder neuere
Seiten dazu, entscheidet das Gerät neu.

*Grenze:* Wer die Kette neu berechnet, kann eine gefälschte Handlung an eine Stelle vor dem heutigen
Zertifikat setzen oder das Zertifikat zurückhalten. Dann steht sie dort als „nicht prüfbar“, nie als
geprüft; hatte das Konto das Log schon gesehen, fällt zudem der Stand auf.

Vor der Datei eines Exports sucht das
Gerät sein `audit-export` im nachgeladenen Log, mit den Mitgliedern von jetzt, falls jemand gerade seine
Schlüssel erneuert hat. Wird das Konto währenddessen gesperrt, entsteht hier wie beim Export der
Einträge keine Datei. Bestätigt der Server es nur, ohne es einzutragen, gibt es
keine Datei.

**Was die Kette nicht beweist:** Zeilen ohne Signatur schreibt der Server selbst; er kann ein Ereignis
von Anfang an weglassen, erfinden oder mit falscher Zeit eintragen. Neue Ereignisse kann er
vor jedem Gerät zurückhalten, das den Stand mit ihnen nicht kennt, auch wenn ein anderes Gerät des
Kontos sie gesehen hat (älterer Kontozustand, siehe oben), und zwei Konten verschiedene Logs zeigen:
Die Konten vergleichen ihre Stände nicht untereinander. Die Seite sagt das unter „Was die Prüfung nicht
beweist“.

Umgesetzt in `packages/core/src/audit/` (Kette, Signatur, Prüfung am Stück und in Seiten, Dateien;
Mutation-Tests bei 100 %), `apps/web/src/audit/` (die Seite) und `apps/server/src/audit/` (Tabelle `audit_events`, Routen).

**Wehrt ab:** E-23.

### P-21 Sync

Der Server speichert je Eintrag die Geheimtexte mit Version; Clients laden Änderungen per SSE und
schreiben mit der Version, von der sie ausgingen. Konflikte löst der Client: Beide Stände bleiben
erhalten, Felder werden zusammengeführt, bei Widerspruch gewinnt keiner stillschweigend. Eine
Warteschlange hält Änderungen, solange das Gerät offline ist. Jede Antwort des Servers wird nach
[P-06](#p-06-mitgliedschafts-log) und [P-09](#p-09-eintrage-speichern-und-lesen) geprüft, bevor sie
den lokalen Stand ändert.

Einträge, ihre Versionen und den Live-Strom gibt der Server nur an Konten, die nach dem
gespeicherten Mitgliedschafts-Log gerade Mitglied des Tresors sind; neue Versionen nimmt er nur von
Mitgliedern mit der Rolle „bearbeiten“ oder „verwalten“. Sonst könnten Kollegen ohne Zugriff
sehen, wie viele Einträge ein Tresor hat und wann sie sich ändern, oder mit Versionen, die jeder
Client verwirft, die nächste echte Änderung blockieren. Ein offener Live-Strom prüft die
Mitgliedschaft vor jeder Meldung und jedem Ping erneut und endet, sobald jemand entfernt wurde oder
seine Zeit abgelaufen ist. Der Stand-in (`packages/core/src/standin/`) prüft dasselbe und nimmt
Log-Einträge wie der Server: Er läuft `verifyLog` mit dem Wurzelschlüssel, den Zertifikaten und der
Uhr der Firma, die man ihm gibt, nimmt die Genesis nur von dem Konto, das den Tresor angelegt hat,
will danach einen Verwalter nach seiner Uhr, nimmt einen
Schlüsselwechsel nur mit dem neuen Schlüssel für genau die Mitglieder und Versionen nur in der
aktuellen Epoche (P-11); der gemeinsame Vertrag (`sync/test/contract.ts`) hält beide
gleich.

Zusammenführen heißt dreiseitig gegen den Stand, von dem die Änderung ausging: Was nur eine Seite
geändert hat, gilt; haben beide dasselbe Feld unterschiedlich geändert, bleibt der Wert, der schon
auf dem Server liegt, und der eigene kommt in die früheren Werte des Eintrags. Hat die eigene Seite
dabei Name oder Art des Felds geändert, bleibt das eigene Feld als eigenes Feld daneben stehen;
Titel und Typ der eigenen Seite kommen in die früheren Werte. Tags beider Seiten bleiben, entfernt
wird, was eine Seite entfernt hat. So geht beim Abgleich nichts verloren. Die früheren Werte
kürzt erst eine spätere Änderung auf einem Gerät auf die zehn neuesten je Feld, der Abgleich selbst
nie.

Fehlt in einer Antwort des Servers ein Eintrag, den das Gerät kennt, meldet der Client das als
verborgenen Eintrag (E-15), eine ältere Version als die bekannte als zurückgespielten Stand (E-13); Löschen geschieht nur über einen signierten Grabstein ([P-09](#p-09-eintrage-speichern-und-lesen)). Was der Client
ablehnt, sammelt ein Abgleich über alle Abrufe, auch die nach einem Konflikt.

Über HTTP (alle Routen brauchen eine Sitzung und sehen nur Tresore der eigenen Firma):

| Route | Zweck |
| --- | --- |
| `POST /api/vaults` | Tresor anlegen; die ID wählt der Client, eine vergebene ID ist vergeben (409) |
| `GET /api/vaults/:id/records` | die neueste Version jedes Eintrags |
| `GET /api/vaults/:id/entries/:entry/versions` | alle Versionen eines Eintrags |
| `PUT /api/vaults/:id/records` | nur als nächste Version; sonst 409 mit dem aktuellen Stand; über einem Grabstein nur ein Grabstein, sonst 409 `deleted` |
| `GET /api/vaults/:id/events` | SSE: `ready`, dann je neue Version `record` mit Eintrag und Version |

Mit einem Grabstein ([P-09](#p-09-eintrage-speichern-und-lesen)) löscht der Server alle früheren
Versionen des Eintrags und seine Freigaben ([P-10](#p-10-einzelnen-eintrag-teilen)); der Grabstein
selbst bleibt, damit jedes Gerät ihn sieht. Eine Freigabe für einen gelöschten Eintrag nimmt er
nicht an. Dieselbe Regel gilt im Server-Ersatz, der Vertrag (`sync/test/trash-contract.ts`) hält
beide gleich.

Jede neue Version meldet der Server außerdem auf dem Strom des Kontos
([P-24](#p-24-mitteilungen-und-web-push)) an die Mitglieder des Tresors, als `vault` mit der
Tresor-ID: Eine offene App hält so einen Strom für alle Tresore statt einen je Tresor, holt den
genannten Tresor und prüft ihn wie bei jedem Abruf. Kommt der Strom nach einer Unterbrechung zurück,
holt sie alle.

Der Server prüft nur, was er ohne Schlüssel prüfen kann: die Firma, Mitgliedschaft und Rolle nach
dem gespeicherten Log, die Epoche, die nächste Versionsnummer, dass der Autor eines Eintrags die
angemeldete Person ist, dass auf einen Grabstein nur ein Grabstein folgt, und höchstens 1 MiB je
Eintrag (die Anfrage, wie sie übertragen wird, der verschlüsselte Inhalt also rund 780 KB; darüber
`413`). Jedes Feld aus Bytes ist begrenzt, ohne eigene Länge auf 1 MiB, und keine Anfrage an
irgendeine Route ist größer als 2 MiB. Weil er auf einen Grabstein hin löscht, prüft er an ihm auch
die Signatur, mit dem öffentlichen Schlüssel, den er für das Konto des Autors hält (403 sonst): Eine
Sitzung allein, etwa ein gestohlenes Token ohne die Schlüssel des Kontos, löscht nichts. Die
Signatur jeder anderen Version prüfen weiter nur die Clients. Was eine Firma und ein Konto speichern
dürfen, hat Obergrenzen ([Grenzen](verwaltung.md#grenzen)): Tresore je Firma und je Konto, Versionen
je Eintrag und der Speicher aller Einträge der Firma. Über einer Obergrenze antwortet der Server mit
`403` und `{"error": "limit", "limit": …}` (`vaults`, `account-vaults`, `versions`, `storage`); der
Client lässt die Änderung in der Warteschlange und nennt der Person die Grenze. Sicherheit geht vor
Kontingent: Die erste Version eines Eintrags in einer neueren Epoche, also das Neuschreiben nach
einem Schlüsselwechsel (P-11), nimmt der Server über beide Grenzen hinaus an, einmal je Eintrag und
Epoche, und zählt sie mit. Sonst bliebe ein Eintrag mit dem Schlüssel lesbar, den eine
ausgeschiedene Person noch hält. Weil ein Verwalter beliebig viele Epochen beginnen kann, hat die
Ausnahme eine Decke: das Doppelte der Speicher-Grenze der Firma, darüber `storage` wie sonst. Auch
das endgültige Löschen eines bestehenden Eintrags (Grabstein) blockieren diese Grenzen nicht, weil
dabei frühere Versionen wegfallen und Platz frei wird. Ein Ereignis sagt nur, dass es Neues gibt;
der Client holt den Eintrag und prüft ihn wie jeden anderen. Ein Test liest die Datenbank und findet
keinen Klartext.

Umgesetzt in `packages/core/src/sync/` (Zod-Schemas für Einträge, Log-Einträge und Zertifikate,
Warteschlange, Zusammenführen, Server-Ersatz im Speicher, HTTP und SSE), mit Mutation-Tests bei
100 %, und `apps/server/src/sync/` (Tabellen `vaults` und `entry_records`, Routen, Live-Ereignisse).

Ein **Server-Ersatz** (`packages/core/src/standin/`) bietet dieselbe Sync-API als `fetch`, der
alles im Speicher hält, Live-Ereignisse eingeschlossen; damit laufen Client-Tests ohne Server, und
später die Demo (K-706). Eine Vertrags-Testreihe (`sync/test/contract.ts`) läuft gegen den Ersatz
und gegen den echten Server, mit Status und Antwort jeder Anfrage; weicht einer ab, schlägt sie
fehl. Seitdem antwortet der Server auch auf unbekannte Routen mit JSON.

**Wehrt ab:** E-13, E-15.

### P-22 Offline-Kopie

Die Web-App entsperrt und liest auch ohne Server (K-308 Teil b). Dafür hält jedes Gerät eine Kopie
in IndexedDB (Datenbank `kennwort-offline`), und zwar nur, was ohnehin verschlüsselt ist oder der
Server sowieso hat:

| Schlüssel in der Kopie | Inhalt | Geschrieben |
| --- | --- | --- |
| `account` | Konto-ID, zu der die Kopie gehört | beim Öffnen eines Kontos |
| `keys` | Konto-Salt, AK verpackt unter Passphrase und Recovery Key, Schlüsselblock, Kontozustand (alles F-01 unter AK bzw. den Entsperr-Schlüsseln) | nach jedem Entsperren mit Server, nach einer neuen Passphrase auf diesem Gerät und sobald ein offenes Gerät von einer auf einem anderen erfährt ([P-03](#p-03-entsperren)); nur, wenn der Kontozustand mit diesem AK aufgeht |
| `state` | der Kontozustand, wie dieses Gerät ihn zuletzt kannte (F-01 unter AK, Zweck `account-state`, mit Zähler) | nach dem Entsperren und nach jedem Schreiben des Kontozustands |
| `read:<pfad>` | die Antworten des Servers auf Tresorliste, Log und verpackte Tresor-Schlüssel je Tresor, Firma mit ihrem signierten Namen, Mitglieder (der Name nur im signierten Zertifikat) und Freigaben | bei jeder Antwort 200 auf diese Abrufe |
| `records:<tresor>` | je Eintrag der Datensatz mit der höchsten Version, die die Prüfung nach P-09 bestanden hat, so verschlüsselt, wie der Server ihn schickt | nach jedem Abruf und Schreiben |
| `synced` | wann die Tresorliste zuletzt vom Server kam | mit der Tresorliste |

Nie in der Kopie: Passphrase, Secret Key (der liegt wie bisher im `localStorage`, Projektplan,
Entscheidungen), AK, private Schlüssel, Tresor- oder Eintrags-Schlüssel und Klartext eines Eintrags.
Lesbar darin sind die signierten Namen von Firma und Mitgliedern: Ohne sie passten die Unterschriften
von Richtlinie und Zertifikaten nicht mehr. Einen Namen, den der Server unsigniert mitschickt, lässt das
Gerät weg. Ein Playwright-Test durchsucht die Kopie nach Titel, Benutzername,
Passwort und Website eines Eintrags, dem Tresor-Namen, Passphrase, Secret Key und Recovery Key.

Ablauf:

1. **Entsperren mit Server**: wie in [P-03](#p-03-entsperren). Danach legt das Gerät den Kontozustand
   des Servers mit dem eigenen aus `state` zusammen (`mergeStates`, der höhere Stand gewinnt) und
   speichert `keys` und `state`. Widersprechen sich beide (anderer Wurzelschlüssel, anderes Bündel,
   anderer Hash an derselben Stelle eines Logs), behält das Gerät seinen eigenen Stand; was dann nicht
   zu ihm passt, lehnen die Prüfungen der Tresore ab. Ebenso beim Entsperren mit dem Recovery Key
   ([P-12](#p-12-recovery-kit)). Was es in `state` ablegt, beim Entsperren wie nach jedem Schreiben
   des Kontozustands, führt es mit dem dort vorhandenen zusammen, unter dem höheren Zähler, ein Tab
   nach dem anderen (Web Locks): Ein Speichern, das erst nach einem neueren endet, oder ein anderer
   Tab, dem der Server noch den älteren Stand liefert, nimmt nichts zurück.
2. **Entsperren ohne Server**: Bekommt die Anmeldung gar keine Antwort (nicht: eine Ablehnung), leitet
   das Gerät aus Passphrase und Secret Key wie in F-05 ab, öffnet AK aus `keys`, den Schlüsselblock
   und den Kontozustand aus `state`. Eine falsche Passphrase scheitert wie online an der AAD.
   Nennt `state` den verpackten AK aus `keys` als abgelöst ([P-03](#p-03-entsperren)), öffnet er
   ebenfalls nicht, und das Gerät meldet eine falsche Passphrase.
   Aus derselben Ableitung behält es den Anmelde-Schlüssel ([P-02](#p-02-anmelden)) im Speicher, nie
   die Passphrase; beim Sperren überschreibt es ihn wie AK. Ein Token gibt es bis dahin nicht.
3. **Lesen ohne Server**: Die Tresore lädt die App aus `read:<pfad>` und prüft sie genau wie die
   Antworten des Servers (`verifyLog` gegen den Kontozustand, Bindung des Tresor-Schlüssels,
   Zertifikate gegen den gepinnten Wurzelschlüssel). Die Einträge holt sie aus `records:<tresor>`
   und prüft jeden Datensatz nach P-09. Die Kopie ist für den Client nur ein weiterer Server, dem er
   nicht vertraut.
4. **Nur lesen**: Solange der Server nicht antwortet, zeigt die App „Offline – nur lesen“ mit der
   Zeit des letzten Abgleichs und bietet weder Anlegen, Bearbeiten, Löschen, Favorit noch Teilen an. Eine
   Warteschlange für Änderungen ohne Server baut die Web-App nicht.
5. **Wieder online**: Sobald der Browser eine Verbindung meldet und sonst alle 30 Sekunden versucht
   die App den Server. Wurde ohne Server entsperrt, meldet sie sich mit dem Anmelde-Schlüssel an
   (`signInWithLoginKey`), legt den Kontozustand des Servers mit dem eigenen zusammen und überschreibt
   den Anmelde-Schlüssel. Dann lädt sie alle Tresore neu, mit allen Prüfungen.

**Zurückspielen**: Eine alte Kopie hilft einem bösartigen Server nicht, das Gerät zurückzuwerfen.
Der Kontozustand in `state` ist unter AK versiegelt, der Server kann ihn weder lesen noch fälschen,
und er geht in jeden Kontozustand ein, den der Server liefert: Ein kürzeres Log oder ein anderer Hash
an bekannter Stelle bleibt ein Angriff (E-07), auch wenn der Server einen älteren Kontozustand
ausliefert. Ein Tresor, den das Gerät neu öffnet, zieht seine Einträge zuerst aus `records:<tresor>`
und dann vom Server: Eine ältere Version als die gespeicherte meldet es als zurückgespielt (E-13),
einen fehlenden Eintrag als verborgen (E-15). In `records:<tresor>` kommt nur, was die Prüfung nach
P-09 besteht, und je Eintrag nur eine höhere Version in keiner älteren Epoche
([P-11](#p-11-austritt-und-schlusselwechsel)); ein gefälschter Datensatz kann also nicht ersetzen,
wogegen das Gerät prüft, und eine Version, die ein vom Wechsel ferngehaltenes Mitglied unter dem
alten Schlüssel geschrieben hat, verdrängt die neu verschlüsselte nicht. Geprüft wird unter dem Schlüssel der Epoche des Datensatzes:
Nach einem Schlüsselwechsel ([P-11](#p-11-austritt-und-schlusselwechsel)) bleibt auch eine
Version, die noch nicht neu verschlüsselt ist, in der Kopie und offline lesbar, und die
Tresor-Schlüssel aller Epochen kommen wie online aus `read:<pfad>`.

**Schlüssel erneuert** ([P-12](#p-12-recovery-kit)): Das Gerät, das erneuert, löscht die Kopie und
legt `keys` und `state` unter den neuen Schlüsseln neu an; was die alten Schlüssel öffneten, liegt
danach nicht mehr auf ihm.

**Sperren und Abmelden**: Sperren lässt die Kopie liegen – sie ist verschlüsselt und genau das, was
das Entsperren ohne Server braucht. „Dieses Gerät abmelden“ löscht sie ganz, ebenso das Öffnen eines
anderen Kontos auf dem Gerät. Ohne IndexedDB (manche private Fenster) hält das Gerät keine Kopie und
braucht den Server wie zuvor.

Restrisiko:

- Wer das Gerät hat, hat die Kopie und den Secret Key; er muss weiter die Passphrase raten, und das
  offline, ohne die Sperre des Servers nach fünf Fehlversuchen (P-02). Argon2id (F-05) bremst ihn. Das ist
  dasselbe wie bei 1Password und Bitwarden, die ihre Daten ebenso verschlüsselt auf dem Gerät halten.
- Was die Kopie zeigt, ist der Stand des letzten Abgleichs: Ein Eintrag, den jemand seitdem geändert
  hat, oder ein Zugriff, den ein Verwalter seitdem entzogen hat, ist auf diesem Gerät bis zum
  nächsten Abgleich noch in der alten Fassung lesbar. Entziehen schützt ohnehin erst mit einem
  Schlüsselwechsel vor dem, was jemand schon hatte (P-11).
- Wird dieses Gerät von einem anderen abgemeldet, löscht das die Kopie erst, wenn dieses Gerät selbst
  abgemeldet wird; sie bleibt verschlüsselt.
- Hat sich die Passphrase auf einem anderen Gerät geändert, passt der Anmelde-Schlüssel aus der
  alten Kopie nicht mehr: Die App bleibt offline, bis man sperrt und mit der neuen Passphrase
  entsperrt. Nach der ersten Ablehnung überschreibt sie den Anmelde-Schlüssel und versucht es nicht
  weiter, sonst verbrauchten ihre Versuche alle 30 Sekunden die fünf Fehlversuche dieses Geräts
  (P-02) und schrieben der Person eine Mitteilung.

Umgesetzt in `apps/web/src/offline/` (Kopie in IndexedDB, `fetch` mit der Kopie dahinter, Hinweis,
erneuter Versuch), `apps/web/src/session/offline-unlock.ts`, `packages/client/src/entries/entry-store.ts`
(mit Web-App und Extension geteilt; die Kopie gibt nur die Web-App hinein, die Extension hat keine)
und `packages/core/src/auth/sign-in.ts` (`signInWithLoginKey`, „unreachable“ für keine Antwort).

**Wehrt ab:** E-07, E-13, E-15.

### P-23 Sicherheits-Übersicht und Datenleck-Prüfung

Die Seite „Sicherheit“ (K-603) zeigt schwache, mehrfach verwendete und geleakte Passwörter, die
Einträge mit Änderungs-Markierung (P-11) und die Einträge, die in höchstens 30 Tagen ablaufen
(P-09, Ablaufdatum), dazu für Inhaber und Admins einen Monatsbericht.
Schwach, mehrfach und bald ablaufend rechnet das Gerät wie unter „Zum Ändern“ aus den entschlüsselten Einträgen im
Speicher aus (`apps/web/src/entries/to-change.ts`); dafür geht nichts hinaus. Geprüft werden die
Passwörter der eigenen Tresore, nicht die mit dem Konto geteilten Einträge.

**Datenleck-Prüfung** nach dem k-Anonymitäts-Verfahren von Pwned Passwords
(haveibeenpwned.com/API/v3, „Searching by range“):

```text
h       = SHA-1(UTF-8(passwort, wie gespeichert))       40 Hex-Zeichen, groß
präfix  = h[0..5)                                       geht hinaus
suffix  = h[5..40)                                      bleibt auf dem Gerät
anfrage = GET /api/pwned/<präfix>                       an den eigenen Kennwort-Server
server  = GET <KENNWORT_PWNED_URL><präfix>, Add-Padding: true
antwort = { range: "SUFFIX:ANZAHL\r\n…" }               Polsterzeilen mit ANZAHL 0
treffer = Zeile mit suffix und ANZAHL > 0
```

1. **Aus, bis die Person sie einschaltet.** Die Wahl steht als `leakCheck: { on, at }` im
   Kontozustand, versiegelt unter AK (Schlüsselhierarchie); zwischen Geräten gilt die spätere Wahl,
   bei gleicher Zeit „aus“. Eine neue Wahl trägt die jetzige Zeit, mindestens aber eine Millisekunde
   nach der bisherigen (`nextChoice`): Auch wenn die Uhr des Geräts, das sie einschaltete, vorging,
   gilt das spätere „aus“ auf allen Geräten. Je Person statt je Firma, weil eine Firmen-Einstellung in der signierten
   Richtlinie (F-07) ein neues Format bräuchte, und eine unsignierte der Server einschalten könnte,
   um Präfixe zu sammeln, die er nie sehen sollte. Solange sie aus ist, geht keine Anfrage hinaus
   (`createLeakCheck` gibt `off` zurück, ohne zu fragen; Test in `packages/core` und Playwright).
   Vor jedem Schub fragt die Prüfung erneut, ob sie noch an ist: Wird sie mitten im Lauf
   ausgeschaltet, geht kein weiterer Präfix hinaus.
2. **Nur fünf Hex-Zeichen.** Das Gerät schickt je verschiedenem Präfix eine Anfrage, sortiert und
   höchstens vier zugleich: Die Reihenfolge verrät nicht, zu welchem Eintrag ein Präfix gehört. Der
   Server nimmt nur genau fünf große Hex-Zeichen (`isRangePrefix`), alles andere beantwortet er mit
   400, ohne den Dienst zu fragen.
3. **Über den eigenen Server.** Der Browser spricht nur mit seinem Kennwort-Server; die CSP der
   Web-App braucht für `connect-src` keinen fremden Host, und Have I Been Pwned sieht die Adresse
   des Servers statt der Person (Entscheidungen im Projektplan). Der Server fragt mit
   `Add-Padding: true`, damit jede Antwort etwa gleich groß ist, und reicht die Antwort samt
   Polsterung unverändert weiter, wenn sie sich als Bereich lesen lässt (`parseRange`), sonst 502;
   er liest höchstens 1 MiB und bricht eine längere Antwort ab, statt sie im Speicher zu sammeln.
   Er hält sie eine Stunde im Speicher (höchstens 10 000), nie auf der Platte, und schreibt den
   Pfad als `/api/pwned/:prefix` ins Log. Je Konto nimmt er 1200 Anfragen in zehn Minuten.
   Mit `KENNWORT_PWNED_URL` trägt der Betreiber einen Spiegel ein, mit `off` schaltet er die
   Prüfung für alle ab (404).
4. **Vergleich auf dem Gerät.** Das Gerät liest den Bereich selbst noch einmal, lässt Zeilen mit
   Anzahl 0 weg und vergleicht die Suffixe; die Bereiche behält es je Präfix im Speicher, bis das
   Konto sperrt.

**Monatsbericht**: Inhaber und Admins (nach ihrem Zertifikat, wie beim Export) sehen ihn, solange
der Monat in `reportSeen` (Kontozustand, `YYYY-MM` in UTC) älter ist als der jetzige. Er zählt je
Tresor Einträge, schwache, mehrfache, geleakte und markierte, ohne Titel: Titel können selbst
vertraulich sein und stehen in den Listen darunter für den, der handelt. „Gelesen“ schreibt den
Monat in den Kontozustand. Zugestellt per Push oder Mail wird er mit K-602.

Was der Präfix verrät: Fünf Hex-Zeichen teilen alle SHA-1-Hashes in 16⁵ = 2²⁰ ≈ 1 Million
Bereiche; zu jedem gehören rund 800 bis 1000 geleakte Passwörter und unzählige unbekannte. Ein Präfix allein nennt kein Passwort. Wer aber ein Passwort schon vermutet, kann mit
dem Präfix prüfen, ob die Vermutung passen könnte (eine von einer Million fällt durch).

Restrisiko:

- Der Kennwort-Server und der Dienst sehen, welche Präfixe abgefragt werden, der Server auch von
  welchem Konto und wann. Fragt ein Konto direkt nach dem Speichern eines Eintrags einen neuen
  Präfix ab, kann der Server Präfix und Eintrags-ID zeitlich verbinden; ein Präfix bleibt dennoch
  einer von einer Million Bereichen.
- Ein bösartiger Server kann Treffer verschweigen oder erfinden. Verschwiegen fehlt die Warnung,
  wie ohne Prüfung; erfunden ändert jemand ein Passwort, das nicht geleakt war. Er erfährt dabei
  nichts über die Passwörter. Gegen den Dienst selbst schützt nur ein eigener Spiegel.
- Wie bei jedem Passwort im Speicher (P-03): Malware auf dem entsperrten Gerät ist außerhalb des
  Modells.

Umgesetzt in `packages/crypto/src/pwned.ts` (SHA-1, Präfix und Suffix; Testvektoren aus FIPS 180-4
und `node:crypto`), `packages/core/src/leaks/` (Bereich lesen, Prüfung mit Speicher, Mutation-Tests
bei 100 %), `packages/core/src/account/security-prefs.ts` (Wahl und Monat im Kontozustand),
`apps/server/src/pwned/` (Weiterleitung, Grenze, Speicher) und `apps/web/src/security/` (Seite,
Listen, Bericht, „Jetzt ändern“ über `packages/client/src/entries/change-password.ts`).

**Wehrt ab:** E-14.

### P-24 Mitteilungen und Web-Push

Kennwort sagt Bescheid, wenn für eine Person etwas zu tun ist (K-602): in der App immer, auf Wunsch
auch als Push auf ihre Geräte. Der Server schreibt eine Mitteilung nur aus Ereignissen, die er
ohnehin bearbeitet, und nur mit dem, was er ohnehin weiß:

| Art | Wer sie bekommt | Betreff | Ausgelöst von |
| --- | --- | --- | --- |
| `access-requested` | die Verwalter des Tresors (gespeichertes Log), nur bei einer neuen Anfrage, nicht bei jeder Wiederholung | Tresor-ID | wer anfragt |
| `vault-added` | wer aufgenommen wurde (Eintrag `add` im Log) | Tresor-ID | der Verwalter |
| `vault-renamed`, `vault-deleted` | die übrigen Mitglieder des Tresors (Eintrag `rename` oder `delete` im Log) | Tresor-ID | der Verwalter |
| `share-received` | wem ein Eintrag zum ersten Mal geteilt wurde | Eintrags-ID | wer teilt |
| `invitation-accepted` | wer die Einladung erstellt hat | Einladungs-ID | das neue Konto |
| `member-renewed` | Inhaber und Admins (sie bestätigen die neuen Schlüssel) | Konto-ID | das Konto |
| `root-changed` | alle Konten der Firma (sie bestätigen den Wechsel, P-07) | – | der Inhaber |
| `emergency-requested` | der Gebende (er kann in der Wartezeit widersprechen, P-14) | – | die Vertrauensperson |
| `emergency-answered` | die Vertrauensperson (Widerspruch oder frühere Freigabe) | – | der Gebende |
| `emergency-granted` | die Vertrauensperson (nur bei der ersten Freigabe, nicht bei einer Erneuerung) | – | der Gebende |
| `account-recovered` | wessen Konto ein Inhaber wiederhergestellt hat (P-13) | – | der Inhaber |
| `link-opened` | wer den Einmal-Link erstellt hat | Link-ID (nicht die Abruf-ID) | – |
| `security-report` | (reserviert für den Monatsbericht aus [P-23](#p-23-sicherheits-ubersicht-und-datenleck-prufung); den rechnet das Gerät selbst aus, der Server schreibt die Art noch nicht) | – | – |
| `member-enrolled` | Inhaber und Admins (sie vergleichen den Code, [P-25](#p-25-anmeldung-uber-openid-connect)) | Konto-ID | das neue Konto |
| `update-available` | Inhaber und Admins jeder Firma auf dem Server, einmal je Release | – | – |
| `backup-failed`, `backup-old` | Inhaber und Admins jeder Firma auf dem Server, einmal je Störung: das automatische Backup ist gescheitert oder das letzte älter als die Frist | – | – |
| `new-device` | die Person selbst, einmal je Gerät, das ihr Konto noch nicht kannte ([P-04](#p-04-neues-gerat)) | – | – |
| `sign-in-failed` | das Konto, an dem eine Herkunft die Grenze der Fehlversuche erreicht hat ([P-02](#p-02-anmelden)); keine neue, solange eine ungelesen ist | – | – |

Eine Mitteilung ist eine Zeile mit Art, Betreff-ID, Auslöser-ID, Zeit und „gelesen“. Namen von
Tresoren und Einträgen kennt der Server nicht (sie sind verschlüsselt, P-15), und auch Namen, die er
kennt, etwa die Bezeichnung einer Einladung, schreibt er nicht hinein. Der Client setzt die Namen aus
dem ein, was er selbst geladen und geprüft hat; eine ID, die er nicht kennt, bleibt namenlos
(„Jemand“, „einen Tresor“). Ein Konto, das die Firma verlassen hat, ein Konto einer anderen Firma
und wer das Ereignis selbst ausgelöst hat, bekommen nichts. Jedes Konto behält die neuesten 200;
damit niemand mit Wiederholungen ältere Zeilen verdrängt, etwa eine Bitte um Notfallzugriff, die in
der Wartezeit gesehen werden muss, schreibt eine wiederholte Zugriffsanfrage keine neue Zeile, und
von `sign-in-failed`, die jeder Fremde auslösen kann, gibt es höchstens eine ungelesene.
„Zum Ändern“ rechnet nur das Gerät aus (K-306 Teil 5); davon erfährt der Server nichts, also auch
keine Mitteilung.

**Live**: `GET /api/notifications/events` ist ein SSE-Strom je Konto wie der Sync (P-21). Er sagt
nur `notification`, nie was; die App lädt die Liste dann über ihre Sitzung. Ohne Strom lädt sie alle
fünf Minuten. Bringt der Strom eine neue Mitteilung zu einem Tresor (`vault-added`, `vault-renamed`,
`vault-deleted`), lädt die Web-App auch die Tresore neu und prüft ihre Logs wie bei jedem Laden; so erscheint ein neuer Name oder ein gelöschter Tresor bei allen Mitgliedern
sofort, ohne dass die Mitteilung selbst etwas entscheidet. Derselbe Strom sagt `vault` mit der ID
eines Tresors, in dem das Konto Mitglied ist und der eine neue Version eines Eintrags hat
([P-21](#p-21-sync)); mehr als die ID steht nicht darin.

**Web-Push** (RFC 8030, VAPID nach RFC 8292): Ein Gerät schaltet Push nur nach einem Klick ein; erst
dann fragt der Browser nach der Erlaubnis für Mitteilungen. Es abonniert beim Push-Dienst seines
Browsers (Google, Mozilla, Apple, Microsoft) mit dem öffentlichen VAPID-Schlüssel des Servers und
schickt dem Server nur die Adresse des Abos. Der Server schickt an diese Adresse einen **leeren
Push**: keinen Inhalt, keine Art, keine ID, nur `TTL` (ein Tag), `Urgency: normal`, das feste
`Topic: kennwort` und das VAPID-JWT (ES256, `aud` ist die Herkunft des Push-Dienstes, `exp` zwölf
Stunden). Der Service Worker zeigt dafür immer denselben Text („Neue Mitteilung in Kennwort“, in der
Sprache des Browsers, aus den Paraglide-Texten beim Bauen eingesetzt) und öffnet bei einem Klick die
Mitteilungen der App. Was passiert ist, holt die App erst nach dem Entsperren über ihre Sitzung.

Entscheidung: kein verschlüsselter Inhalt nach RFC 8291. Ein Push-Dienst sieht ohnehin, wann und an
welches Gerät etwas geht; mit Inhalt sähe er dazu dessen Länge, und der Server bräuchte ECDH über
P-256, HKDF und AES-GCM nur für ein paar Bytes, die die App ohnehin über ihre Sitzung holt. Leer
braucht es kein Paket und keine Testvektoren. VAPID signiert WebCrypto im Server (`crypto.subtle`,
ECDSA P-256 mit SHA-256); dessen Ausgabe r‖s ist genau die Form, die JWS verlangt.

Den VAPID-Schlüssel erzeugt der Server beim ersten Start und legt ihn in seiner Datenbank ab
(`server_keys`). Er sagt den Push-Diensten nur, welcher Server schickt; er öffnet nichts.

Was ein Push-Dienst sieht: die Adresse des Geräts (die er selbst vergeben hat), die Adresse und
den öffentlichen Schlüssel des Servers, den Absender aus `KENNWORT_PUSH_SUBJECT`, Zeitpunkt und
Häufigkeit der Pushes. Er sieht nicht, wer etwas getan hat, was und in welchem Tresor.

Der Server schickt nur an Push-Dienste der üblichen Browser (`fcm.googleapis.com`,
`*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`, weitere über
`KENNWORT_PUSH_HOSTS`), nur über HTTPS auf dem Standard-Port und ohne Weiterleitungen; eine Adresse,
die ein Client schickt, kann ihn so nicht in sein eigenes Netz rufen lassen (SSRF). Ein Konto hat
höchstens 20 Abos. Ein Abo gehört zur Sitzung, die es gespeichert hat: Ist die Sitzung zu Ende
(abgemeldet, ersetzt, Konto ausgetreten oder neue Schlüssel), löscht der Server das Abo beim
nächsten Push, statt zu schicken. Antwortet der Push-Dienst mit 404 oder 410, hat er das Abo
verworfen, und der Server löscht es auch. Welche Arten als Push gehen, wählt jede Person je Art
(`/api/notifications/preferences`, ohne Wahl alle); in der App erscheinen immer alle.

Die Content Security Policy und die Prüfung des Service Workers (P-16) bleiben, wie sie sind: Das
Abo spricht der Browser selbst mit dem Push-Dienst ab, die Seite lädt nichts von dort. `sw.js`
bekommt `push` und `notificationclick` dazu und bleibt reproduzierbar (K-408).

**Mail** baut K-602 nicht: Der Server kennt keine Mail-Adressen (Konten haben nur IDs), sie kämen
als neue persönliche Daten mit Bestätigung und einem SMTP-Client dazu. Steht in der Bauliste unter
„Zurückgestellt“.

Restrisiko:

- Eine Mitteilung ist das Wort des Servers, kein Beweis. Ein bösartiger Server kann Mitteilungen
  weglassen, erfinden oder zu spät schicken. Darum handelt die App nie auf eine Mitteilung hin; sie
  führt nur zur Seite, auf der der Client selbst prüft (Mitglieder, Log, Notfall). Gerade eine Bitte
  um Notfallzugriff kann ein bösartiger Server verschweigen, in der Mitteilung wie im Hinweis über
  jeder Seite; das ist das Restrisiko von P-14 (die Wartezeit setzt nur der Server durch), das
  Mitteilungen nicht größer und nicht kleiner machen.
- Wer die Datenbank hat, hat den VAPID-Schlüssel und die Push-Adressen und kann leere Pushes an die
  Geräte schicken: „Neue Mitteilung“ ohne Inhalt, lästig, nicht gefährlich.
- Ein Push-Dienst lernt aus Zeitpunkt und Häufigkeit, wann in einer Firma etwas geschieht. `Topic`
  fasst wartende Pushes für ein Gerät, das aus ist, zu einem zusammen.

Umgesetzt in `packages/core/src/notifications/` (Zod-Schemas, nur IDs), `apps/server/src/notifications/`
(Tabellen, Schreiben aus den Ereignissen, Routen, SSE, VAPID, leerer Push),
`packages/client/src/session/notifications-api.ts`, `apps/web/src/notifications/` (Glocke, Seite,
Push-Einstellungen) und `apps/web/src/sw/push.ts` (Text und Klick im Service Worker).

**Wehrt ab:** E-14.

### P-25 Anmeldung über OpenID Connect

Firmen, die schon einen Anmeldedienst haben (Keycloak, Authentik, Entra ID, in der Suite Kontext),
können ihn mit Kennwort verbinden (K-604). Der Grundsatz: **Die Ende-zu-Ende-Verschlüsselung hängt
nicht am Anmeldedienst.** Er bestätigt nur, wer sich anmeldet. Er sieht und verteilt nie einen
Schlüssel, kein Gerät bekommt von ihm einen, und er gibt niemandem von selbst Zugriff.

**Client nach OpenID Connect Core 1.0**, im Server (`apps/server/src/oidc/`), ohne neues Paket:

1. Konfiguration über `KENNWORT_OIDC_ISSUER`, `KENNWORT_OIDC_CLIENT_ID`,
   `KENNWORT_OIDC_CLIENT_SECRET`, `KENNWORT_OIDC_SCOPES` (muss `openid` enthalten) und
   `KENNWORT_OIDC_NAME` (Beschriftung des Knopfs). Der Issuer braucht TLS, außer auf dem eigenen
   Rechner (Tests). Das Client-Geheimnis steht nie im Log und geht nie an einen Client.
2. Discovery: Die Konfiguration muss genau den eingestellten Issuer nennen (Discovery §4.3), ihre
   Adressen brauchen TLS. Der Server hält sie eine Stunde, die Schlüssel (JWKS) ebenso und fragt
   bei einem unbekannten `kid` höchstens einmal in der Minute neu.
3. `GET /auth/oidc/start`: Authorization Code mit PKCE (S256, RFC 7636), `state` und `nonce` (je 256
   Bit). Der Server hält vom `state` nur einen Hash, Nonce und Verifier bei sich; der Browser bekommt
   ein Cookie (`HttpOnly`, `SameSite=Lax`, nur `/auth/oidc`, zehn Minuten), dessen Hash zum Ablauf
   passen muss. Ein Rückruf aus einem anderen Browser (Login-CSRF), ein zweiter Rückruf mit
   demselben `state` und einer nach zehn Minuten finden nichts.
4. `GET /auth/oidc/callback`: Der Server tauscht den Code mit dem Verifier ein (bei vertraulichem
   Client mit `client_secret_basic`) und prüft das ID-Token nach Core §3.1.3.7: Signatur mit einem
   Schlüssel aus dem JWKS, nur RS256, PS256, ES256 und EdDSA (nie `none`, nie HMAC, dessen Geheimnis
   sonst der öffentliche Schlüssel wäre), der Schlüssel muss zu Algorithmus, `kid` und Zweck `sig`
   passen, kein unbekanntes `crit`; dann `iss` genau, `aud` enthält die Client-ID, bei mehreren
   Empfängern oder gesetztem `azp` muss `azp` die Client-ID sein, `exp` nicht abgelaufen, `iat`
   nicht in der Zukunft und höchstens zehn Minuten alt (je 60 s Spiel), `nonce` genau die des
   Ablaufs. WebCrypto prüft die Signatur; ein eigenes Verfahren gibt es nicht.
5. Die Person ist **Issuer und `sub`**, nie eine Mail-Adresse und nie ein Name: Ein Konto wird nur
   über ein gespeichertes Paar aus Issuer und `sub` gefunden (`oidc_identities`, eindeutig). Wer
   dieselbe Mail-Adresse unter einem anderen `sub` hat, ist jemand anderes.
6. Das Ergebnis geht als Einmal-Ticket (256 Bit, der Server hält nur einen Hash, 15 Minuten) im
   Fragment einer Weiterleitung an `/oidc` der App (P-16: ein Anmeldeablauf über `/auth` endet mit
   einer Weiterleitung). Die App nimmt das Fragment vor dem ersten Rendern aus Adresse und Verlauf,
   wie bei Einladung und Einmal-Link.

**Ein bestehendes Konto bekommt keine Sitzung vom Anmeldedienst.** Das Ticket nennt nur die
Konto-ID; die App geht zum Entsperren, und das Konto meldet sich wie immer mit dem Schlüssel aus der
Passphrase an ([P-02](#p-02-anmelden)). Ein gekaperter oder bösartiger Anmeldedienst kann so weder
Geheimtexte abholen noch mit der Sitzung eines Admins Mitglieder entfernen. Verknüpft wird ein
Konto nur aus einer eigenen Sitzung heraus (`POST /api/oidc/link`, dann derselbe Ablauf), einmal und
nur mit einer Person, die noch keinem anderen Konto gehört.

**Aufnahme neuer Personen**, wie eine Einladung ([P-08](#p-08-einladung)), nur ohne Geheimnis im
Link, darum mit Codevergleich:

1. Ein Inhaber oder Admin erlaubt sie für seine Firma (`PUT /api/oidc/enrolment`) und gibt den Link
   zum Beitreten weiter (`/auth/oidc/start?company=<Firmen-ID>`; erlaubt nur eine Firma auf dem
   Server die Aufnahme, geht es auch ohne). Ohne Erlaubnis bekommt eine unbekannte Person nichts.
2. Für eine unbekannte Person nennt das Ticket den öffentlichen Wurzelschlüssel der Firma. Das Gerät
   merkt ihn sich beim ersten Kontakt (TOFU), wählt Konto-ID, Secret Key und Passphrase selbst und
   legt das Konto an wie ein Eingeladener ([P-01](#p-01-konto-anlegen)); zum Server gehen nur IDs,
   der öffentliche Anmelde-Schlüssel und die Geheimtexte. Das Konto ist ein Mitglied ohne Zertifikat
   und ohne Tresor; Inhaber und Admins bekommen die Mitteilung `member-enrolled`.
3. Das Gerät zeigt zwei Codes (F-04, 60 Ziffern): den des eigenen Bündels und den des gemerkten
   Wurzelschlüssels. Der Inhaber oder Admin sieht in der Mitgliederliste dieselben beiden („Code
   vergleichen“) und vergleicht sie mit der Person, persönlich oder am Telefon. Erst dann
   zertifiziert sein Client das Bündel, immer als Mitglied (`certifyEnrolled`), gleich welche Rolle
   der Server nennt; das Bündel merkt er sich im Kontozustand wie bei einer Einladung, ein anderes
   Bündel für dasselbe Konto lehnt er ab.

Ein Bündel, das der Server oder der Anmeldedienst unterschiebt, hat einen anderen Code; ein
Wurzelschlüssel, den der Server dem neuen Gerät unterschiebt, auch. Der Server markiert ein solches
Konto in der Mitgliederliste (`oidc`); die Markierung wählt nur den Weg der Prüfung, sie ersetzt sie
nicht.

Was der Server zusätzlich speichert: Issuer, `sub` und den Namen, den der Anmeldedienst nennt (eine
Beschriftung wie die einer Einladung, sie bestätigt nichts), welche Firmen die Aufnahme erlauben,
laufende Abläufe (Hashes, Nonce, Verifier, zehn Minuten) und Tickets (Hash, 15 Minuten). Kein Token
des Anmeldedienstes wird gespeichert.

Restrisiko:

- Ein bösartiger Anmeldedienst kann Konten anlegen lassen, die auf einen Codevergleich warten. Das
  braucht einen Menschen, der den Code vergleicht.
- Wer den Codevergleich überspringt, zertifiziert auch ein untergeschobenes Bündel; wie bei jedem
  Vergleichscode schützt nur der Vergleich. Das TOFU des Wurzelschlüssels deckt der zweite Code ab
  ([P-07](#p-07-firmen-wurzelschlussel-und-zertifikate), Restrisiko des ersten Kontakts).
- Sperrt der Anmeldedienst jemanden, kommt die Person über ihre Passphrase weiter in Kennwort, bis
  ein Admin sie aus der Firma entfernt (K-307). Eine Abmeldung beim Anmeldedienst entzieht nichts;
  SCIM, das das melden würde, ist zurückgestellt (Bauliste).

Umgesetzt in `apps/server/src/oidc/` (`settings.ts`, `provider.ts`, `jwt.ts`, `store.ts`,
`callback.ts`, `routes.ts`, `api-routes.ts`), `apps/server/src/db/oidc-schema.ts`,
`packages/core/src/auth/oidc.ts` (Schemas), `packages/core/src/membership/members.ts`
(`enrolled`, `certifyEnrolled`), `packages/client/src/session/oidc-api.ts` und in der Web-App in
`apps/web/src/oidc/` und `apps/web/src/members/enrolled.ts`. Getestet gegen einen nachgebauten
Anmeldedienst (`apps/server/src/testing/fake-idp.ts`), auch in Playwright.

**Wehrt ab:** E-02, E-03, E-06, E-27.

### P-26 Deep Links

Andere Apps verweisen auf einen Eintrag oder Tresor nur über offene Wege (K-604): die Adressen der
App (`/vaults/<id>`, `/vaults/<id>/<eintrag>`, `/entries/<eintrag>`) und das Schema
`web+kennwort:` (`protocol_handlers` im Manifest; der Browser gibt es an `/open?link=…`), später in
der Mobile-App `kennwort:`. Ein Link trägt nur IDs (base64url, höchstens 64 Zeichen), nie ein
Geheimnis; `/open` nimmt nur `vault/<id>`, `vault/<id>/entry/<id>` und `entry/<id>` und führt alles
andere zu allen Einträgen. Ein Link öffnet nichts von selbst: Gesperrt zeigt die App das Entsperren,
und danach nur, was das Konto lesen darf.

Umgesetzt in `apps/web/src/deep-link.ts` und `apps/web/public/manifest.webmanifest`.

**Wehrt ab:** E-14.

### P-27 Mehrere Firmen, Übergabe an den Kunden und QR-Etiketten

Für Handwerk und IT-Dienstleister (K-605): eine Person in mehreren Firmen, ein Tresor, der an den
Kunden geht, und ein Etikett am Gerät, das zum Eintrag führt.

**Mehrere Firmen in einem Konto.** Jede Firma behält ihr eigenes Konto auf dem Server: eigene
Konto-ID, eigener AK, eigene Schlüssel, eigenes Zertifikat ihres Wurzelschlüssels, eigene Logs. Der
Server trennt sie wie zwei beliebige Konten ([P-15](#p-15-was-der-server-sieht)); an seinem
Datenmodell (ein Konto, eine Firma) ändert sich nichts. Was sie zu einem Konto macht, liegt im
Kontozustand des Kontos, das die Person mit ihrer Passphrase entsperrt (Stammkonto): je weiterer
Firma deren Konto-ID, ihr Secret Key und eine Passphrase, die das Gerät aus 32 Zufallsbyte macht und
nie zeigt, dazu der Name, den die Person der Firma gibt (`linked` im Kontozustand, F-01 unter AK).
Dieser Name gehört der Person und bleibt, wenn die Firma sich umbenennt; das Stammkonto heißt im
Umschalter nach seiner Richtlinie (F-07 v2). Beim Anlegen einer Firma ist der eingegebene Name beides,
und das Gerät signiert dazu den eigenen Namen ins Zertifikat, wie bei der ersten Firma.

```text
linked[konto-ID] = { name, at, credentials?: { secretKey (16 Byte), passphrase (32 Byte base64url) } }
```

- **Beitreten** mit einem Einladungslink ([P-08](#p-08-einladung)) oder **anlegen** mit dem
  Einrichtungs-Code ([P-01](#p-01-konto-anlegen)) geht nur vom Stammkonto aus: Das Gerät legt das
  neue Konto genau wie für eine neue Person an, mit dem Wurzel-Fingerabdruck aus dem Link und dem
  MAC über das Bündel; der Admin der anderen Firma bestätigt es wie jedes andere. Der Zugang wird
  zuerst in den Kontozustand geschrieben und erst danach das Konto beim Server angelegt: Ein Konto,
  das das Stammkonto nicht wieder erreicht, wäre für immer verloren; ein Zugang zu einem Konto, das
  nie entstand, wird wieder entfernt. Ein eigenes Recovery-Kit bekommt das weitere Konto nicht; es
  hängt am Kit des Stammkontos (und an der Firmen-Recovery seiner Firma, [P-13](#p-13-firmen-recovery)).
- **Wechseln** meldet das Gerät beim weiteren Konto an ([P-02](#p-02-anmelden), mit der
  gespeicherten Passphrase und dem Secret Key) und öffnet es ([P-03](#p-03-entsperren)); das
  Stammkonto bleibt im Speicher offen. War es nur aus der Offline-Kopie entsperrt, meldet das Gerät
  es vor dem Wechsel wieder an und wartet darauf höchstens drei Sekunden. Zurück geht es ohne Anmeldung, und das weitere Konto wird dabei
  im Speicher überschrieben. Das Sperren überschreibt beide. Die Offline-Kopie
  ([P-22](#p-22-offline-kopie)) gehört dem Stammkonto: Solange eine andere Firma offen ist, hält und
  liefert sie nichts, sonst mischten sich deren Antworten hinein.
- **Entfernen** nimmt den Zugang aus dem Kontozustand und lässt einen Grabstein mit Name und Zeit:
  Beim Zusammenführen gewinnt die Entfernung, damit ein Gerät, das sie noch nicht kennt, den Zugang
  nicht zurückbringt. Das Konto in der anderen Firma bleibt; aus der Firma nimmt es deren Inhaber
  ([P-11](#p-11-austritt-und-schlusselwechsel)).
- Über OpenID Connect bleibt eine Person ein Konto in einer Firma ([P-25](#p-25-anmeldung-uber-openid-connect)):
  Wer schon verknüpft ist und dem Link zum Beitreten einer anderen Firma folgt, bekommt nur sein
  bestehendes Konto genannt, keine Aufnahme dort; weitere Firmen kommen über Einladungen.

Die Web-App baut für jede Firma auf dem Bildschirm alles neu auf (Tresore, Einträge, Cache,
Richtlinie, Sperrzeit). Die Extension kennt weiter nur das Konto, das in ihr eingegeben wurde.

**Übergabe an den Kunden.** Ein Tresor geht an eine andere Firma des Kontos, in der Regel die des
Kunden, in der der Handwerker ein bestätigtes Konto hat. Der Server bekommt dabei nichts, was ein
neuer Tresor nicht ohnehin bringt:

1. In der eigenen Firma entschlüsselt das Gerät die Einträge des Tresors; sie bleiben bis zum Ende,
   bis zum Abbrechen oder bis zum Sperren im Speicher. Markierungen „Zum Ändern“ fallen weg, sie
   nennen Konten der eigenen Firma.
2. Es wechselt in die Firma des Kunden und legt dort einen neuen Tresor an
   ([P-05](#p-05-tresor-anlegen-und-mitglieder-aufnehmen), Genesis vom Konto des Handwerkers), schreibt
   jeden Eintrag über den normalen Weg neu ([P-09](#p-09-eintrage-speichern-und-lesen): neue
   Eintrags-Schlüssel, AAD mit neuem Tresor, signiert) und nimmt die Person, die der Kunde ist, als
   Verwalter auf – nur, wenn der gemerkte Wurzelschlüssel dieser Firma sie bestätigt.
3. Danach signiert der Handwerker, solange er noch Verwalter ist, für sich selbst `rolle` mit
   „bearbeiten“, damit er die Einträge bei der Wartung weiter pflegen kann. Stuft der Kunde ihn
   später auf „lesen“ herab, schreibt dessen Client die Einträge des Handwerkers neu (P-09).

Ab dann entscheidet der Kunde: Er ist der einzige Verwalter. Entfernt er den Handwerker, wechselt
sein Client den Schlüssel und schreibt jeden Eintrag unter seiner eigenen Signatur neu
([P-11](#p-11-austritt-und-schlusselwechsel)). Einen Log-Eintrag, mit dem sich der Handwerker selbst
wieder zum Verwalter macht, nimmt kein Client (kein Verwalter); ein Log, das der Server auf vor die
Herabstufung zurückspielt oder gabelt, ist ein Rückfall bzw. eine Gabelung. Der Tresor in der
eigenen Firma bleibt unverändert; gelöscht wird ein Tresor nur, wenn die letzte Person darin ihr
Konto löscht ([P-28](#p-28-konto-loschen-und-daten-herunterladen)).

**QR-Etiketten.** Ein Etikett für das Gerät oder die Anlage eines Eintrags trägt im QR-Code nur
dessen Adresse in der App, `https://<server>/vaults/<tresor-ID>/<eintrag-ID>` ([P-26](#p-26-deep-links)),
nie ein Passwort, einen Benutzernamen oder einen Titel; die Beschriftung daneben wählt die Person.
Wer das Etikett fotografiert, kennt zwei IDs; geöffnet wird der Eintrag erst nach dem Entsperren und
nur für ein Konto, das ihn lesen darf. Den Code erzeugt das Gerät (`uqr`), gedruckt wird über den
Druckdialog des Browsers auf einer Seite in der Größe des Etiketts; zum Server geht nichts.

Restrisiken:

- Der Server kann die Konten einer Person über Geräte-ID, Adresse und Zeit verbinden und erfährt so,
  dass dieselbe Person in beiden Firmen ist, aber nichts aus deren Daten.
- Wer das Stammkonto entsperrt, öffnet alle Firmen; ein verlorenes Stammkonto ohne Recovery-Kit
  nimmt die Zugänge mit (die Firmen-Recovery der anderen Firmen bleibt).
- Was der Handwerker vor der Übergabe kannte, kennt er weiter; der Schlüsselwechsel schützt nur, was
  danach kommt. Der Kunde ändert Passwörter, die er nicht teilen will.

Umgesetzt in `packages/core/src/account/linked.ts` (Zugänge, Zusammenführen, Grabsteine; wie
`packages/crypto` mit Mutation-Tests bei 100 %), `apps/web/src/session/companies.ts` und
`lock.ts` (Beitreten, Anlegen, Wechseln, Sperren), `apps/web/src/companies/`,
`apps/web/src/handover/` und `apps/web/src/labels/`; getestet in
`packages/core/src/adversary/handover.test.ts`, `apps/server/src/tenancy/linked-accounts.test.ts`,
`apps/server/src/oidc/oidc-companies.test.ts` und `e2e/handwerk.spec.ts`.

**Wehrt ab:** E-06, E-07, E-08, E-10, E-14.

### P-28 Konto löschen und Daten herunterladen

Eine Person löscht ihr Konto selbst (K-607, Art. 17 DSGVO) und lädt herunter, was der Server über
sie speichert (Art. 15 und 20). Der Server kann ein Konto aus der Ende-zu-Ende-Verschlüsselung nicht
allein entfernen: Die Tresor-Schlüssel wechselt nur der Client eines Verwalters (P-11). Darum geht
das Löschen über dieselben signierten Mitgliedschaftsänderungen wie ein Austritt.

1. **Passphrase**: Das Gerät prüft die Passphrase zuerst an der eigenen versiegelten Kopie von AK
   (`unlockWithPassphrase`); ein Tippfehler löscht nichts und zählt nicht als Fehlversuch. Dann holt
   es mit der Sitzung eine Challenge (`POST /api/account/deletion/challenge`, zwei Minuten gültig,
   nur für dieses Konto, `way = delete`) und antwortet mit dem Anmeldeschlüssel aus Passphrase und
   Secret Key (F-05) unter dem Zweck `delete-account` (F-03). Eine solche Antwort meldet nie an, eine
   Anmelde-Antwort löscht nie, und `POST /auth/login-key/verify` nimmt keine Lösch-Challenge. Eine
   gestohlene Sitzung allein löscht also nichts; eine falsche Antwort zählt wie eine falsche
   Anmeldung zur Sperre.
2. **Was wird aus jedem Tresor** (`deletionPlan`, `packages/core/src/membership/account-deletion.ts`):
   Ist niemand sonst im Log, wird der Tresor mit allen Versionen gelöscht (`drop`). Bleibt ein
   anderer Verwalter, signiert das Gerät selbst sein `entfernen` (`leave`); der Verwalter-Client holt
   den `schlüsselwechsel` nach, weil das Log nun einen Wechsel schuldet (`rotationDue`, P-11).
   Verwaltet die Person den Tresor nicht, entfernt sie der nächste Verwalter-Client nach der
   Mitgliederliste des Servers (`await`), wie beim Austritt. Ist sie die einzige Verwalterin eines
   Tresors, in dem andere bleiben, wartet das Löschen (`sole-manager`): Ohne Verwalter könnte
   niemand mehr den Schlüssel wechseln.
3. **Was wird aus der Firma** (`companyFate`): Bleibt niemand sonst, geht die ganze Firma mit allen
   Tresoren, Konten, dem Audit-Log und den Wurzelwechseln (`erase`). Bleiben andere, aber
   kein anderer Inhaber, wartet das Löschen (`last-owner`), wie ein Inhaber sich nicht selbst
   herabstufen kann.
4. **Server**: `DELETE /api/account` prüft Challenge und Signatur, rechnet Schritt 2 und 3 nach den
   gespeicherten Logs mit denselben Funktionen nach und löscht in einer Transaktion: Sitzungen,
   Geräte, Passkeys, Anmeldeschlüssel, Push-Adressen, Mitteilungen, die Person beim Anmeldedienst,
   Schlüsselbund, Kontozustand und beide AK-Kopien (geleert), verpackte Wurzel- und
   Recovery-Schlüssel, die Hinterlegung, Notfallzugriffe, Einmal-Links, die eigene Einladung (ihre
   Beschriftung nennt die Person) und offene Einladungen der Person, Anfragen, Freigaben an
   sie und an sie verpackte Tresor-Schlüssel. Das Konto bleibt als ausgetreten stehen (`leftAt`), mit
   öffentlichen Schlüsseln und Zertifikaten: Ohne sie verifizierte kein Log und kein Eintrag mehr,
   den die Person signiert hat. Das Audit-Log bekommt `member-left` mit der Person als Handelnder und
   Betroffener.
5. **Mehrere Firmen** (P-27): Gelöscht wird nur vom Stammkonto aus. Das Gerät meldet sich mit den
   gespeicherten Zugängen bei jedem weiteren Konto an, prüft alle, löscht dann jedes weitere Konto
   mit dessen eigener Passphrase und zuletzt das Stammkonto, damit nie ein Konto übrig bleibt, dessen
   Zugang nur das gelöschte Stammkonto kannte. Danach vergisst das Gerät das Konto samt Offline-Kopie.
6. **Daten herunterladen**: `GET /api/account/export` liefert als JSON (`kennwort-privacy-export`,
   Version 2) Konto, öffentliche Schlüssel und Zertifikate, die versiegelten Daten so, wie sie liegen,
   Geräte mit Adresse und Browser (statt der Geräte-ID ihre SHA-256-Prüfsumme `deviceIdSha256`, seit
   Version 2, [P-04](#p-04-neues-gerat)), Passkeys, die Person beim Anmeldedienst, Fehlversuche,
   Mitteilungen, Push-Adressen, die Tresore, deren Log die Person nennt, mit ihrer Rolle,
   Anfragen, Freigaben, Notfallzugriffe, Einmal-Links, Einladungen und die Audit-Ereignisse, in denen
   sie handelt oder betroffen ist. Nicht darin sind Sitzungs-Token und Daten anderer Personen; die
   Einträge stehen im verschlüsselten Export der App (P-19).

**Was andere Clients prüfen.** Ein selbst signiertes `entfernen` nimmt jeder Client nur von einem
Verwalter zur signierten Zeit an; ein vom Server erfundenes im Namen eines anderen Mitglieds ist
`not-manager`, eines mit falscher Signatur `bad-signature`. Mit ihrem alten Schlüssel nimmt sich die
gelöschte Person nicht wieder auf (`not-manager`), und ein Log, das der Server auf vor ihr
`entfernen` zurückspielt, ist ein Rückfall. Der neue Tresor-Schlüssel geht nur an die, die bleiben.

Restrisiken:

- In Tresoren, die die Person nicht verwaltet hat, entscheidet bis zum Wechsel wie beim Austritt die
  unsignierte Mitgliederliste des Servers (P-11).
- Was die Person vor dem Löschen entschlüsselt hat, kennt sie weiter; die Markierung „Zum Ändern“
  zeigt den anderen, was sie lesen konnte.
- Konto-ID, öffentliche Schlüssel, Zertifikate und das Audit-Log der Firma bleiben, solange die Firma
  besteht; in den Zertifikaten steht der signierte Name der Person. In Backups des Servers bleibt alles bis zu deren Löschung.
- Schlägt nach dem Löschen eines weiteren Kontos das des Stammkontos fehl, ist die weitere Firma
  schon weg; das Stammkonto bleibt und lässt sich erneut löschen.

Umgesetzt in `packages/core/src/membership/account-deletion.ts` (Mutation-Tests bei 100 %),
`packages/core/src/auth/sign-in.ts` (`answerDeletionChallenge`), `apps/server/src/account/deletion.ts`,
`erase.ts` und `privacy-export.ts`, `packages/client/src/account/deletion.ts` und
`apps/web/src/privacy/`; getestet in `packages/core/src/adversary/account-deletion.test.ts`,
`apps/server/src/account/deletion.test.ts`, `privacy-export.test.ts`,
`apps/server/src/tenancy/linked-accounts.test.ts` und `e2e/privacy.spec.ts`.

**Wehrt ab:** E-06, E-07, E-24.
