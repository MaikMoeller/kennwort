---
title: Backups
description: >-
  Kennwort sichern und wiederherstellen: automatische Backups mit Aufbewahrung, Auslagern, die
  Mitteilung bei altem oder gescheitertem Backup, Prüfen mit verify und eine Probe der
  Wiederherstellung.
---

# Backups

Alles, was der Server weiß, steht in einer SQLite-Datei (`/data/kennwort.db` im Image). Ein Backup
ist eine Kopie dieser Datei; der Server macht sie selbst, während er läuft: in festen Abständen
oder auf Befehl.

## Automatische Backups einrichten

Mit einem Verzeichnis für Backups sichert der Server selbst, ohne cron:

```sh
KENNWORT_BACKUP_DIR=/backups
```

| Einstellung | Standard | Bedeutung |
| --- | --- | --- |
| `KENNWORT_BACKUP_DIR` | – | Verzeichnis für die Backups, als absoluter Pfad; ohne sichert der Server nicht selbst |
| `KENNWORT_BACKUP_INTERVAL_HOURS` | `24` | Abstand zwischen zwei Backups in Stunden |
| `KENNWORT_BACKUP_KEEP` | `7` | so viele Backups bleiben liegen; ältere löscht der Server |
| `KENNWORT_BACKUP_MAX_AGE_HOURS` | drei Abstände | ab diesem Alter des letzten Backups bekommen Inhaber und Admins eine [Mitteilung](#die-mitteilung); nie kleiner als der Abstand |

Das erste Backup entsteht eine Minute nach dem Start, danach eins je Abstand, gerechnet vom letzten
Backup, auch über einen Neustart hinweg. Die Dateien heißen `kennwort-<JJJJMMTT>T<hhmmss>Z.db`
(Zeit in UTC) und sind so gebaut und geprüft wie die von [`backup`](#backup-von-hand). Der Server
löscht nur Dateien mit genau diesem Namen direkt im Verzeichnis; alles andere dort bleibt liegen.
Während ein Backup entsteht, beantwortet der Server kurz keine Anfragen: bei den Datenbanken
kleiner Betriebe ein Augenblick.

Das Verzeichnis gehört auf einen **anderen Datenträger** als die Datenbank; ein Backup im selben
Volume übersteht einen Fehler in der Datenbank, aber nicht den Verlust des Volumes. Der Server muss
hineinschreiben dürfen (Benutzer 65532 im Image):

```yaml
# Docker Compose: compose.override.yaml neben compose.yaml
services:
  kennwort:
    environment:
      KENNWORT_BACKUP_DIR: /backups
    volumes:
      - /mnt/backup/kennwort:/backups   # chown 65532:65532, chmod 700
```

```ini
# Podman Quadlet: in [Container] von kennwort.container, KENNWORT_BACKUP_DIR=/backups in kennwort.env
Volume=/mnt/backup/kennwort:/backups:Z
```

## Die Backups auslagern

Auch eine zweite Platte im selben Rechner verbrennt mit. Hol die Dateien regelmäßig vom Server;
Einträge und Tresore stehen darin nur verschlüsselt ([Was ein Backup enthält](#was-ein-backup-enthalt)),
sie gehören aber trotzdem nur in Hände, denen du die Datenbank gäbest.

```sh
# rsync auf einen anderen Rechner; --ignore-existing fasst vorhandene Kopien nie an
rsync -a --ignore-existing --exclude '*.partial-*' /mnt/backup/kennwort/ backup@nas.example.de:kennwort/

# restic: verschlüsselt, dedupliziert, mit eigener Aufbewahrung
restic -r sftp:backup@nas.example.de:/srv/restic/kennwort backup --exclude '*.partial-*' /mnt/backup/kennwort
restic -r sftp:backup@nas.example.de:/srv/restic/kennwort forget --keep-daily 14 --keep-monthly 12 --prune
```

Beides läuft auf dem Host, etwa als systemd-Timer einmal am Tag; die Uhrzeit des Backups wandert
(nach einem Neustart, einem Fehlschlag oder einem Backup von Hand), darauf abstimmen muss man
nichts. Eine fertige Datei ändert sich nie mehr: Der Server schreibt jedes Backup zuerst als
`….partial-…`, deshalb der Ausschluss, und benennt es erst um, wenn es geprüft ist.

## Die Mitteilung { #die-mitteilung }

Inhaber und Admins jeder Firma auf dem Server bekommen eine [Mitteilung](mitteilungen.md), in der
Glocke und, wo eingeschaltet, als Push, wenn

- ein automatisches Backup **scheitert** (Verzeichnis fehlt, kein Platz, kein Schreibrecht); der
  Server versucht es danach jede Stunde wieder, oder
- das letzte Backup **älter als die Frist** ist (`KENNWORT_BACKUP_MAX_AGE_HOURS`); solange nie eins
  lief, zählt die Zeit seit dem Start des Servers.

Jede Störung wird einmal gemeldet und erst wieder, wenn zwischendurch ein Backup gelang.
Mitglieder bekommen nichts. Das Log nennt den Grund (`automatic backup failed`), die
[Betreiber-Auskunft](verwaltung.md#betreiber-auskunft) den Zeitpunkt des letzten Backups.

Ohne `KENNWORT_BACKUP_DIR` gibt es die Mitteilung zum Alter nur, wenn du die Frist setzt: für
Server, die mit `backup` und cron sichern. Wer anders sichert, etwa mit Snapshots des Volumes,
lässt beides weg; davon erfährt Kennwort nichts.

## Backup von Hand { #backup-von-hand }

```sh
# Docker Compose
docker compose exec kennwort /app/kennwort-server backup /data/backups/kennwort-$(date +%F).db
docker compose cp kennwort:/data/backups/kennwort-$(date +%F).db ./

# Podman Quadlet
podman exec kennwort /app/kennwort-server backup /data/backups/kennwort-$(date +%F).db
podman cp kennwort:/data/backups/kennwort-$(date +%F).db ./
```

`backup` liest mit SQLites `VACUUM INTO` einen einzigen Moment der Datenbank, auch während Personen
Einträge speichern; eine halbe Transaktion kommt nie hinein. Die Kopie entsteht zuerst unter einem
anderen Namen, wird mit `PRAGMA integrity_check` geprüft und erst dann umbenannt: Eine Datei unter
dem Namen des Backups ist immer ganz. Eine vorhandene Datei überschreibt `backup` nie, und die
Kopie darf nur ihr Besitzer lesen (0600). Der Befehl braucht nur `KENNWORT_DATABASE`, nicht das
Sitzungsgeheimnis. Den Zeitpunkt vermerkt er in der Datenbank; die
[Betreiber-Auskunft](verwaltung.md#betreiber-auskunft) nennt ihn als `lastBackupAt`.

Einfach die Datei kopieren, während der Server läuft, ist kein Backup: Im WAL-Modus liegt ein Teil
der Daten in `kennwort.db-wal`, und die Kopie kann mitten in einem Schreibvorgang liegen.

## Ein Backup prüfen

```sh
docker compose exec kennwort /app/kennwort-server verify /backups/kennwort-20261211T030100Z.db
# {"time":"…","level":"info","message":"backup intact","file":"…","migrations":29}
```

`verify` liest die Datei, ohne sie oder die Datenbank zu ändern, und braucht keine Einstellung: Es
meldet `backup intact` (Code 0) oder `backup not usable` (Code 1) mit dem Grund: `no-backup` (keine
Datei), `damaged-backup` (beschädigt), `not-kennwort` (keine Datenbank von Kennwort) oder
`newer-schema` (von einer neueren Version).

Geprüft wird der Aufbau der Datei mit SQLites `integrity_check` (Seiten, Indexe, Verweise) und das
Schema, also ob `restore` sie annähme. Ein einzelnes verfälschtes Byte im Inhalt eines Eintrags
erkennt das nicht sicher. Gegen Fehler beim Übertragen hilft eine Prüfsumme: `sha256sum` vor und
nach dem Kopieren vergleichen oder `restic check --read-data`. Verfälschte verschlüsselte
Inhalte lehnt spätestens das Gerät ab, das sie entschlüsseln will.

## Was ein Backup enthält

Das Backup ist so verschlüsselt wie die Datenbank selbst; der Server hat nie mehr:

| Steht im Backup | Steht nicht im Backup |
| --- | --- |
| Einträge, Tresorschlüssel und Kontozustand, verschlüsselt (XChaCha20-Poly1305, gebunden an Eintrag, Tresor und Version) | ein Klartext-Eintrag, ein Passwort, ein Tresorname |
| öffentliche Schlüssel, Zertifikate mit den Namen der Mitglieder, die Richtlinie mit dem Firmennamen und die signierten Mitglieder-Protokolle | Account Key, Geräteschlüssel (Secret Key), Passphrase, Notfall-Blatt (Recovery Kit), ein privater Schlüssel eines Kontos oder der Firma |
| die Anmeldedaten des Servers: Prüfwerte für die Anmeldung mit Passphrase, Passkey-Zugangsdaten (öffentlich), laufende Sitzungen (höchstens 7 Tage gültig) | der Einrichtungs-Code und das Sitzungsgeheimnis (`KENNWORT_AUTH_SECRET`); die stehen in den Einstellungen, nicht in der Datenbank |
| Mitteilungen, Protokoll der Firma, Einmal-Links (deren Inhalt verschlüsselt), der VAPID-Schlüssel für Web-Push, die Zuordnung zum Anmeldedienst | – |

Wer ein Backup stiehlt, kann also nichts entschlüsseln ([Bedrohungsmodell](plan.md#bedrohungsmodell),
„Datenbank gestohlen“). Er liest aber die Namen von Firma und Mitgliedern und kann versuchen,
Passphrasen offline zu raten: Dagegen helfen der Secret
Key (128 Bit, nie auf dem Server) und Argon2id. Mit den Sitzungen darin und dem
Sitzungsgeheimnis könnte er sich bis zu sieben Tage als angemeldetes Gerät ausgeben, ohne etwas zu
lesen. Bewahre Backups deshalb so auf wie die Datenbank: nur für Betreiber lesbar, verschlüsselt,
wenn sie außer Haus liegen.

## Wiederherstellen

Nur bei gestopptem Server. Beim Zurückspielen in einen laufenden Server gingen alle seine weiteren
Schreibvorgänge still verloren; `restore` verweigert das deshalb (`"reason":"in-use"`).

```sh
# Docker Compose
docker compose stop kennwort
docker compose cp ./kennwort-2026-11-23.db kennwort:/data/backups/
docker compose run --rm kennwort restore /data/backups/kennwort-2026-11-23.db
docker compose up -d

# Podman Quadlet
systemctl stop kennwort-caddy kennwort
podman run --rm -v kennwort-data:/data -v "$PWD/kennwort-2026-11-23.db:/restore.db:ro,Z" \
  ghcr.io/speicherstadt/kennwort:<version> restore /restore.db   # die Version aus kennwort.container
systemctl start kennwort-caddy
```

`restore` nimmt nur ein unbeschädigtes Backup von Kennwort, das von dieser oder einer älteren Version
stammt; eine ältere migriert der Server beim Start. Die ersetzte Datenbank bleibt als
`kennwort.db.replaced-<zeit>` daneben liegen, bis du sie löschst. Auf einen neuen Server
zurückspielen geht genauso: Volume anlegen, `restore`, starten, mit demselben
`KENNWORT_AUTH_SECRET` und derselben `KENNWORT_PUBLIC_URL` (Passkeys hängen am Host).

Was nach dem Backup geschrieben wurde, ist danach weg: neue Einträge, Änderungen, Mitglieder. Für
die Geräte sieht ein älteres Backup aus wie ein Server, der einen alten Stand zurückspielt: Ein
Gerät, das schon einen neueren Stand eines Tresor-Protokolls oder seines Kontozustands geprüft hat,
nimmt keinen älteren an und zeigt, was er betrifft, nicht an, statt ihm zu trauen (E-07, E-13 im
[Sicherheitsdesign](sicherheitsdesign.md)). Auch das
[Protokoll](verwaltung.md#protokoll) meldet dann jedem Konto, das mehr davon gesehen hatte, dass sein Ende
fehlt oder neu geschrieben ist. Sag deshalb den Inhabern und Admins, wann du welches Backup eingespielt
hast: Nur damit können sie die Meldung von einem Angriff unterscheiden und den
[neuen Stand annehmen](verwaltung.md#neuen-stand-annehmen), jeder für sein Konto.

Damit möglichst wenig verloren geht, nimm immer das jüngste Backup, und mach eins vor jedem Update.

Hat jemand nach dem Backup seine [Passphrase geändert](konto.md#passphrase-andern), kennt der
Server wieder nur die alte: Die neue lehnt er ab, und die alte nehmen die Geräte nicht mehr, die
von der Änderung wissen. Die Person entsperrt mit ihrem Passkey oder über **Passphrase vergessen?**
mit dem Notfall-Blatt und wählt dabei eine neue Passphrase.

## Die Wiederherstellung proben

Ein Backup, das nie zurückgespielt wurde, ist eine Hoffnung. Zweimal im Jahr, auf einem anderen
Rechner und ohne den echten Server anzufassen:

1. Ein ausgelagertes Backup holen und prüfen: `kennwort-server verify <datei>`.
2. In ein leeres Verzeichnis zurückspielen und einen Server darauf starten, mit dem echten
   `KENNWORT_AUTH_SECRET` und nur lokal erreichbar. Mit einer anderen Adresse gelingt die Anmeldung
   mit Passphrase und Geräteschlüssel, nicht mit Passkey:

    ```sh
    docker run --rm -v "$PWD/probe:/data" -v "$PWD/kennwort-20261211T030100Z.db:/restore.db:ro" \
      ghcr.io/speicherstadt/kennwort:<version> restore /restore.db
    docker run --rm -v "$PWD/probe:/data" -p 127.0.0.1:8100:8100 \
      -e KENNWORT_AUTH_SECRET -e KENNWORT_UPDATE_CHECK=false -e KENNWORT_PUSH=false \
      ghcr.io/speicherstadt/kennwort:<version>
    ```

    Das Verzeichnis `probe` und die Backup-Datei müssen dem Benutzer 65532 gehören: Die Datei darf
    nur ihr Besitzer lesen (0600), und eine Datei, die der Server nicht lesen kann, meldet er als
    `damaged-backup`.

3. Unter `http://localhost:8100` anmelden, einen Tresor öffnen, einen Eintrag lesen.
4. Den Container stoppen und `probe` löschen. Notieren, wie lange es gedauert hat.

Geprüft wird beides in CI: ein Test macht ein Backup eines laufenden Servers mit Weber Haustechnik,
spielt es in einen frischen Server zurück und öffnet Jonas' Konto dort wie die Kommandozeile, mit
jeder Prüfung (`apps/cli/src/backup-restore.integration.test.ts`); die Server-Tests prüfen die
Weigerungen (`apps/server/src/operations`).
