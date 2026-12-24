---
title: Verwaltung
description: >-
  Kennwort für Inhaber und Admins: Mitglieder, Rollen, Firmen-Richtlinien, Tresore, Protokoll,
  Sicherheitsbericht, die Grenzen des Servers und sein Betrieb.
---

# Verwaltung

Diese Seite ist der Überblick für Inhaber und Admins: was es zu verwalten gibt und wo es steht.
Jede Änderung an Mitgliedschaften unterschreibt ein Gerät; der Server speichert sie nur und kann
niemandem heimlich Zugriff geben.

## Mitglieder und Rollen

| Aufgabe | Wer | Wo |
| --- | --- | --- |
| Jemanden einladen und bestätigen | Inhaber, Admin | [Mitglieder einladen](konto.md#mitglieder-einladen) |
| Rolle ändern (Inhaber, Admin, Mitarbeiter) | Inhaber | [Rollen](konto.md#rollen) |
| Jemanden aus der Firma entfernen | Inhaber, Admin | [Austritt aus der Firma](konto.md#austritt-aus-der-firma) |
| Neuen Firmenschlüssel anlegen | Inhaber, Admin | [Neuer Firmenschlüssel](konto.md#neuer-firmenschlussel) |
| Neue Personen über den Anmeldedienst aufnehmen | Inhaber, Admin | [Anmeldedienst](anmeldedienst.md#neue-personen-aufnehmen) |

## Firmen-Richtlinien

Unter **Team → Mitglieder → Firmen-Richtlinien** legt ein Inhaber fest, was für alle gilt:
die Zeit bis zum automatischen Sperren ([Automatisch sperren](konto.md#automatisch-sperren)) und
die Wiederherstellung durch die Firma ([Wiederherstellung durch die Firma](konto.md#firmen-recovery)). Die
Richtlinien sind mit dem Firmenschlüssel unterschrieben; der Server kann sie nicht ändern.

## Tresore

Tresore ordnen die Zugänge. Wer einen Tresor verwaltet, gibt Personen direkt Zugriff – auch
mehreren auf einmal oder auf Zeit –, beantwortet Zugriffsanfragen und nimmt Personen wieder heraus;
danach wechselt Kennwort den Tresor-Schlüssel und setzt alles, was die Person lesen konnte, auf
„Zum Ändern“. Mehr unter [Tresore](tresore.md) und [Team](team.md).

## Nachvollziehen und prüfen

- **Protokoll**: wer wann was getan hat, als Hash-Kette, die sich nicht stellenweise ändern lässt, zu
  lesen unter [Protokoll](#protokoll);
  Exporte, Einmal-Links und Wiederherstellungen stehen darin, ebenso die Sperre einer Herkunft nach
  einer Serie falscher Anmeldungen (`sign-in-locked`, höchstens ein Eintrag je Konto in 15 Minuten).
- **Neues Gerät**: Meldet sich ein Gerät an, das ein Konto noch nicht kannte, bekommt die Person
  eine [Mitteilung](mitteilungen.md) mit Link zu ihrer Geräteliste.
- **Sicherheits-Übersicht und Monatsbericht**: schwache, mehrfach verwendete und geleakte
  Passwörter, für Inhaber und Admins jeden Monat als Bericht ([Sicherheits-Übersicht](sicherheit.md)).
- **Export**: Inhaber und Admins exportieren Tresore verschlüsselt, als KeePass-Datei oder CSV
  ([Import und Export](import-export.md)).

## Protokoll

**Einstellungen → Firma → Protokoll** zeigt Inhabern und Admins das Protokoll der Firma (auch Audit-Log genannt): Zeit,
Person, Aktion und worum es ging, das Neueste zuerst. Mitglieder sehen den Punkt nicht, und der
Server gibt ihnen das Log auch nicht heraus. Wer einen einzelnen Eintrag geöffnet hat, steht nicht
darin.

- **Filter**: Zeitraum (ganze Tage nach der Uhr deines Geräts), Person (wer etwas getan hat oder wen
  es betrifft), Aktion und Tresor (auch Exporte, die alle Tresore enthielten). Dein Gerät filtert
  selbst: Der Server erfährt nicht, wonach du suchst, und kann nichts mit dem Filter begründen, was er
  weglässt.
- **Seitenweise**: Kennwort lädt zuerst die neuesten 500 Ereignisse und ältere erst, wenn der Filter,
  „Weitere anzeigen“, ein Export oder „Ganzes Protokoll prüfen“ sie braucht.
- **Namen**: Ein Name ohne Zusatz ist mit dem Firmenschlüssel unterschrieben. Hat ihn niemand
  unterschrieben, steht „(Name unbestätigt)“ dabei. Konten und Tresore, die dein Gerät nicht kennt,
  stehen mit dem Anfang ihrer ID da.

### Was dein Gerät prüft

Dein Gerät rechnet die Hash-Kette über alles Geladene selbst nach, auch von einer Seite zur nächsten,
und sagt unter **Prüfung**, wie weit es gekommen ist: „Alle … Ereignisse geprüft“ erst, wenn das erste
Ereignis dabei ist, sonst die Nummern von bis. Fehlt eine Zeile, wurde eine geändert oder passt eine
Unterschrift nicht, steht dort rot **„Das Protokoll stimmt nicht.“** mit der Nummer. Außerdem merkt
sich dein Konto, wie lang das Protokoll war und womit es endete. Ist es beim nächsten Mal kürzer oder
anders, meldet die Seite auch das, zusätzlich zu allem, was sie in der Kette findet.

### Neuen Stand annehmen

Wurde der Server aus einem [Backup](backup.md#wiederherstellen) wiederhergestellt, ist das Protokoll
kürzer oder anders, als dein Konto es kennt. Die Meldung bleibt, bis du **Neuen Stand annehmen** wählst.

1. Frag, wer den Server betreibt, ob ein Backup eingespielt wurde und wann.
2. Wenn ja: **Neuen Stand annehmen**, den Dialog lesen und bestätigen. Er sagt, wie viele Ereignisse
   dein Konto gesehen hatte und wie viele der Server noch zeigt, oder ab wo sie ersetzt sein können.
3. Wenn nein: Brich ab. Dann hat jemand das Protokoll gekürzt oder umgeschrieben, und nach dem
   Annehmen meldet dein Konto das nicht mehr.

Den Knopf gibt es nur, wenn die Kette selbst bis zum ersten Ereignis stimmt. Er gilt für dein Konto auf
allen Geräten; andere Inhaber und Admins entscheiden selbst. Wird das Protokoll danach wieder kürzer,
meldet die Seite es neu.

### Was die Prüfung nicht beweist

Auch wenn alles grün ist, weißt du nicht,

- ob am Ende etwas fehlt, wovon dieses Gerät noch nichts weiß: Die neuesten Ereignisse kann der
  Server zurückhalten;
- ob der Server alles aufgeschrieben und nichts erfunden hat: Die meisten Zeilen schreibt er selbst.
  Nur Exporte, Wiederherstellungen, erneuerte Schlüssel und geöffnete Notfallzugriffe hat ein Gerät
  unterschrieben;
- ob die Zeiten stimmen: Sie sind die Uhr des Servers.

**„Unterschrift nicht prüfbar“** heißt: Dein Gerät kennt den Schlüssel nicht, mit dem die Zeile
unterschrieben ist. Das kommt vor, wenn ein Konto oder seine neuen Schlüssel noch nicht
bestätigt sind oder jemand sie zweimal erneuert hat, bevor sie bestätigt waren. Es kann auch eine Fälschung sein; frag die Person, ob
sie das war. Unter **Prüfung** steht, wie viele es sind, und grün wird sie dann nicht. Kann der Schlüssel
an dieser Stelle nur ein anderer gewesen sein, meldet die Seite die Zeile als falsch.

### Protokoll exportieren

**Als CSV** und **Als JSON** schreiben genau die Ereignisse der gefilterten Ansicht in eine Datei, auch
die noch nicht angezeigten, das älteste zuerst. Davor lädt und prüft dein Gerät das ganze Protokoll. Der
Export steht selbst im Protokoll, mit Format und Zahl der Zeilen und von deinem Gerät unterschrieben;
ohne diesen Eintrag gibt es keine Datei.

- **CSV** ist für die Tabellenkalkulation. Zellen, die dort eine Formel wären, beginnen mit einem
  Hochkomma, damit ein Name wie `=…` nichts ausführt.
- **JSON** enthält dazu den Filter, das Ergebnis der Prüfung und jedes Ereignis so, wie es in der Kette
  steht. Ungefiltert lässt sich die Kette damit ohne Kennwort nachrechnen
  ([P-20](sicherheitsdesign.md#p-20-audit-log)).

Stimmt das Protokoll nicht oder ist eine Unterschrift nicht prüfbar, gibt es den Export trotzdem; das
JSON nennt beides. In der CSV sagt die Spalte `signature_check` je Zeile `checked` (geprüft), `unchecked`
(nicht prüfbar), `wrong` (falsch), `unknown` (die Prüfung kam nicht bis dorthin) oder `none` (vom Server
geschrieben, ohne Unterschrift). Ob die Kette stimmt, steht nur im JSON. Sperrst du Kennwort, während der Export läuft, entsteht keine Datei.

## Grenzen

Der Server nimmt und speichert nicht beliebig viel. So kann ein einzelnes Konto, oder wer eine
Sitzung gestohlen hat, weder den Arbeitsspeicher noch die Platte für alle Firmen des Servers füllen.

Fest sind:

- **Anfragen**: höchstens 2 MiB je Anfrage, auf jeder Route und auch ohne Anmeldung. Mehr lehnt der
  Server mit `413` ab; mit `docker/Caddyfile` reicht schon Caddy nicht mehr weiter.
- **Einträge**: höchstens 1 MiB je Version eines Eintrags, gemessen an der Anfrage, wie sie
  übertragen wird; der verschlüsselte Inhalt selbst darf damit rund 780 KB haben. Dateien gehören
  nicht in einen Eintrag.
- **Audit-Ereignisse**, die ein Konto selbst unterschreibt (Export, Recovery, Schlüsselwechsel,
  Notfallzugriff): höchstens 1 000 je Konto in 24 Stunden.
- **Schlüssel erneuern**: Wer seine Konto-Schlüssel erneuert ([Schlüssel erneuern](konto.md#schlussel-erneuern)), schickt
  alle seine Tresor-Schlüssel in einer Anfrage, einen je Tresor und Schlüsselwechsel. In 2 MiB passen
  rund 1 200 davon.
- **Protokoll lesen**: `GET /api/audit` antwortet in Seiten von höchstens 500 Ereignissen;
  `next` nennt die Folgenummer für `?from=`, `null` nach der letzten Seite. Rückwärts ab dem neuesten
  geht es mit `?before=end`, dann mit `?before=` und der Nummer aus `previous`.
- **Anmeldung**: Abgelaufene Anmelde-Anfragen und Fehlversuche, die für die Sperre nicht mehr zählen,
  löscht der Server beim Start und danach jede Stunde.

Einstellbar je Server, als Umgebungsvariable ([Installation](installation.md#einstellungen)):

| Grenze | Einstellung | Standard |
| --- | --- | --- |
| Tresore je Firma | `KENNWORT_LIMIT_VAULTS` | 1 000 |
| Tresore, die ein Konto angelegt hat | `KENNWORT_LIMIT_VAULTS_PER_ACCOUNT` | 200 |
| Versionen je Eintrag | `KENNWORT_LIMIT_VERSIONS` | 1 000 |
| Speicher für Einträge je Firma, in MiB | `KENNWORT_LIMIT_STORAGE_MB` | 1 024 |

Jede Grenze ist eine ganze Zahl ab 1. Der Speicher zählt die verschlüsselten Daten und Unterschriften aller
Versionen aller Einträge der Firma. Der persönliche Tresor jedes Mitglieds zählt zu den Tresoren.

Ist eine Grenze erreicht, lehnt der Server ab, und die App sagt, welche es ist: beim Speichern
eines Eintrags (zu groß, zu viele Versionen, Speicher voll) und beim Anlegen eines Tresors. Bei vollem Speicher bleibt eine abgelehnte Änderung auf dem Gerät
und wird gespeichert, sobald wieder Platz ist. Der Server löscht von sich aus keine Version: Platz
entsteht erst, wenn Einträge endgültig gelöscht werden (dann fallen frühere Versionen weg, auch über
einer vollen Grenze) oder du die Grenze anhebst und den Server neu startest. Ein Eintrag, der seine
höchste Zahl an Versionen erreicht hat, lässt sich nicht mehr ändern; lege ihn dann neu an.

Eine Ausnahme macht der Schlüsselwechsel: Verlässt jemand einen Tresor, schreibt Kennwort jeden
Eintrag unter dem neuen Schlüssel neu ([Team](team.md)). Diese eine neue Version je Eintrag nimmt
der Server auch über der Versions- und der Speicher-Grenze an und zählt sie mit, bis die Firma das
Doppelte ihrer Speicher-Grenze belegt. Sicherheit geht hier vor: Kein Eintrag bleibt wegen einer
vollen Grenze mit dem alten Schlüssel lesbar. Die Decke braucht es, weil sich ein Schlüssel
beliebig oft wechseln lässt; über ihr sagt die App „Speicher voll“, und der Eintrag bleibt mit dem
alten Schlüssel lesbar, bis du die Grenze anhebst.

Der Speicher gilt für die Firma als Ganzes: Ein einzelnes Mitglied mit Schreibrecht, oder wer
dessen Sitzung gestohlen hat, kann ihn ausschöpfen. Danach speichert in der Firma niemand mehr, bis
Einträge endgültig gelöscht werden oder du die Grenze anhebst.

## Den Server betreiben

[Installation](installation.md), [Backups](backup.md) und [Updates](updates.md) beschreiben den
Betrieb. Erscheint ein neues Release, bekommen Inhaber und Admins eine Mitteilung in der App.
Wer Daten zu einer Person herausgeben oder löschen muss, findet das unter
[Datenschutz](datenschutz.md).

Der Server läuft als **ein Prozess mit einer Datenbank**: Die Live-Verbindungen der Geräte und die
Zähler der Anmelde-Limits liegen in seinem Speicher. Zwei Server auf derselben Datenbank oder
mehrere Instanzen hinter einem Lastverteiler sind nicht vorgesehen. Auf `docker stop`, `systemctl
stop` und Strg+C (SIGTERM, SIGINT) beendet er sich sofort und sauber: Er schließt die offenen
Verbindungen und schreibt alles in die Datenbank-Datei zurück.

### Die Betreiber-Auskunft { #betreiber-auskunft }

`/health` sagt nur, ob der Server antwortet. Mehr erfährt, wer ihn betreibt: Version, Stand des
Schemas, Größe der Datenbank, freien Platz daneben, Zeitpunkt des letzten
[Backups](backup.md) und die Zahl der Firmen. Dafür setzt du ein eigenes Token aus mindestens
32 zufälligen Zeichen (nicht das Sitzungsgeheimnis), etwa mit `openssl rand -base64 48`, und
startest neu:

```sh
KENNWORT_OPERATOR_TOKEN=…
```

Dann auf dem Server:

```sh
docker compose exec kennwort /app/kennwort-server status    # Podman: podman exec kennwort …
```

```json
{
  "version": "1.2.3",
  "startedAt": "2026-12-11T08:00:00.000Z",
  "schema": { "applied": 29, "known": 29 },
  "database": { "bytes": 1437696, "freeBytes": 62741278720 },
  "lastBackupAt": "2026-12-10T03:00:00.000Z",
  "companies": 2
}
```

Weicht `schema.applied` von `known` ab, passt die Datenbank nicht zur Version des Servers
([Updates](updates.md)); `lastBackupAt` ist `null`, solange nie ein Backup lief. Der Befehl fragt
`GET /operator/status` auf dem Server selbst mit dem Token als `Authorization: Bearer …`; ein
Monitoring im selben Container-Netz kann das genauso.

- **Ohne Token keine Auskunft.** Ohne die Einstellung gibt es den Pfad nicht (404), mit falschem
  oder fehlendem Token antwortet er 401. Woher eine Anfrage zu kommen behauptet, zählt nicht: weder
  die Adresse der Gegenstelle noch `Host` oder ein `Forwarded`-Header.
- **Nicht von außen.** Das mitgelieferte Caddyfile reicht `/operator` nicht durch, und der Server
  beantwortet keine Anfrage, die ein Proxy weitergereicht hat (`Forwarded`, `X-Forwarded-*`,
  `X-Real-IP`, `Via`), auch nicht mit Token. `kennwort-server status` folgt keiner Weiterleitung und
  fragt gar nicht erst, wenn für den Container ein Proxy eingestellt ist (`HTTP_PROXY`,
  `ALL_PROXY`), der `127.0.0.1` nicht über `NO_PROXY` ausnimmt (sind `NO_PROXY` und `no_proxy`
  beide gesetzt, in beiden). Das Token verlässt den Server so nicht.
- **Keine Geheimnisse, keine Namen.** Die Antwort enthält nur die Felder oben; das Token steht
  in keinem Log.

### Angriffe erkennen: Sicherheits-Log und fail2ban { #sicherheits-log }

Der Server schreibt für jeden Angriffsversuch auf eine Anmeldung eine eigene Log-Zeile (JSON, Stufe
`warn`, `"message":"security"`), getrennt vom Anfrage-Log:

| `event` | Wann |
| --- | --- |
| `sign-in-failed` | eine Anmeldung mit falscher Passphrase oder falschem Wiederherstellungsschlüssel (Recovery Key), auch die falsche Passphrase beim Löschen des Kontos |
| `sign-in-locked` | der Fehlversuch, der diese Herkunft an diesem Konto sperrt (fünf in 15 Minuten); dazu ein Eintrag im Protokoll, höchstens einer je Konto in 15 Minuten |
| `sign-in-while-locked` | ein weiterer Versuch aus einer gesperrten Herkunft |
| `rate-limited` | eine Adresse hat das Limit einer Anmelde-Route erreicht (Antwort 429), mit `path` |

```json
{"time":"2026-12-11T09:14:03.512Z","level":"warn","message":"security","event":"sign-in-failed","address":"203.0.113.7","account":"3q2-7wAAAAAAAAAAAAAAAA"}
```

`address` ist die Adresse der Verbindung, hinter einem Reverse Proxy (`KENNWORT_BEHIND_PROXY=true`)
die, die der Proxy selbst angehängt hat; was ein Fremder in `X-Forwarded-For` schreibt, kommt nie
ins Log. Das gilt nur, solange niemand außer dem Proxy den Port des Servers erreicht – wie in
`docker/compose.yaml` und den Quadlet-Units. `account` steht nur da, wenn es das Konto gibt; was
jemand als Kontonamen eintippt, schreibt der Server nicht mit. Token, Schlüssel und Passphrasen
stehen in keinem Log. Mit `KENNWORT_LOG_ADDRESSES=false` lässt der Server die Adresse weg
([Datenschutz](datenschutz.md#das-log-des-servers)); mit `KENNWORT_LOG_LEVEL=error` fehlen die
Zeilen ganz.

Ein Beispiel für [fail2ban](https://github.com/fail2ban/fail2ban), das eine Adresse nach zehn
Fehlversuchen in zehn Minuten für eine Stunde sperrt. Der Filter:

```ini
# /etc/fail2ban/filter.d/kennwort.conf
[Definition]
failregex = ^(?:\S+ \S+ )?\{"time":"[^"]*","level":"warn","message":"security","event":"sign-in-failed","address":"<ADDR>"
```

Der Anfang `^(?:\S+ \S+ )?` gehört dazu: Der Filter passt nur auf eine Zeile, die mit der
Sicherheitszeile beginnt (im Journal stehen Rechner und Unit davor), nie auf denselben Text
mitten in einer anderen Zeile. Er zählt mit Absicht nur `sign-in-failed`, denn die beiden anderen
Zeilen entstehen auch bei Unbeteiligten, und die würden mit ausgesperrt:

- `sign-in-while-locked` schreibt auch die Person selbst auf einem neuen Gerät ohne Sitzung, wenn
  jemand dieselbe Adresse (etwa im selben Büronetz oder /64) gesperrt hat.
- `rate-limited` kann eine fremde Webseite auslösen: Sie lässt den Browser ihrer Besucher Anfragen
  an deinen Server schicken, und die kommen von deren Adresse. Einen Fehlversuch bringt sie so
  nicht zustande; die Anmeldung nimmt nur JSON an, und das schickt ein Browser nicht ungefragt an
  eine fremde Seite.

Und das Jail, hier für Podman Quadlet oder Docker mit dem Log-Treiber `journald`:

```ini
# /etc/fail2ban/jail.d/kennwort.conf
[kennwort]
enabled = true
filter = kennwort
backend = systemd
journalmatch = CONTAINER_NAME=kennwort
port = http,https
maxretry = 10
findtime = 10m
bantime = 1h
```

Passe es an deine Installation an und prüfe es mit `fail2ban-regex`, bevor du dich darauf verlässt:

- Sieh zuerst im Log nach, dass `address` die Adresse des Clients zeigt und nicht die des Proxys;
  sonst stimmt `KENNWORT_BEHIND_PROXY` nicht, und fail2ban sperrte den Proxy.
- Pakete an einen Container laufen nicht durch die Kette `INPUT`. Bei Docker gehört die Sperre in
  `DOCKER-USER` (`chain = DOCKER-USER`), sonst in die Kette für weitergeleitete Pakete.
- Das mitgelieferte `compose.yaml` schreibt die Logs mit dem Treiber `json-file`, nicht ins
  Journal, und der Container heißt dort anders (`docker ps`). Stell dafür den Treiber des Dienstes
  `kennwort` auf `journald` um, oder lass fail2ban eine Datei lesen, in die du das Log des
  Containers schreibst: eine Zeile des Servers je Zeile, ohne Präfix davor.
- Teilen sich mehrere Personen eine Adresse, etwa das Büro hinter einem Router, zählen ihre
  Fehlversuche zusammen: Trag eure eigene Adresse unter `ignoreip` ein.
