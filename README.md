<div align="center">

<h1>Kennwort: Die Zugänge deines Teams, nur für euch lesbar.</h1>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-desktop-dark.webp">
  <img src="docs/assets/screenshots/entry-desktop-light.webp" alt="Kennwort mit den Testdaten von Weber Haustechnik: Liste der Einträge und der Eintrag Sparkasse" width="900">
</picture>

**Der Passwortmanager für kleine Betriebe, selbst gehostet und Ende-zu-Ende-verschlüsselt.**

Bank, Lieferantenportale, WLAN und Kundengeräte an einem Ort: im Browser, als Extension, am Handy und im Terminal.
Open Source, ohne Kosten pro Benutzer, mit Post-Quanten-Schutz und sicher auch dann, wenn der Server selbst angegriffen wird.

![Status: In Entwicklung](https://img.shields.io/badge/Status-In%20Entwicklung-red)
[![CI](https://github.com/Speicherstadt/kennwort/actions/workflows/ci.yml/badge.svg)](https://github.com/Speicherstadt/kennwort/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Speicherstadt/kennwort?logo=github&label=release)](https://github.com/Speicherstadt/kennwort/releases/latest)
[![Lizenz: AGPL-3.0](https://img.shields.io/badge/Lizenz-AGPL--3.0-blue)](LICENSE)
[![Doku](https://img.shields.io/badge/Doku-kennwort.app-4f46e5?logo=zensical&logoColor=white)](https://kennwort.app/)
[![Docker Pulls](https://img.shields.io/docker/pulls/tristanteu/kennwort?logo=docker&logoColor=white)](https://hub.docker.com/r/tristanteu/kennwort)

[Warum?](#warum-kennwort) •
[Funktionen](#funktionen) •
[Kryptografie](#kryptografie) •
[Installation](#installation) •
[FAQ](#faq) •
[Dokumentation](https://kennwort.app/) •
[Entwicklung](#entwicklung)

🖱️ **[Demo ausprobieren](https://kennwort.app/demo/)**: mit Beispieldaten, im Browser, ohne Installation •
🖼️ **[Rundgang in Bildern](https://kennwort.app/)**

<sub>English: a self-hosted, end-to-end encrypted password manager for small business teams, with post-quantum key wrapping (X-Wing), a client that verifies everything a malicious server sends, a browser extension, a CLI and an Android app. The app is in German and English; its [documentation](https://kennwort.app/) is in German.</sub>

</div>

> [!WARNING]
> **In Entwicklung: zum Ausprobieren, noch nicht extern geprüft.** Die Kryptografie folgt offenen Standards (X-Wing,
> XChaCha20-Poly1305, Argon2id) und nutzt nur geprüfte Bibliotheken; die 27 Angriffe der ETH-Studie laufen als Tests,
> die Krypto-Bausteine zusätzlich mit Testvektoren und Mutation-Tests
> ([Kryptografie](https://kennwort.app/kryptografie.html), [Sicherheitsdesign](https://kennwort.app/sicherheitsdesign.html)).
> Ein externer Audit fehlt aber noch, und Tests finden nicht jede Schwachstelle. Wer Kennwort schon nutzt, behält bitte
> eine zweite Kopie seiner Passwörter, etwa einen verschlüsselten Export. Schwachstellen bitte vertraulich melden
> ([SECURITY.md](SECURITY.md)). Ohne Gewährleistung, siehe [Lizenz](LICENSE).
>
> **Apps:** Die Android-App wird in CI gebaut, ist aber noch auf keinem Gerät erprobt; der Code für iOS liegt im Repo,
> wurde aber noch nie gebaut. Web-App, Browser-Extension und CLI sind der erprobte Weg. Ausprobieren ohne Server: die
> [Demo](https://kennwort.app/demo/) mit Testdaten.

## Warum Kennwort?

**Eure Passwörter gehören auf euren Server, nicht in eine Excel-Liste.** 🇩🇪 🇪🇺

In vielen Betrieben liegen die gemeinsamen Zugänge in einer Tabelle, auf Zetteln oder in einem Abo-Tool, das pro
Kopf kostet. Kennwort ist die Open-Source-Alternative dazu, die du auf deinem eigenen Server betreibst.

**Für wen?** Handwerksbetriebe, Praxen, Kanzleien, Agenturen und IT-Dienstleister mit ein paar bis ein paar
Dutzend Leuten.

- **Nur ihr könnt es lesen**: Ende-zu-Ende-verschlüsselt, mit Post-Quanten-Schutz; der Server
  kann eure Einträge nicht lesen und niemandem heimlich Zugriff geben, siehe [Kryptografie](#kryptografie).
- **Entsperren mit Passkey**: in der Web-App mit einem Passkey (WebAuthn PRF) statt der Passphrase, die daneben
  weiter funktioniert; der Server sieht nur den mit dem Passkey verschlüsselten Kontoschlüssel. Passkeys für
  Websites speichert Kennwort gleich mit.
- **Für Teams gebaut**: Tresore, Rechte, Zugriff auf Zeit, Freigabe durch Verwalter, Protokoll (Audit-Log).
- **Für Handwerk und IT-Dienstleister**: QR-Etiketten für Geräte, Übergabe der Zugänge an den Kunden, mehrere
  Firmen in einem Konto.
- **Keine Kosten pro Kopf**: zehn Mitarbeiter kosten so viel wie einer; bezahlt wird nur der Server.

## Funktionen

Kurz je Bereich; die Details stehen auf der verlinkten Seite der [Dokumentation](https://kennwort.app/).

| Bereich | Was Kennwort kann |
|---|---|
| 🔑 [Konto und Entsperren](https://kennwort.app/konto.html) | Firma mit Einrichtungs-Code anlegen, Mitglieder per Einladungslink einladen und bestätigen, offene Einladungen zurücknehmen, Rollen (Inhaber, Admin, Mitarbeiter), signierte Firmen-Richtlinien; entsperren mit Passphrase und Geräteschlüssel (Secret Key) oder mit Passkey, Passphrase in den Einstellungen ändern; Notfall-Blatt (Recovery Kit) zum Drucken und als PDF, Wiederherstellung durch die Firma über einen Inhaber, Notfallzugriff mit Wartezeit, alle Schlüssel erneuern, wenn das Blatt in fremde Hände geraten ist; neues Gerät per QR-Code und Gerätecode, Geräteliste, automatisches Sperren, ohne Verbindung lesen |
| 🔐 [Tresore](https://kennwort.app/tresore.html) · [Einträge](https://kennwort.app/eintraege.html) | Logins, Notizen, WLAN, Karten, SSH- und API-Schlüssel, TOTP, Passkeys; Generator für Passwörter und Passphrasen; frühere Passwörter, Ablaufdatum mit Erinnerung, Favoriten, Tags und Suche über alles; Papierkorb mit Wiederherstellen, Verschieben zwischen Tresoren; Live-Sync zwischen allen Geräten |
| 👥 [Team](https://kennwort.app/team.html) | Rollen, Zugriff anfragen, Zugriff auf Zeit, Tresore umbenennen und löschen, einzelnen Eintrag teilen, aus Tresor oder Firma entfernen mit Schlüsselwechsel, „Zum Ändern“ für alles, was die Person lesen konnte, und ein neuer Firmenschlüssel, wenn ein Inhaber oder Admin geht |
| 🛠️ [Handwerk und IT-Dienstleister](https://kennwort.app/handwerk.html) | QR-Etiketten für Geräte und Anlagen (der Code führt nur zum Eintrag, nie zu einem Passwort), mehrere Firmen in einem Konto, strikt getrennt; Übergabe eines Tresors an die Firma des Kunden, neu verschlüsselt auf dem Gerät |
| 🪪 [Anmeldedienst und Deep Links](https://kennwort.app/anmeldedienst.html) | Optional OpenID Connect mit Keycloak, Authentik, Entra ID oder Kontext; der Anmeldedienst bekommt nie einen Schlüssel. Deep Links auf Tresor und Eintrag (`web+kennwort:`) |
| 🔗 [Einmal-Links](https://kennwort.app/einmal-links.html) | Ein Eintrag oder freier Text für Externe ohne Konto, bis zu sieben Tage und zehn Abrufe, auf Wunsch mit Passphrase, jederzeit widerrufbar |
| 🧩 [Browser-Extension](https://kennwort.app/extension.html) | Chrome und Edge, Firefox ab 140 (auch Android), Safari ab 18; Popup mit Treffern für den exakten Host, Inline-Menü, das erst nach Klick ausfüllt und nie in fremde iFrames, auch den Einmalcode; Tastenkürzel für das Popup; neue Logins speichern, Phishing-Warnung, Passkey-Anbieter für Websites |
| ⌨️ [Kommandozeile](https://kennwort.app/cli.html) | `kennwort` für Terminal und Skripte: suchen, Passwort oder Einmal-Code erst nach Bestätigung ausgeben; entsperrt je Befehl, nichts bleibt entsperrt |
| 📱 [Handy und App](https://kennwort.app/handy.html) | Web-App zum Installieren (PWA), die nur signierte Updates annimmt und offline entsperrt; App für Android (in CI gebaut, noch auf keinem Gerät erprobt) mit eigenem Server, Live-Sync und Autofill-Dienst, der erst nach Tippen, Entsperren und Wahl eines Eintrags ausfüllt; der Code für iOS mit AutoFill liegt bereit, gebaut wird er auf einem Mac |
| 🔁 [Import und Export](https://kennwort.app/import-export.html) | Import aus Bitwarden (auch passwortgeschützt), LastPass, 1Password, KeePass (KDBX), Team Password Manager, Passbolt, FIDO CXF (auch Passkeys), den Browsern, Tabellen und Authenticator-Apps, alles auf dem Gerät; Export als verschlüsseltes JSON, KDBX 4 oder CSV, im Audit-Log |
| 🛡️ [Sicherheits-Übersicht](https://kennwort.app/sicherheit.html) | Schwache, mehrfach verwendete und geleakte Passwörter mit „Jetzt ändern“; Prüfung gegen Datenlecks nur auf Wunsch, per k-Anonymität; Monatsbericht für Inhaber und Admins |

Außerdem: [Mitteilungen](https://kennwort.app/mitteilungen.html) für alles, was auf dich wartet, und wenn sich ein
neues Gerät bei deinem Konto anmeldet, live in der App und auf Wunsch als Push, der nur „Neue Mitteilung in Kennwort“
sagt; [Datenschutz](https://kennwort.app/datenschutz.html): was der Server sieht, gespeicherte Daten als JSON
herunterladen, Konto löschen mit der Passphrase; für Betreiber ein
[Sicherheits-Log](https://kennwort.app/verwaltung.html#sicherheits-log) mit fehlgeschlagenen Anmeldungen und Sperren,
samt Beispiel für fail2ban.

## Screenshots

<table>
  <tr>
    <td width="50%"><a href="docs/assets/screenshots/vaults-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/vaults-desktop-dark.webp"><img src="docs/assets/screenshots/vaults-desktop-light.webp" alt="Tresore von Weber Haustechnik mit Mitgliedern und Rechten"></picture></a><br><sub><b>Tresore</b>: wer was sehen und ändern darf</sub></td>
    <td width="50%"><a href="docs/assets/screenshots/members-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/members-desktop-dark.webp"><img src="docs/assets/screenshots/members-desktop-light.webp" alt="Mitglieder der Firma mit Rollen"></picture></a><br><sub><b>Mitglieder</b>: einladen, per Code bestätigen, Rollen</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/assets/screenshots/security-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/security-desktop-dark.webp"><img src="docs/assets/screenshots/security-desktop-light.webp" alt="Sicherheits-Übersicht mit schwachen, doppelten und geleakten Passwörtern"></picture></a><br><sub><b>Sicherheits-Übersicht</b>: was geändert werden sollte</sub></td>
    <td width="50%"><a href="docs/assets/screenshots/notifications-desktop-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/notifications-desktop-dark.webp"><img src="docs/assets/screenshots/notifications-desktop-light.webp" alt="Mitteilungen mit Zugriffsanfragen und geteilten Einträgen"></picture></a><br><sub><b>Mitteilungen</b>: Anfragen und Freigaben, live</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="docs/assets/screenshots/entries-phone-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entries-phone-dark.webp"><img src="docs/assets/screenshots/entries-phone-light.webp" alt="Liste der Einträge am Handy" width="220"></picture></a><br><sub><b>Am Handy</b>: ein Bildschirm nach dem anderen</sub></td>
    <td width="50%" align="center"><a href="docs/assets/screenshots/popup-extension-light.webp?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/popup-extension-dark.webp"><img src="docs/assets/screenshots/popup-extension-light.webp" alt="Das Popup der Extension mit Treffern für die Seite" width="220"></picture></a><br><sub><b>Extension</b>: Treffer nur für den exakten Host</sub></td>
  </tr>
</table>

## Kryptografie

**Gebaut für den Fall, dass der Server selbst angreift.** Kennwort verschlüsselt auf deinem Gerät, und dein Gerät
prüft alles, was der Server schickt. Die Studie der ETH Zürich zu Passwortmanagern mit bösartigem Server
(USENIX Security 2026) zeigte, dass das bei verbreiteten Produkten nicht selbstverständlich ist.

- 🛰️ **Post-Quanten-Schutz**: Tresor-Schlüssel werden mit X-Wing verpackt, X25519 und ML-KEM-768 (FIPS 203)
  zusammen. Wer heute Daten stiehlt, um sie mit einem künftigen Quantenrechner zu öffnen, hat nichts davon.
- 🔒 **XChaCha20-Poly1305 mit AAD**: Jeder Geheimtext ist an Tresor, Eintrag und Version gebunden; alle Felder eines
  Eintrags liegen in einem Geheimtext. Der Server kann nichts vertauschen, verschieben oder umbiegen.
- 🧂 **Argon2id plus Geräteschlüssel**: 128 zufällige Bit, die nie auf den Server gehen, wie 1Passwords
  Secret Key. Eine gestohlene Datenbank lässt sich auch bei schwacher Passphrase nicht raten; die
  Parameter kann der Server nicht senken.
- ✍️ **Signierte Mitgliedschaften**: Wer in einem Tresor ist, steht in einer Hash-Kette mit Ed25519-Unterschriften;
  öffentliche Schlüssel kommen nur aus Zertifikaten der Firma. Der Server kann niemanden und keinen Schlüssel unterschieben.
- ⏪ **Kein Zurückspielen**: Ältere Stände von Einträgen, Logs und der Web-App selbst lehnt das Gerät ab.
- 🧪 **[27 Angriffe als Tests](https://kennwort.app/sicherheitsdesign.html#angriffe-als-tests)**, nur geprüfte
  `@noble`-Bibliotheken ohne eigene Primitive, unabhängige Testvektoren, Property-Tests und
  [Mutation-Tests mit 100 %](https://kennwort.app/kryptografie.html#wenige-geprufte-bausteine-und-strenge-tests).
- 📦 **Signierte, reproduzierbare Web-App**: Der Service Worker nimmt ein Update nur mit gültiger Signatur und
  passenden Hashes; jeder kann den Build Byte für Byte nachbauen.
- 🔑 **Entsperren mit Passkey** über die PRF-Erweiterung von WebAuthn; der Server sieht den PRF-Wert nie.

Ehrlich dazu: Ein externes Audit gibt es noch nicht, `@noble/post-quantum` ist anders als die übrigen
`@noble`-Bibliotheken noch nicht unabhängig geprüft (darum nur zusammen mit X25519), und Signaturen sind nicht
quantensicher. Alles im Detail, mit dem Vergleich zu Bitwarden, 1Password und Passbolt und allen Grenzen:
**[Kryptografie](https://kennwort.app/kryptografie.html)**; die Formate und Protokolle im
[Sicherheitsdesign](https://kennwort.app/sicherheitsdesign.html). Lücken bitte privat melden, siehe
[SECURITY.md](SECURITY.md).

## Kennwort und die Alternativen

| | Was es ist | Wo Kennwort anders ist |
|---|---|---|
| [Bitwarden](https://bitwarden.com/) | verbreiteter Open-Source-Passwortmanager, extern geprüft | für kleine Teams einfacher, Post-Quanten-Schutz beim Teilen, gegen einen bösartigen Server gebaut; dafür noch ohne Audit |
| [1Password](https://1password.com/) | Passwortmanager als Cloud-Dienst mit Secret Key | Open Source und selbst gehostet; den Secret Key gibt es bei beiden, hier heißt er Geräteschlüssel |
| [Passbolt](https://www.passbolt.com/) | Team-Passwortmanager mit Extension, PHP und OpenPGP | ein Container mit Bun und SQLite, wenige moderne Verfahren statt OpenPGP, alles ohne Pro-Version |
| [Team Password Manager](https://teampasswordmanager.com/) | Team-Passwortmanager zum Selbsthosten | Open Source, Ende-zu-Ende-verschlüsselt, mit Extension und App |

Umziehen geht aus allen vier direkt auf deinem Gerät; die Datei wird nie hochgeladen, siehe
[Import und Export](https://kennwort.app/import-export.html).

## Installation

Ein Container mit Caddy davor für TLS, mit Docker Compose oder Podman Quadlet. Du brauchst einen Linux-Server oder
ein NAS und eine Domain, die auf ihn zeigt, denn Passkeys und die Extension brauchen HTTPS.

- **Docker Compose:** `compose.yaml`, `Caddyfile` und `kennwort.env.example` (als `.env`) aus `docker/` holen,
  `KENNWORT_DOMAIN`, `KENNWORT_AUTH_SECRET` und `KENNWORT_SETUP_CODE` eintragen, dann `docker compose up -d`. Die
  Befehle stehen unter [Mit Docker Compose](https://kennwort.app/installation.html#mit-docker-compose).
- **Podman Quadlet:** Units, Einstellungen und Start unter
  [Mit Podman Quadlet](https://kennwort.app/installation.html#mit-podman-quadlet).

Danach öffnest du **https://deine-domain**, legst mit dem Einrichtungs-Code deine Firma an und druckst das
Notfall-Blatt aus.

Das Image `ghcr.io/speicherstadt/kennwort` (auch auf Docker Hub als `tristanteu/kennwort`; amd64, arm64) läuft ohne root und ohne Shell, schreibt nur in sein
Volume und trägt dieselbe signierte Web-App wie das Release. Mehr: [Installation](https://kennwort.app/installation.html),
[Verwaltung](https://kennwort.app/verwaltung.html), [Backups](https://kennwort.app/backup.html),
[Updates](https://kennwort.app/updates.html).

> [!IMPORTANT]
> Backups macht der Server selbst, während er läuft (in festen Abständen mit `KENNWORT_BACKUP_DIR` oder mit
> `kennwort-server backup`); Einträge und Tresore stehen darin nur
> verschlüsselt, die Schlüssel dazu nie im Klartext. Ohne Passphrase und Geräteschlüssel, das Notfall-Blatt
> oder die Wiederherstellung durch die Firma kann niemand ein Konto öffnen, auch der Betreiber nicht. Bewahrt
> die Notfall-Blätter gut auf.

## FAQ

<details>
<summary><b>Was kostet Kennwort?</b></summary>

Nichts pro Benutzer. Kennwort ist Open Source (AGPL-3.0); du bezahlst nur den Server, auf dem es läuft.
</details>

<details>
<summary><b>Was passiert, wenn der Server gehackt wird?</b></summary>

Einträge und Tresore speichert der Server nur verschlüsselt; die Namen von Firma und Mitgliedern kann er lesen. Jede Mitgliedschaft ist unterschrieben und
jeder verschlüsselte Inhalt an seinen Eintrag gebunden; dein Gerät prüft beides. So kann auch ein gehackter Server weder
deine Einträge lesen noch jemandem Zugriff geben. Was er trotzdem kann (etwa einen neuen Eintrag verschweigen), steht unter
[Grenzen](https://kennwort.app/kryptografie.html#grenzen).
</details>

<details>
<summary><b>Ich habe meine Passphrase vergessen.</b></summary>

Mit dem Notfall-Blatt setzt du eine neue. Hat deine Firma die Wiederherstellung durch die Firma
eingeschaltet, hilft auch ein Inhaber. Sonst kann sie niemand zurücksetzen, auch der Betreiber nicht
([Konto und Entsperren](https://kennwort.app/konto.html)).
</details>

<details>
<summary><b>Brauche ich einen Anmeldedienst wie Keycloak?</b></summary>

Nein. Kennwort hat eigene Konten mit Anmeldung per Passkey; OpenID Connect ist ein Zusatz für Firmen, die schon
einen haben. Auch dann entsperrst du selbst: Der Anmeldedienst bestätigt nur, wer du bist, und bekommt nie einen
Schlüssel ([Anmeldedienst](https://kennwort.app/anmeldedienst.html)).
</details>

<details>
<summary><b>Gibt es eine App fürs Handy?</b></summary>

Die Web-App lässt sich heute schon installieren und entsperrt auch offline. Die App für Android verbindet sich mit
deinem Server, synchronisiert live und füllt in anderen Apps aus, ist aber eine Alpha ohne Release; die iOS-App
fehlt noch ([Handy und App](https://kennwort.app/handy.html)).
</details>

<details>
<summary><b>Ist das sicher?</b></summary>

Gebaut und geprüft ist es dafür, ein externes Audit gibt es aber noch nicht; es steht vor der Veröffentlichung an.

- **Geprüft durch Tests:** alle 27 Angriffe des Katalogs nach der ETH-Studie gegen einen Testserver, der
  absichtlich lügt; Testvektoren, Property-Tests und Mutation-Tests mit 100 % für die Kryptografie.
- **Wenige Abhängigkeiten:** etwa sechs Laufzeitpakete im Client, jedes auf einer Liste mit Begründung, exakt
  gepinnt, ohne Install-Skripte.
- **Offen für alle:** Jeder kann den Code lesen und Lücken melden, bitte vertraulich wie in [SECURITY.md](SECURITY.md)
  beschrieben.
</details>

<details>
<summary><b>Wird Kennwort mit KI entwickelt?</b></summary>

Ja, mit Coding-Agenten, nach einer festen Bauliste: jede Änderung mit Tests zuerst, und jede Änderung an
sicherheitsrelevantem Code erst nach einem unabhängigen Review durch einen zweiten Agenten, der nur meldet, was
ein fehlschlagender Test belegt. Ein externes Audit ersetzt das nicht.
</details>

Weitere Antworten in der [FAQ](https://kennwort.app/faq.html).

## Dokumentation

Alles im Detail, mit Suche: **https://kennwort.app/**. Zum Hintergrund der
[Lasttest](https://kennwort.app/lasttest.html) und der [Projektplan](https://kennwort.app/plan.html).

## Entwicklung

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)](https://bun.sh)
[![Solid](https://img.shields.io/badge/Solid-2.0-2c4f7c?logo=solid&logoColor=white)](https://www.solidjs.com)
[![Hono](https://img.shields.io/badge/Hono-e36002?logo=hono&logoColor=white)](https://hono.dev)
[![SQLite](https://img.shields.io/badge/SQLite-Drizzle-003b57?logo=sqlite&logoColor=white)](https://orm.drizzle.team)
[![Tauri](https://img.shields.io/badge/Tauri-3%20alpha-24c8db?logo=tauri&logoColor=white)](https://tauri.app)

Voraussetzungen: Bun in der Version aus `packageManager` in `package.json` und Git.

```bash
bun install
bun run check     # Typen, Lint, Tests und Build
bun run e2e       # Playwright am Rechner und am Handy
```

Wie ein Beitrag entsteht, steht unter [Mitwirken](https://kennwort.app/mitwirken.html), Regeln für Agenten in
[AGENTS.md](AGENTS.md), was als Nächstes gebaut wird in
[BAULISTE.md](BAULISTE.md).

| Paket | Inhalt |
|---|---|
| `packages/crypto` | Verfahren, Formate und Schlüsselhierarchie, nur mit `@noble/*`; Testvektoren |
| `packages/core` | Zod-Schemas, Sync, Mitgliedschafts-Log, Import-Parser, der bösartige Testserver |
| `packages/client` | Entsperren, Einträge und Autofill-Abgleich, gemeinsam für Web-App, Extension, App und CLI |
| `packages/ui` | Oberfläche in Solid 2 und Tailwind für Web-App und Extension |
| `apps/server` | Bun, Hono, Drizzle auf SQLite, Better Auth; speichert Einträge und Tresore nur verschlüsselt |
| `apps/web` | Web-App und PWA mit signiertem Service Worker |
| `apps/extension` | Browser-Extension (MV3) für Chrome, Edge, Firefox und Safari |
| `apps/mobile` | App mit Tauri 3 und dem Android-Autofill-Dienst |
| `apps/cli` | Kommandozeile `kennwort` |

## Mitwirken

Fehler und Ideen gern als Issue; Sicherheitslücken bitte vertraulich nach [SECURITY.md](SECURITY.md). Wie ein
Pull Request entsteht und was vorher laufen muss, steht unter [Mitwirken](https://kennwort.app/mitwirken.html).

---

<div align="center">

⭐ **Gefällt dir Kennwort?** Ein [Stern auf GitHub](https://github.com/Speicherstadt/kennwort) hilft anderen, es zu finden.

[Fehler melden](https://github.com/Speicherstadt/kennwort/issues/new) &nbsp;·&nbsp; [Dokumentation](https://kennwort.app/)

Weitere Open-Source-Apps für deinen eigenen Server, etwa für die Buchhaltung: **[speicherstadt.org](https://speicherstadt.org)**

<sub>Lizenz: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel und Mitwirkende · Spiegel: <a href="https://git.speicherstadt.org/speicherstadt/kennwort">git.speicherstadt.org</a><br>
Veränderte Versionen, die du weitergibst oder für andere betreibst, müssen ihren Quellcode unter der AGPL anbieten; eine kommerzielle Lizenz ohne diese Pflichten gibt es über <a href="https://teufel-it.de">teufel-it.de</a>.<br>
Bitwarden, 1Password, Passbolt, Team Password Manager und die anderen genannten Produkte sind Marken ihrer Inhaber. Kennwort steht mit diesen Unternehmen in keiner Verbindung.</sub>

</div>
