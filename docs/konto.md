---
title: Konto und Entsperren
description: >-
  Wie man in Kennwort eine Firma anlegt, eine Einladung annimmt, das Notfall-Blatt sichert, auf
  einem neuen Gerät entsperrt, Schlüssel erneuert, Notfallzugriff gibt, wann Kennwort sich selbst sperrt, wie man es als
  App installiert und was ohne Verbindung geht.
---

# Konto und Entsperren

Alle Schlüssel entstehen auf deinem Gerät. Einträge und Tresore bekommt der Server nur
verschlüsselt; lesen kann er unter anderem die Namen von Firma und Mitgliedern
([Datenschutz](datenschutz.md)). Deine Passphrase verlässt das Gerät nie. Wie das im Einzelnen geschützt ist, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-01-konto-anlegen).

## Firma anlegen

Wer einen Kennwort-Server betreibt, setzt in seinen Einstellungen einen Einrichtungs-Code
(`KENNWORT_SETUP_CODE`, mindestens 16 Zeichen). Mit ihm legt der erste Inhaber eine Firma an:

1. **Firma anlegen** wählen, den Einrichtungs-Code eingeben.
2. **Firmenname** und **Dein Name** eintragen. So sehen alle Mitglieder die Firma und dich. Dein
   Gerät signiert beide mit dem Firmenschlüssel, damit der Server sie nicht ändern kann; lesen kann
   er sie. Beide lassen sich [später ändern](#firmenname-und-dein-name).
3. Eine Passphrase wählen ([Regel](#passphrase-andern)). Niemand kann sie zurücksetzen, auch der
   Betreiber nicht.
4. Das Notfall-Blatt (Recovery Kit) sichern (unten) und bestätigen.

Danach zeigt die leere Liste dem Inhaber drei **erste Schritte**: den ersten Eintrag anlegen, aus
einem anderen Passwortmanager [importieren](import-export.md) und das
[Team einladen](#mitglieder-einladen). Sie verschwinden mit dem ersten Eintrag.

Ein IT-Dienstleister legt mit demselben Code weitere Firmen auf seinem Server an. Eine bestehende
Firma öffnet der Code nicht: In eine Firma kommt man nur mit einer Einladung.

## Firmenname und Dein Name

- **Firmenname**: **Einstellungen → Firma → Firmenname → Ändern**, nur für Inhaber. Er steht in der
  Seitenleiste, in den Einstellungen und auf jedem neuen Notfall-Blatt. Die Geräte der anderen zeigen
  den neuen Namen, sobald sie Kennwort das nächste Mal entsperren.
- **Dein Name**: **Einstellungen → Konto → Dein Name → Ändern**, für Inhaber und Admins. Als
  Mitarbeiter siehst du hier deinen Namen; ändern kann ihn ein Inhaber oder Admin unter
  [Mitglieder](team.md#mitglieder).

Eine neue Firma hat ihren Namen von Anfang an. Ihre Mitglieder brauchen deshalb gleich die aktuelle
Browser-Extension und App.

Wurde deine Firma angelegt, bevor Kennwort nach dem Namen fragte, steht dort **Eigene Firma**, bis ein
Inhaber einen Namen einträgt. Bring vorher Browser-Extension und Apps auf den neuen Stand: Ältere
Versionen erkennen die Firmen-Richtlinie mit Namen nicht als gültig an und bleiben bei der letzten
Sperrzeit, die sie kennen.

## Mitglieder einladen

Unter **Team → Mitglieder** stehen alle Konten deiner Firma mit ihrer Rolle. **Bestätigt**
heißt: Dein Gerät hat geprüft, dass der Firmenschlüssel genau diese Schlüssel für genau dieses Konto
und diese Rolle unterschrieben hat. Was es nicht prüfen kann, steht als **Wartet auf Bestätigung**
oder **Nicht vertrauenswürdig** da.

Als Inhaber oder Admin lädst du hier ein:

1. Gib unter **Jemanden einladen** einen Namen ein und wähle **Einladen**.
2. Kopiere den **Einladungslink** und schick ihn auf einem Weg, dem du vertraust. Er gilt sieben Tage
   und nur einmal.
3. Hat die Person ihr Konto angelegt, erscheint sie in der Liste mit **Bestätigen**. Dein Gerät prüft
   dabei, dass ihre Schlüssel zu deiner Einladung gehören; nur dann bestätigt es sie. Mit der
   Bestätigung signiert es auch den Namen aus Schritt 1 mit ihren Schlüsseln; bis dahin steht
   **Name unbestätigt** dabei ([Namen bestätigen und ändern](team.md#mitglieder)).

Bestätigen kann, wer die Einladung erstellt hat. Eine Einladung macht immer einen Mitarbeiter und
gilt für genau ein Konto, auch wenn der Server später ein zweites dafür zeigt. Einen Code vergleichst
du dabei nicht: Der Link trägt ein Geheimnis, mit dem dein Gerät die Schlüssel der Person prüft.

Solange niemand sie angenommen hat, steht die Einladung unter **Offene Einladungen**, mit Name, Tag
und Ablauf, für alle Inhaber und Admins. Deine eigenen Einladungen stehen mit dem Namen, den du
eingetippt hast; bei denen anderer nennt ihn nur der Server, darum steht **Name unbestätigt** dabei. **Zurücknehmen** macht den Link sofort ungültig, auch wenn
ihn schon jemand hat. **Link kopieren** gibt es nur auf dem Gerät, das eingeladen hat, und nur bis es
sperrt oder die Seite neu lädt: Der Server kennt den Link nicht. Fehlt er, nimm die Einladung zurück
und lade neu ein.

## Rollen

Es gibt drei Rollen: **Inhaber**, **Admin** und **Mitarbeiter**. Inhaber und Admins laden ein und
bestätigen; nur Inhaber vergeben Rollen. Als Inhaber wählst du in der Mitgliederliste bei einem
bestätigten Mitglied eine andere Rolle; deine eigene änderst du nicht, so bleibt die Firma immer mit
einem Inhaber. Bevor jemand **Inhaber** wird, fragt Kennwort nach: Ein Inhaber darf alles, auch dich
entfernen. Wer Inhaber oder Admin wird, bekommt den Firmenschlüssel verschlüsselt auf sein
Konto; sein Gerät nimmt ihn beim nächsten Öffnen der Mitglieder an, wenn er zur Firma passt.

!!! note "Admin wieder zum Mitarbeiter machen"
    Kennwort löscht dann den Firmenschlüssel auf dem Server für dieses Konto. Eine Kopie, die sein
    Gerät schon hat, bleibt dort; darum legt dein Gerät gleich einen neuen Firmenschlüssel an
    (siehe [Neuer Firmenschlüssel](#neuer-firmenschlussel)).

## Austritt aus der Firma

Verlässt jemand die Firma, wählt ein Inhaber (bei Mitarbeitern auch ein Admin) unter **Einstellungen
→ Mitglieder** neben der Person **Aus der Firma entfernen** und bestätigt. Inhaber können jeden
außer sich selbst entfernen, Admins nur Mitarbeiter. Der Server sperrt das Konto sofort: Alle
seine Geräte sind abgemeldet, und es kommt an nichts mehr heran, auch nicht mit einer Sitzung, die
es noch hat. Einladungslinks, die es verschickt hat und die noch niemand angenommen hat, gelten
nicht mehr. In der Mitgliederliste bleibt es als **Ausgetreten** stehen, denn seine Unterschriften
in den Tresoren müssen prüfbar bleiben.

Aus den Tresoren nimmt es danach das Gerät eines Verwalters, mit neuem Tresor-Schlüssel und
markierten Passwörtern (siehe [Wenn jemand geht](tresore.md#wenn-jemand-geht)): sofort das Gerät,
auf dem du entfernt hast, für die Tresore, die du verwaltest, und für alle anderen Tresore das
Gerät ihres Verwalters, sobald er Kennwort öffnet.

**Austritts-Bericht** neben einer ausgetretenen Person zeigt, was sie lesen konnte: je Tresor ihre
Rolle, seit wann und bis wann sie Mitglied war, und jeden Eintrag, den sie lesen konnte, mit den
Namen seiner geheimen Felder. Dein Gerät stellt den Bericht aus den Protokollen und Einträgen
zusammen, die es entschlüsseln kann; Tresore, in denen du nicht Mitglied bist, fehlen darin. Der
Server sieht den Bericht nie.

!!! warning "Wenn der Firmenschlüssel nicht passt"
    Zeigt Kennwort statt der Mitglieder den Hinweis, dass der Firmenschlüssel nicht zu deinem Konto
    passt, hat der Server einen anderen Schlüssel geliefert als den, den dein Gerät beim Anlegen oder
    über den Einladungslink kennt. Kennwort vertraut dann keinem Mitglied. Sprich mit dem, der den
    Server betreibt.

Wer das eigene Konto löschen will, findet das unter [Datenschutz](datenschutz.md#konto-loschen).

## Neuer Firmenschlüssel

Wer als Inhaber oder Admin geht oder zum Mitarbeiter wird, hat den alten Firmenschlüssel noch. Darum
legt das Gerät des Inhabers, der ihn entfernt oder herabstuft, sofort einen neuen an, bestätigt
damit alle, die bleiben, neu und signiert die Firmen-Richtlinie neu. Von Hand geht das unter
**Team → Mitglieder → Firmenschlüssel** (klappt beim Anklicken auf) mit
**Neuen Firmenschlüssel anlegen**, etwa wenn das
Notfall-Blatt eines Inhabers in fremde Hände geraten ist.

Unter **Firmenschlüssel** sieht jedes Mitglied den Vergleichscode des Schlüssels, den sein Konto
kennt: 60 Ziffern in zwölf Gruppen. Nach einem Wechsel zeigt Kennwort allen anderen auf der Seite
**Mitglieder** den Hinweis **Neuer Firmenschlüssel** mit dem Code des neuen. Vergleicht ihn mit dem
Code, den ein Inhaber auf seinem Gerät unter **Firmenschlüssel** sieht, am besten persönlich oder am Telefon, und wählt erst
dann **Code stimmt, übernehmen**. Bis dahin zeigt Kennwort keine Mitglieder und öffnet keinen
Tresor. Das ist Absicht: Auch wer gegangen ist, kann einen Wechsel unterschreiben, nur der Code des
Inhabers zeigt den echten. Danach kennen alle Geräte deines Kontos den neuen Schlüssel.

Wer gegangen ist, steht danach mit **Alter Firmenschlüssel** in der Liste: Was er vor dem Wechsel in
den Tresoren unterschrieben hat, bleibt prüfbar, mit dem alten Schlüssel kann er aber nichts Neues
mehr bestätigen. Einen zweiten Wechsel vom alten Schlüssel nimmt Kennwort nie an; zeigt der Server
einen, meldet die Seite einen Angriff. Die Einzelheiten stehen im
[Sicherheitsdesign](sicherheitsdesign.md#p-07-firmen-wurzelschlussel-und-zertifikate).

## Einladung annehmen

Ein Inhaber oder Admin schickt dir einen Einladungslink. Er gilt sieben Tage und nur einmal. Öffne
ihn, wähle eine Passphrase und sichere dein Notfall-Blatt. Deinen Namen trägst du nicht selbst ein:
Ihn hat angegeben, wer dich eingeladen hat, und er wird signiert, sobald dich die Person bestätigt. Der Teil des Links hinter `#` erreicht den
Server nie. Er enthält den Fingerabdruck des Firmenschlüssels, an dem dein Gerät die Firma erkennt,
und ein Geheimnis, mit dem dein Gerät deine Schlüssel an diese Einladung bindet. Erst wenn das
Gerät des Einladenden diese Bindung geprüft hat, bestätigt es deine Schlüssel für die Firma; einem
Schlüssel, den der Server unterschiebt, fehlt sie.

Bis dahin steht über deiner Liste, wer dich noch bestätigen muss: mit Namen, wenn die
Mitgliederliste für die Person einen hat (mit „Name unbestätigt“, solange nur der Server ihn
nennt), sonst „Wer dich eingeladen hat“. Solange kannst du keine
Einträge anlegen, auch keine eigenen: Dein persönlicher Tresor entsteht erst mit der Bestätigung.
Der Hinweis verschwindet von selbst, sobald du bestätigt bist; neu laden musst du nichts.

## Das Notfall-Blatt { #das-recovery-kit }

Nach dem Anlegen zeigt Kennwort einmal den Namen der Firma und drei Angaben:

| Angabe | Wofür |
| --- | --- |
| Konto-ID | sagt einem neuen Gerät und dem Server, welches Konto deins ist |
| Geräteschlüssel (Secret Key), beginnt mit `K1-` | meldet zusammen mit der Passphrase ein neues Gerät an; ohne ihn hilft eine erratene Passphrase nichts |
| Wiederherstellungsschlüssel (Recovery Key), beginnt mit `R1-` | öffnet dein Konto, wenn du die Passphrase vergisst |

Der Geräteschlüssel gehört zu deinem Konto, nicht zu einem einzelnen Gerät: Alle deine Geräte haben
denselben. Jedes merkt ihn sich beim ersten Anmelden (die Extension nur, bis du den Browser schließt),
deshalb musst du ihn nur auf einem neuen eingeben.

**Drucken** öffnet den Druckdialog deines Browsers und bringt nur das Blatt aufs Papier, eine Seite A4.
**Als PDF speichern** legt dasselbe Blatt als Datei ab. Beides trägt den Firmennamen, alle drei Angaben
mit ihrer Erklärung, die Adresse des Servers und einen QR-Code. Es entsteht auf deinem Gerät; nichts
davon geht an den Server. In der App für das Handy gibt es **Drucken** nicht.

!!! warning "Wer das Blatt hat, kommt an dein Konto"
    Konto-ID und Wiederherstellungsschlüssel reichen dafür, auch ohne deine Passphrase. Leg das Blatt an
    einen abgeschlossenen Ort und lösche ein PDF, das du nur zum Drucken gespeichert hast.

Die Schrift im PDF kennt die Buchstaben westeuropäischer Sprachen. Die meisten anderen lateinischen Buchstaben druckt
sie ohne Zusatz, aus „Şahin Bau“ wird „Sahin Bau“; andere Schriften wie Kyrillisch erscheinen als „?“.
Auf der Seite steht der Name genau so, wie er eingetragen ist. Nach einer Einladung oder der ersten
Anmeldung über den Anmeldedienst fehlt der Firmenname, solange Kennwort ihn nicht prüfen konnte.

Bewahre das Blatt sicher auf und bestätige, dass du es getan hast. Erst dann geht es weiter.

Der QR-Code öffnet auf einem neuen Gerät die Entsperr-Seite deines Servers und füllt Konto-ID und
Geräteschlüssel aus; die Passphrase gibst du selbst ein. Der Wiederherstellungsschlüssel steht nicht im Code, ein Foto
davon öffnet dein Konto also nicht.

## Entsperren

Dein Gerät merkt sich Konto-ID und Geräteschlüssel, nie die Passphrase. Zum Entsperren reicht deshalb
die Passphrase. Auf einem neuen Gerät wählst du **Anderes Konto** und gibst Konto-ID, Geräteschlüssel und
Passphrase ein, oder du scannst den QR-Code auf dem Notfall-Blatt; danach kennt auch dieses Gerät
dein Konto.

Stimmt etwas nicht, nennt die Meldung nur, was du eingegeben hast. Sagt ein bekanntes Gerät trotz
richtiger Passphrase, sie stimme nicht, wurden deine Schlüssel wohl auf einem anderen Gerät
[erneuert](#schlussel-erneuern). Scanne dann mit diesem Gerät den QR-Code auf dem neuen Notfall-Blatt.
Ohne Kamera öffne die Adresse deines Servers mit `/pair` dahinter und verbinde es mit einem anderen Gerät.

### Mit Passkey entsperren

Statt der Passphrase kann ein Passkey dein Konto entsperren, etwa mit Fingerabdruck oder
Gesichtserkennung deines Laptops oder Handys.

1. Entsperre Kennwort und öffne **Einstellungen → Entsperren mit Passkey**.
2. Wähle **Passkey zum Entsperren einrichten** und bestätige im Dialog deines Browsers.
3. Ab jetzt zeigt der Sperrbildschirm auf diesem Gerät **Mit Passkey entsperren**. Passphrase und
   Geräteschlüssel funktionieren weiter, zum Beispiel wenn du den Passkey gerade nicht zur Hand hast.

Dafür muss der Passkey die PRF-Erweiterung beherrschen. Das können aktuelle Versionen von Chrome,
Edge, Safari und Firefox mit den meisten Passkeys, aber nicht jeder Browser und nicht jeder
Sicherheitsschlüssel. Fehlt sie, sagt Kennwort das und richtet nichts ein. Ein Passkey, den die
Kennwort-Extension für dich speichern möchte, kann das nicht; wähle im Dialog den Browser oder das
Gerät.

Unter **Einstellungen → Entsperren mit Passkey** siehst du jeden Passkey, der dein Konto entsperrt,
und entfernst ihn mit **Entfernen**. Der Server bekommt dabei nie etwas, mit dem er dein Konto öffnen
könnte: nur deinen Kontoschlüssel, verschlüsselt mit dem Passkey. Erneuerst du deine Schlüssel,
werden alle Passkeys entfernt; richte sie danach neu ein.

## Neues Gerät verbinden

Ohne Konto-ID und Geräteschlüssel abzutippen: Wähle auf dem neuen Gerät **Mit einem anderen Gerät
verbinden**. Es zeigt einen QR-Code, darunter denselben Link und einen sechsstelligen
**Gerätecode**.

1. Scanne den QR-Code mit der Kamera eines Geräts, auf dem Kennwort entsperrt ist; der Link öffnet
   dort **Gerät hinzufügen**. Oder öffne dort **Einstellungen → Gerät hinzufügen** und füge den Link
   ein.
2. Tippe dort den Gerätecode ein, den das neue Gerät zeigt, und deine Passphrase. Dann
   **Verbinden**.
3. Beide Geräte zeigen jetzt einen zweiten sechsstelligen Code. Nur wenn er gleich ist: auf dem
   neuen Gerät **Code stimmt**, auf dem entsperrten **Code stimmt – Gerät hinzufügen**.
4. Das neue Gerät ist entsperrt und kennt dein Konto; später entsperrt es mit deiner Passphrase.

!!! warning "Nur ein Gerät, das vor dir liegt"
    Das neue Gerät bekommt dein ganzes Konto mit allen Tresoren. Verbinde nur ein Gerät, das du
    selbst in der Hand hast. Schickt dir jemand einen Link zum Verbinden oder einen Gerätecode,
    etwa per E-Mail oder Chat, brich ab: Kein Kollege und kein Support braucht das. Deshalb reicht
    ein Klick nicht, und deshalb fragt Kennwort nach Gerätecode und Passphrase, bevor es etwas
    sendet.

Der Link enthält ein Geheimnis, das der Server nie sieht; ohne es kann er dem neuen Gerät kein
falsches Konto unterschieben. Eine Verbindung gilt zehn Minuten.

## Geräte

Unter **Einstellungen → Angemeldete Geräte** stehen alle Geräte, auf denen du angemeldet bist, mit
Browser, System und wann sie zuletzt aktiv waren; dein aktuelles ist als **Dieses Gerät** markiert.

- Meldet sich ein Gerät an, das dein Konto noch nicht kannte, bekommst du eine
  [Mitteilung](mitteilungen.md), einmal je Gerät. Kennst du es nicht, melde es hier ab und
  [erneuere deine Schlüssel](#schlussel-erneuern): Wer sich anmelden konnte, kennt deine Passphrase
  und deinen Geräteschlüssel oder dein Notfall-Blatt. Ein Gerät, das du von einem anderen aus abmeldest,
  gilt danach wieder als unbekannt: Meldet es sich noch einmal an, erfährst du es wieder. Verlass
  dich darauf nicht allein; ganz aus sperrt ein fremdes Gerät erst die Erneuerung der Schlüssel.
  Die Mitteilung kann sieben Tage lang nur ein Gerät als gelesen markieren oder löschen, das dein
  Konto schon vorher kannte, nicht das neue selbst.
- **Abmelden** beendet die Sitzung eines anderen Geräts, etwa eines verlorenen Telefons. Es bekommt
  danach nichts mehr vom Server, bis es sich neu anmeldet – und dafür braucht es deine Passphrase.
- **Dieses Gerät abmelden** sperrt Kennwort und lässt das Gerät Konto-ID und Geräteschlüssel vergessen.
  Danach zeigt es wieder die Begrüßung; zum Entsperren brauchst du das Notfall-Blatt oder ein anderes
  Gerät.

## Passphrase ändern

Hat dir jemand beim Tippen zugesehen, oder willst du eine neue: **Einstellungen → Konto →
Passphrase ändern**. Gib die aktuelle Passphrase ein und die neue zweimal. Das geht nur mit
Verbindung zum Server und in deiner eigenen Firma: Ist eine weitere Firma deines Kontos offen,
wechsle zuerst zurück. Bricht die Verbindung ab, bevor der Server geantwortet hat, sagt Kennwort,
dass offen ist, welche Passphrase gilt: Probier beim nächsten Entsperren zuerst die neue.

Für jede neue Passphrase, auch beim Anlegen des Kontos und nach „Passphrase vergessen“, gilt:

- mindestens vier verschiedene Wörter mit je mindestens drei Zeichen oder mindestens 16 Zeichen;
  „a b c d“ reicht nicht,
- kein häufiges Passwort, auch nicht wiederholt, aneinandergehängt oder mit Ziffern verlängert
  („passwort passwort …“, „correct horse battery staple“),
- keine Wiederholung eines Stücks, auch nicht aus Zeichen wie „!!!!…“, und keine Reihe von der
  Tastatur, aus dem Alphabet oder aus Ziffern („qwertzuiopasdfgh“, „1234567890123456“).

Die Prüfung läuft auf deinem Gerät; die Passphrase geht nirgendwohin.

Was bleibt und was sich ändert:

- **Geräteschlüssel, Notfall-Blatt und Passkeys bleiben**, wie sie sind. Du brauchst kein neues Blatt.
- **Die alte Passphrase meldet sich nicht mehr an.** Deine anderen Geräte bleiben verbunden und
  fragen beim nächsten Entsperren nach der neuen Passphrase.
- Die Änderung steht mit deinem Konto und der Zeit im [Protokoll](verwaltung.md#protokoll) der Firma.

!!! warning "Was die neue Passphrase nicht kann"
    Ein anderes Gerät, das seit der Änderung keine Verbindung hatte, öffnet seine
    [Offline-Kopie](#ohne-verbindung) noch mit der alten Passphrase, bis es wieder mit Verbindung
    entsperrt. Wer die alte Passphrase kennt und ein solches Gerät in die Hand bekommt, liest den
    Stand von damals. Abmelden unter **Angemeldete Geräte** beendet nur die Sitzung des Geräts,
    seine Kopie bleibt: Hast du das Gerät nicht mehr und kennt jemand die alte Passphrase,
    [erneuere die Schlüssel](#schlussel-erneuern).

Liefert der Server später wieder den abgelösten Stand aus, damit die alte Passphrase noch einmal
öffnet, merkt das jedes Gerät, das von der Änderung schon weiß, und bleibt gesperrt: Die Meldung
sagt, dass die Passphrase abgelöst wurde. Entsperre mit der neuen und sag dem Betreiber Bescheid. Wie das geschützt ist, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-03-entsperren).

## Passphrase vergessen

Auf der Entsperr-Seite führt **Passphrase vergessen?** zum Wiederherstellungsschlüssel: Konto-ID (auf einem
bekannten Gerät schon ausgefüllt) und Wiederherstellungsschlüssel vom Notfall-Blatt eingeben, eine neue
Passphrase wählen. Danach zeigt Kennwort ein neues Notfall-Blatt; mit dem alten Wiederherstellungsschlüssel und der
alten Passphrase meldet sich niemand mehr an. Drucke das neue wieder aus oder speichere es als PDF und bewahre es
sicher auf.

!!! warning "Wenn das Blatt in fremde Hände geraten ist"
    Der neue Wiederherstellungsschlüssel sperrt die Anmeldung mit dem alten. Wer aber früher eine Kopie der
    verschlüsselten Daten deines Kontos bekommen hat, kann sie mit dem alten Wiederherstellungsschlüssel weiter
    öffnen. Davor schützt erst, [alle Schlüssel zu erneuern](#schlussel-erneuern).

Auf deinem bekannten Gerät bleibt der Geräteschlüssel gleich, deine anderen Geräte entsperren also mit
der neuen Passphrase weiter. Auf einem fremden Gerät bekommst du einen neuen Geräteschlüssel; deine
anderen Geräte brauchen ihn dann zusammen mit der neuen Passphrase.

## Schlüssel erneuern

Ist dein Notfall-Blatt in fremde Hände geraten, erneuerst du unter **Einstellungen → Schlüssel
erneuern** alle Schlüssel deines Kontos. Danach öffnen das alte Blatt, dein alter Wiederherstellungsschlüssel und
alles, was jemand mit ihnen kopiert hat, nichts mehr, was ab jetzt geschrieben wird.

1. Gib deine Passphrase noch einmal ein und wähle **Schlüssel jetzt erneuern**. Die Passphrase
   bleibt; du bekommst einen neuen Geräteschlüssel, einen neuen Wiederherstellungsschlüssel und neue Schlüssel.
2. Kennwort zeigt dein neues Notfall-Blatt. Drucke es oder speichere es als PDF und bewahre es sicher auf; das alte
   kannst du vernichten.
3. Darüber steht ein **Vergleichscode** aus 60 Ziffern. Zeig ihn einem Inhaber oder Admin, am besten
   persönlich oder am Telefon. Er findet dich unter **Mitglieder** mit **Neue Schlüssel prüfen**,
   vergleicht den Code und wählt nur dann **Code stimmt**, wenn jede Ziffer gleich ist. Bist du
   selbst Inhaber oder Admin, bestätigt Kennwort deine neuen Schlüssel gleich selbst.
4. Bis dahin liest du deine Tresore weiter, aber niemand ändert dort etwas: Ein Hinweis oben sagt,
   dass jemand neue Schlüssel hat. Danach bekommt jeder Tresor, in dem du bist, von selbst einen
   neuen Schlüssel, und alles ist wieder wie vorher.

Was sonst passiert:

- Deine anderen Geräte werden abgemeldet. Verbinde sie neu über **Mit einem anderen Gerät
  verbinden** oder mit dem neuen Notfall-Blatt; der alte Geräteschlüssel passt nicht mehr. Auch Passkeys,
  die zu deinem Konto angemeldet sind, werden gelöscht, auch die zum Entsperren: Wer das alte Blatt
  hatte, könnte einen eigenen angelegt haben.
- Freigaben einzelner Einträge und Notfallzugriffe, die du gegeben hast, gelten nicht mehr; gib sie
  neu. Wer mit dem alten Blatt deine alten Schlüssel hat, könnte sonst in deinem Namen welche fälschen.
  Ebenso enden Freigaben und Notfallzugriffe an dich; die anderen geben sie dir neu.
- Ist die Wiederherstellung durch die Firma an, hinterlegt dein Gerät deinen neuen Zugang gleich wieder.
- Bist du Inhaber oder Admin, hatte das alte Blatt auch Zugang zum Firmenschlüssel und, als
  Inhaber, zum Schlüssel für die Wiederherstellung durch die Firma. Lege ihn unter **Mitglieder** mit
  **Neuen Schlüssel dafür anlegen** neu an.

Wie das geschützt ist, steht im [Sicherheitsdesign](sicherheitsdesign.md#p-12-recovery-kit).

## Wiederherstellung durch die Firma { #firmen-recovery }

Hast du Passphrase, Notfall-Blatt und Geräte zugleich verloren, holt dich ein Inhaber deiner Firma
zurück – wenn sie die Wiederherstellung durch die Firma eingeschaltet hat.

**Einschalten (Inhaber).** Unter **Team → Mitglieder → Wiederherstellung durch die Firma** schaltet ein
Inhaber sie mit **Wiederherstellung einschalten** ein. Sein Gerät erzeugt dafür einen
eigenen Schlüssel, gibt ihn verschlüsselt jedem Inhaber und nennt ihn in den signierten
Firmen-Richtlinien. **Wiederherstellung ausschalten** löscht Schlüssel und alle Hinterlegungen auf dem
Server.

**Hinterlegen (alle).** Ist sie an, hinterlegt jedes Gerät beim Entsperren den Schlüssel deines
Kontos verschlüsselt für den Schlüssel der Wiederherstellung, und nur für den, den die signierten Richtlinien
nennen. Unter **Wiederherstellung durch die Firma** steht dann **Dein Zugang ist hinterlegt.** Meldet Kennwort dort,
der Server liefere einen anderen Schlüssel, wurde nichts hinterlegt: Sag einem Inhaber Bescheid.

**Wiederherstellen.**

1. Wähle auf einem neuen Gerät **Alles verloren? Über die Firma wiederherstellen**. Es zeigt einen
   QR-Code, darunter einen Link und einen sechsstelligen **Gerätecode**.
2. Ein Inhaber scannt den QR-Code mit seinem entsperrten Gerät oder fügt den Link unter
   **Einstellungen → Gerät hinzufügen** ein, wählt unter **Gerät für** „*Name* wiederherstellen“,
   tippt den Gerätecode von deinem Gerät und seine eigene Passphrase ein und wählt
   **Verbinden**. Das Gerät bekommt dein ganzes Konto: Der Inhaber macht
   das nur, wenn du ihm Gerät oder Code selbst zeigst, nie auf eine Nachricht hin.
3. Beide Geräte zeigen jetzt einen zweiten sechsstelligen Code. Vergleicht ihn – am besten
   nebeneinander oder am Telefon. Nur wenn er gleich ist: auf deinem Gerät **Code stimmt**, beim Inhaber
   **Code stimmt – Zugang wiederherstellen**.
4. Wähle eine neue Passphrase. Du bekommst einen neuen Geräteschlüssel und ein neues Notfall-Blatt;
   speichere es wie beim Anlegen.

Dein Gerät prüft, dass es wirklich dein Konto bekommt: vom Firmenschlüssel bestätigt und
mit genau dem Stand, den der Inhaber gesehen hat. Einen Zugang, den der Server selbst verpackt,
lehnt es ab. Jede Wiederherstellung steht signiert im [Protokoll](verwaltung.md#protokoll).

**Wenn ein Inhaber geht.** Er hatte den Schlüssel der Wiederherstellung. Entfernt ein Inhaber einen anderen
Inhaber oder nimmt ihm die Rolle, legt Kennwort sofort einen neuen an, und alle
hinterlegen beim nächsten Entsperren neu. Von Hand geht das mit **Neuen Schlüssel dafür
anlegen**. Was der Gehende schon öffnen konnte, schützt erst [neue Schlüssel für dein Konto](#schlussel-erneuern).

## Notfallzugriff

Wenn dir etwas zustößt, kann eine Person deines Vertrauens aus der Firma nach einer Wartezeit an
deine Einträge, ähnlich wie beim Notfallzugriff von Bitwarden. Unter **Einstellungen →
Notfallzugriff**:

1. Wähle unter **Notfallzugriff geben** eine **Person**. Angeboten werden nur Mitglieder, die
   **Bestätigt** sind.
2. Wähle den **Umfang**: **Ansehen** für ausgewählte Tresore oder **Vollzugriff** für das ganze
   Konto, auch deinen persönlichen Tresor.
3. Wähle eine **Wartezeit** zwischen einem Tag und 30 Tagen und dann **Notfallzugriff geben**.

Dein Gerät verschlüsselt die Schlüssel für genau diese Person und unterschreibt die Freigabe; der
Server kann die Schlüssel nicht öffnen und keine eigenen unterschieben.

**Wenn die Person anfragt**, siehst du das unter **Von dir gegeben** und als Hinweis oben auf jeder
Seite, mit dem Tag, an dem die Wartezeit endet. Bis dahin kannst du **Widersprechen**: Diese
Anfrage bleibt dann gesperrt, und die Person muss neu anfragen, mit neuer Wartezeit. Mit **Jetzt
freigeben** gibst du den Zugriff sofort frei. **Notfallzugriff zurückziehen** beendet die Freigabe.
Änderst du die Freigabe (oder erneuert dein Gerät sie nach einem Schlüsselwechsel), endet eine
laufende Anfrage; die Person fragt dann neu an.

**Wer Notfallzugriff hat**, sieht ihn unter **Für dich** und wählt im Notfall **Zugriff anfragen**.
Nach der Wartezeit, oder sobald der Gebende freigibt, öffnet **Öffnen** die Tresore zum Lesen. Dein
Gerät prüft vorher, dass der Gebende genau das unterschrieben hat, dass deine Anfrage nicht
widersprochen wurde und dass jeder Schlüssel zum Protokoll seines Tresors passt; jede Öffnung steht
im [Protokoll](verwaltung.md#protokoll) der Firma.

!!! note "Was du wissen solltest"
    - Die Wartezeit zählt der Server. Ein Server, der lügt, könnte sie verkürzen, aber nur für die
      Person, die du selbst gewählt hast.
    - Ansehen gilt für die Schlüssel, die die Tresore gerade haben. Nach einem Schlüsselwechsel
      erneuert dein Gerät den Notfallzugriff beim nächsten Öffnen von selbst.
    - Vollzugriff gibt der Person den Schlüssel deines Kontos. Nimmst du ihn zurück, nachdem sie ihn
      schon geöffnet hat, hilft erst ein neuer Kontoschlüssel.
    - Verlässt du oder die Person die Firma, endet der Notfallzugriff.

## Automatisch sperren

Kennwort sperrt sich nach zehn Minuten ohne Tastendruck oder Klick, und sofort mit **Sperren**: am
Desktop unten in der linken Leiste (oder Strg+L), am Handy mit dem Schloss oben rechts auf jeder
Seite. Die Zeit legt ein Inhaber für die ganze Firma fest, unter
**Team → Mitglieder → Firmen-Richtlinien**, zwischen einer und sechzig Minuten; sie gilt
auf allen Geräten aller Mitglieder. Die Richtlinie ist mit dem Firmenschlüssel unterschrieben, der
Server kann sie nicht ändern. Beim Sperren löscht Kennwort die Schlüssel aus dem Speicher;
nach dem Entsperren bist du wieder auf derselben Seite. Auch ein Neuladen der Seite sperrt, denn die
Schlüssel liegen nur im Arbeitsspeicher.

## Als App installieren

Kennwort lässt sich aus dem Browser wie eine App installieren und startet dann in einem eigenen
Fenster, am Handy vom Startbildschirm:

- **Chrome und Edge am Computer**: das Symbol **App installieren** rechts in der Adressleiste.
- **Android**: im Browsermenü **Zum Startbildschirm hinzufügen** oder **App installieren**.
- **iPhone und iPad**: in Safari **Teilen → Zum Home-Bildschirm**.

Eine neue Version nimmt Kennwort nur an, wenn sie vom Kennwort-Projekt signiert ist und jede Datei
genau der signierten entspricht. Liefert dein Server etwas anderes aus, bleibt die bisherige Version
aktiv. Ist eine geprüfte neue Version bereit, zeigt Kennwort **Neue Version bereit** mit
**Neu laden**; bis dahin läuft die bisherige weiter. Was das schützt und was nicht, steht im
[Sicherheitsdesign](sicherheitsdesign.md#signierte-releases-der-pwa).

## Ohne Verbindung

Kennwort hält auf jedem Gerät, auf dem du entsperrt hast, eine verschlüsselte Kopie deines Kontos
und deiner Tresore. Ist der Server nicht erreichbar – im Keller ohne Netz, im Flugzeug, bei einer
Störung –, entsperrst du trotzdem mit deiner Passphrase und liest deine Einträge. Kennwort zeigt
dann unten **Offline – nur lesen** mit der Zeit des letzten Abgleichs. Anlegen, Bearbeiten, Löschen,
Favoriten und Teilen gehen erst wieder mit Verbindung; sobald der Server antwortet, gleicht
Kennwort von selbst ab und der Hinweis verschwindet. Der Hinweis kommt, sobald der Server nicht
antwortet; meldet dein Browser, dass die Verbindung weg ist, fragt Kennwort gleich nach. Ein Formular, das gerade offen ist, behält
deine Eingaben und speichert erst wieder mit Verbindung.

- Einträge und Tresore liegen in der Kopie nur verschlüsselt, deine Passphrase nie. Lesbar sind die
  Namen von Firma und Mitgliedern.
  Wer dein Gerät hat, braucht weiter die Passphrase.
- Sie zeigt den Stand des letzten Abgleichs: Was jemand seitdem geändert hat, siehst du erst wieder
  mit Verbindung.
- **Sperren** lässt die Kopie liegen, damit du ohne Verbindung entsperren kannst. **Dieses Gerät
  abmelden** unter **Einstellungen → Angemeldete Geräte** löscht sie.
- Auf einem Gerät, auf dem du noch nie mit Verbindung entsperrt hast, gibt es keine Kopie; dort
  sagt Kennwort, dass der Server nicht erreichbar ist.

Wie die Kopie gegen einen Server schützt, der dir einen alten Stand unterschieben will, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-22-offline-kopie).
