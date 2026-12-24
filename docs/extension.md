---
title: Browser-Extension
description: >-
  Die Browser-Extension von Kennwort für Chrome, Edge, Firefox (auch Android) und Safari: verbinden und entsperren, Treffer
  für die Seite, Suche, Favoriten und Generator im Popup, Ausfüllen über das Inline-Menü, Einmalcodes
  ausfüllen und kopieren, Tastenkürzel, neue und geänderte Logins speichern, vor Phishing warnen, Passkeys für Websites anlegen und damit anmelden,
  wo sie entsperrte Schlüssel ablegt und wie man sie zum Entwickeln entpackt lädt.
---

# Browser-Extension

Die Extension bringt Kennwort in den Browser: Zugänge für die Seite finden, auf Klick ausfüllen,
neue Logins speichern, vor Phishing warnen und Passkeys für Websites halten. Ihre Oberfläche ist dieselbe wie die der Web-App
(`packages/ui`), mit denselben Texten auf Deutsch und Englisch.

!!! info "Was schon geht"
    Das Popup entsperrt, zeigt die Einträge für die offene Seite, sucht, filtert Favoriten, kopiert
    Benutzername, Passwort und Einmalcode und erzeugt Passwörter. Das Inline-Menü unter einem
    Login-Feld füllt auf Klick oder Enter aus, auch den Einmalcode im zweiten Schritt einer
    Anmeldung. Ein Tastenkürzel öffnet das Popup. Nach dem Anmelden bietet die Extension an, ein neues Login zu speichern
    oder ein geändertes Passwort zu aktualisieren. Tippst du ein gespeichertes Passwort auf einer
    anderen Seite ein als der, für die es gespeichert ist, warnt sie dich. Will eine Website einen
    Passkey anlegen oder damit anmelden, bietet Kennwort an, ihn zu speichern oder zu benutzen.

## Browser

| Browser | Build | Hinweis |
| --- | --- | --- |
| Chrome, Edge | `apps/extension/dist/chrome` | Manifest V3 mit Service Worker |
| Firefox (ab 140) | `apps/extension/dist/firefox` | Manifest V3 mit Hintergrundskript und fester Extension-ID |
| Firefox für Android (ab 142) | `apps/extension/dist/firefox` | derselbe Build; `gecko_android` bietet ihn auf Android an |
| Safari auf macOS und iOS (ab 18) | `apps/extension/dist/safari` | Manifest V3 mit Service Worker; der Ordner, aus dem Xcode die App macht (unten) |

Die Mindestversionen sind die ersten, die alles können, was die Extension braucht: Firefox 140
(die aktuelle ESR) liest als erste Version die Angaben zur Datenerhebung, die addons.mozilla.org
verlangt, Firefox für Android erst ab 142; Safari 18 führt als erste Version ein Skript im Kontext
der Seite aus, das die Passkeys brauchen.

### Was je Browser anders ist

| | Chrome, Edge | Firefox | Firefox für Android | Safari |
| --- | --- | --- | --- | --- |
| Popup: entsperren, Treffer, Suche, Kopieren, Generator | ja | ja | ja | ja |
| Inline-Menü zeigt Einträge | ja | ja | ja | ja |
| Inline-Menü füllt aus | ja | nein, verweist aufs Kopieren | nein, verweist aufs Kopieren | nein, verweist aufs Kopieren |
| Einmalcode: im Popup zeigen und kopieren | ja | ja | ja | ja |
| Einmalcode: im Inline-Menü ausfüllen und kopieren | ja | nein, das Menü zeigt ihn nur | nein, das Menü zeigt ihn nur | nein, das Menü zeigt ihn nur |
| Tastenkürzel für das Popup | ja | ja | nein, Firefox für Android kennt keine | ja; änderbar erst ab Safari 26 |
| Login speichern, Passkeys signieren | ja | nein, verweist auf Web-App oder anderes Gerät | nein | nein |
| Phishing-Warnung | ja | ja, bleibt bis zum Verlassen der Seite | ja, bleibt bis zum Verlassen der Seite | ja, bleibt bis zum Verlassen der Seite |
| Adresse der Seiten von Menü und Leiste | wechselt je Browser-Sitzung | zufällig je Profil | zufällig je Profil | wechselt bei jedem Start |

Ausfüllen, Speichern und Signieren brauchen die Bestätigung des Browsers, dass Menü oder Leiste
wirklich sichtbar sind (IntersectionObserver v2). Die gibt es nur in Chromium; Firefox und Safari
kennen sie nicht. Dort zeigt die Extension, was sie hat, schreibt aber nichts in eine Seite und
signiert nichts, statt das ohne diesen Schutz gegen Clickjacking zu tun. Warum, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-17-ausfullen).

Firefox für Android und Safari auf iOS kennen keine Browserfenster für Extensions. Das Popup nimmt
dort die Seite, über der du es öffnest, als aktiven Tab; **Zum Entsperren öffnen** im Inline-Menü
öffnet das Popup, wo der Browser es nicht über die Seite legen kann, in einem eigenen Tab.

## Berechtigungen

| Berechtigung | Wofür |
| --- | --- |
| `storage` | `chrome.storage.session` für die entsperrten Schlüssel und `chrome.storage.local` nur für den verschlüsselten Kontozustand (unten) |
| `alarms` | das automatische Sperren, auch wenn das Popup zu ist |
| `activeTab` | die Adresse des Tabs, über dem du das Popup öffnest – erst nach deinem Klick auf das Symbol und nur für diesen Tab |
| `webNavigation` | die Frames eines Tabs und ihre Adressen, damit die Extension beim Ausfüllen selbst prüft, in welchen Frame ein Passwort geht (unten) |
| Content Script auf allen `http`- und `https`-Seiten | das Inline-Menü unter Login-Feldern, das Angebot zum Speichern nach dem Anmelden, die Phishing-Warnung und die Passkeys (dafür auch ein kleines Skript im Kontext der Seite selbst, vor deren Skripten); der Browser nennt das beim Installieren „alle Daten auf allen Websites lesen und ändern“ |

Ihre Seiten laufen unter einer strengen Content Security Policy: Es läuft nur Code, der in der
Extension selbst steckt, nichts aus dem Netz. Websites dürfen nur zwei Seiten der Extension laden:
die des Inline-Menüs und die der Leiste, in der das Speichern und die Phishing-Warnung erscheinen.

## Verbinden und entsperren

Beim ersten Öffnen fragt das Popup nach dem **Server** deiner Firma (die Adresse der Web-App), deiner
**Konto-ID** und deinem **Geräteschlüssel (Secret Key)** – alle drei stehen auf deinem Notfall-Blatt
(Recovery Kit) – und nach deiner
**Passphrase**. Entsperrt wird genau wie in der Web-App: Die Extension meldet sich mit dem
Anmelde-Schlüssel aus Passphrase und Geräteschlüssel an, lädt die verschlüsselten Daten und öffnet sie auf dem Gerät
(siehe [Sicherheitsdesign](sicherheitsdesign.md#p-03-entsperren)). Die Passphrase verlässt das
Gerät nie und wird nirgends abgelegt.

Der Server muss über HTTPS erreichbar sein; nur `localhost` geht zum Entwickeln auch ohne. Er
beantwortet Anfragen der Extension mit CORS-Kopfzeilen, nur für deren Herkunft
(`chrome-extension://…`, `moz-extension://…`), nur für `/api` und die Anmeldung mit dem
Anmelde-Schlüssel und ohne Cookies: Jede Anfrage trägt ihr Sitzungs-Token selbst.

Server, Konto-ID und Geräteschlüssel merkt sich die Extension, bis du den Browser schließt; danach fragt
sie wieder danach. Die Web-App merkt sich Konto-ID und Geräteschlüssel im `localStorage`, die Extension
schreibt beide nicht auf die Festplatte (unten). Mit **Anderes Konto** vergisst sie alle drei sofort.
Entsperren mit Passkey gibt es bisher nur in der Web-App ([Konto und Entsperren](konto.md)); in der Extension ist die Passphrase der Weg.

## Das Popup

- **Für <Host>**: die Einträge, deren Website genau zum Host der offenen Seite passt. Genau heißt:
  `portal.weber-haustechnik.test` passt zu einem Eintrag für `portal.weber-haustechnik.test`, aber
  nicht zu `weber-haustechnik.test`, `www.portal.weber-haustechnik.test` oder einer ähnlich
  aussehenden Domain. Schema, Port, Pfad und Groß- und Kleinschreibung zählen nicht. Den Host liest
  die Extension mit `tldts` gegen die Public Suffix List, wie beim Ausfüllen: Ein öffentliches
  Suffix wie `co.uk` oder `github.io` gilt nie als eine Website.
- **Suche** über Titel, Art, Tags und alle nicht geheimen Felder, wie in der Web-App; Passwörter,
  frühere Passwörter und TOTP-Schlüssel durchsucht sie nie.
- **Alle** oder **Favoriten**.
- **Kopieren**: Benutzername und Passwort je mit einem eigenen Knopf. Das Passwort erscheint im Popup
  nie im Klartext. Nach 30 Sekunden leert das Popup die Zwischenablage, wenn es dann noch offen
  ist; schließt es sich vorher, bleibt die Kopie liegen
  ([Zwischenablage](handy.md#zwischenablage-und-bildschirmschutz)). Ausgefüllt wird im Inline-Menü
  (unten), nicht im Popup.
- **Einmalcode**: Hat ein Eintrag einen Schlüssel für Einmalcodes, kopiert ein dritter Knopf (Uhr)
  den Code dieses Augenblicks. Unter **Für <Host>** steht der Code auch da, in zwei Gruppen wie in
  der Web-App, mit der Zeit, die er noch gilt („noch 25 s“). Den Schlüssel selbst zeigt das Popup
  nie. Gerechnet wird auf dem Gerät, mit demselben Code wie in der Web-App und der CLI
  (RFC 6238).
- **Generator** unten, derselbe wie in der Web-App; seine Einstellungen merkt sich die Extension
  nicht.
- **Sperren** oben rechts; die Fußzeile nennt die Sperrzeit und verlinkt die Web-App.
- **Einstellungen** (Zahnrad oben rechts, neben dem Sperren): **Einmalcode nach dem Ausfüllen
  kopieren** und das Tastenkürzel (beides unten).

### Tastenkürzel

**Strg+Umschalt+Y** öffnet das Popup, auf dem Mac **Befehl+Umschalt+Y**, unter Linux
**Strg+Umschalt+U** (dort öffnet Firefox mit Strg+Umschalt+Y die Downloads). Das Kürzel öffnet nur das Popup: Ausgefüllt
wird weiter erst, wenn du im Inline-Menü einen Eintrag wählst. Belegt schon eine andere Erweiterung
die Tasten, vergibt der Browser das Kürzel nicht; welches gilt, steht im Popup unter
**Einstellungen**. Ändern kannst du es im Browser:

- **Chrome, Edge**: `chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`).
- **Firefox**: `about:addons`, Zahnrad, **Tastenkombinationen von Erweiterungen verwalten**.
- **Safari** (macOS, ab Safari 26): **Einstellungen → Erweiterungen**. Ältere Versionen von Safari
  und Safari auf iOS nehmen das vorgeschlagene Kürzel, ändern lässt es sich dort nicht; Firefox
  für Android kennt keine Tastenkürzel.

Was das Popup zeigt, lädt es mit demselben Code wie die Web-App (`packages/client`): Jedes Log ist
gegen den gemerkten Firmen-Schlüssel geprüft, jeder Eintrag gegen sein Log. Einträge, die jemand
einzeln mit dir geteilt hat („Mit mir geteilt“), zeigt das Popup noch nicht.

## Inline-Menü und Ausfüllen

Klickst du in ein Feld für Benutzername oder Passwort, legt die Extension ein kleines Menü darunter:
oben das Logo und der Host der Seite, darunter die Einträge, deren Website genau zu diesem Host
passt (dieselbe Regel wie im Popup), unten die Tasten. Ein Klick auf einen Eintrag oder ↓ im Feld,
dann ↑↓ und Enter füllt Benutzername und Passwort ein; Esc oder ein Klick daneben schließt das Menü.
Ist Kennwort gesperrt, bietet das Menü **Zum Entsperren öffnen** an und öffnet das Popup; danach
zeigt es die Einträge von selbst.

### Einmalcodes

Viele Anmeldungen fragen in einem zweiten Schritt nach einem Einmalcode. Hat der Eintrag einen
Schlüssel dafür ([Einträge](eintraege.md)), hilft die Extension in beiden Schritten:

- **Im Menü unter Benutzername oder Passwort** steht unter dem Eintrag sein Code mit der Zeit, die
  er noch gilt, und daneben **Kopieren**.
- **Im Feld für den Code** öffnet sich das Menü wie unter einem Passwortfeld und bietet nur die
  Einträge der Seite an, die einen Einmalcode haben. Ein Klick oder Enter füllt den Code ein.
  Als Feld für den Code gilt nur eines, das die Seite selbst so auszeichnet
  (`autocomplete="one-time-code"`); die Extension rät nicht aus Namen oder Platzhaltern. Ein Code,
  den die Seite auf mehrere Felder mit je einer Ziffer verteilt, wird noch nicht ausgefüllt: dort
  hilft **Kopieren**.
- **Einmalcode nach dem Ausfüllen kopieren** (Popup, **Einstellungen**, aus per Vorgabe): Füllst du
  ein Login mit Einmalcode aus, liegt der Code danach in der Zwischenablage, für Seiten, deren
  Code-Feld die Extension nicht erkennt. Kopiert wird erst, wenn die Seite das Login angenommen
  hat, nie nach einem verweigerten Ausfüllen. Die Einstellung gilt, bis du den Browser schließt
  (unten, „Wo die Schlüssel liegen“).

Der Code wird behandelt wie das Passwort: Alles unter „Was die Extension dabei sicherstellt“ gilt
für ihn genauso. Er verlässt das Menü nur nach deinem Klick oder Enter, geht nur an den exakten
Host und nie in einen fremden Frame, und er geht allein auf die Reise: Mit Benutzername und
Passwort wird nie ein Code mitgeschickt, und in ein Feld für den Code schreibt die Extension nie
etwas anderes als einen Code. Auch **Kopieren** im Menü zählt nur bei sichtbarem, nicht
abgedecktem Menü. Einen im Menü kopierten Code nimmt die Extension nicht wieder aus der
Zwischenablage: Das Menü schließt sich vorher, und der Code gilt ohnehin nur kurz. Das Popup
behandelt ihn wie jedes kopierte Geheimnis. Verbietet eine Seite sich und ihren Frames die Zwischenablage
(`Permissions-Policy: clipboard-write=()`), kopiert das Menü trotzdem, über die Auswahl in einem
eigenen Feld.

Was die Extension dabei sicherstellt:

- **Nur auf deinen Klick**: Nichts wird beim Laden einer Seite ausgefüllt, und ein Klick oder
  Tastendruck, den ein Skript der Seite vortäuscht, zählt nicht.
- **Nur auf dem exakten Host**: Eine Seite wie `portal-weber-haustechnik.test` bekommt für
  `portal.weber-haustechnik.test` keine Treffer und nichts ausgefüllt. Kurz vor dem Ausfüllen prüft
  die Extension die Adresse noch einmal; ein für `https` gespeichertes Passwort geht nie in eine
  Seite, die über `http` kommt.
- **Nie in fremde Frames**: Ein Login-Formular in einem iFrame einer anderen Website, etwa Werbung
  oder ein eingebettetes Fremd-Formular, bekommt kein Menü und keine Daten, auch nicht auf einer
  passenden Seite. Gefüllt wird nur die Seite selbst oder ein Frame derselben Herkunft.
- **Die Seite sieht nicht hinein**: Das Menü ist eine Seite der Extension in einem geschlossenen
  Shadow DOM; die Website kann weder die Einträge lesen noch das Menü selbst einbetten.
- **Kein verdecktes Menü**: Liegt etwas über dem Menü oder ist es durchsichtig gemacht, füllt ein
  Klick nichts aus, und das Menü sagt: „Das Menü war verdeckt oder durchsichtig.“ So kann eine
  Seite dich nicht in ein unsichtbares Menü klicken lassen (Clickjacking).
- **Nur in Felder, die du siehst**: Versteckt eine Seite ein Passwortfeld hinter einem
  Benutzernamen-Feld (außerhalb der Seite, durchsichtig, winzig oder ausgeblendet), schreibt die
  Extension dort nichts hinein, sondern nur in die Felder, die die Seite zeigt.
- **Die Sperrzeit läuft weiter**: Das Menü schiebt das automatische Sperren nicht hinaus; nur das
  Popup tut das.

In Firefox und Safari kann die Extension noch nicht prüfen, ob das Menü sichtbar ist (dafür fehlt
IntersectionObserver v2); dort zeigt das Menü die Einträge und ihre Einmalcodes, füllt aber nicht
aus, kopiert nicht und verweist aufs Kopieren im Popup. Wie die Prüfungen genau laufen, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-17-ausfullen).

## Logins speichern und aktualisieren

Meldest du dich auf einer Seite an, merkt die Extension das und fragt oben rechts in einer kleinen
Leiste nach:

- **Login speichern?** – für die Seite gibt es noch keinen Eintrag mit diesem Benutzernamen.
  **Speichern** legt einen Eintrag an: Titel und Website sind die Adresse der Seite, dazu
  Benutzername und Passwort. Darfst du in mehrere Tresore schreiben, wählst du vorher den Tresor.
- **Passwort aktualisieren?** – es gibt einen Eintrag mit diesem Benutzernamen, aber einem anderen
  Passwort, etwa nach „Passwort ändern“ auf der Seite. **Aktualisieren** schreibt das neue Passwort
  in den Eintrag; das alte steht danach unter **Frühere Passwörter**, wie nach einer Änderung in der
  Web-App. Ein Formular zum Passwort-Ändern ohne Benutzernamen erkennt die Extension am bisherigen
  Passwort.
- **Nichts**, wenn Benutzername und Passwort schon so gespeichert sind.
- **Nie für diese Seite** – die Extension fragt auf diesem Host nie wieder. Die Liste dieser Seiten
  steht verschlüsselt in deinem Kontozustand, gilt also auf allen Geräten deines Kontos und liegt
  nirgends im Klartext auf der Festplatte. Herausnehmen kann man eine Seite noch nicht.
- **Schließen** (×) – diesmal nicht.

Ist Kennwort gesperrt, zeigt die Leiste **Entsperren und speichern** und öffnet das Popup; nach dem
Entsperren bietet sie an, was passt. Welche Einträge passen, entscheidet dieselbe Regel wie im Popup
und beim Ausfüllen: genau der Host der Seite. Einen Eintrag in einem Tresor, den du nur lesen
darfst, ändert die Leiste nicht, und in einem Tresor, in dem ein Schlüsselwechsel aussteht, speichert
niemand etwas, bis ein Verwalter ihn gemacht hat.

Was die Extension dabei sicherstellt:

- **Nur, was du selbst abschickst**: Gezählt wird ein Absenden direkt nach einem echten Klick oder
  Tastendruck von dir in das Login-Formular oder auf seinen Knopf, nicht ein Formular, das ein Skript
  der Seite selbst abschickt, auch nicht, wenn du gerade etwas anderes angeklickt hast. Neben dem
  normalen Absenden zählt ein Klick auf den Knopf eines Login-Formulars und Enter in einem Login-Feld
  ohne Formular, für Seiten, die per Skript anmelden.
- **Nur aus Feldern, die du siehst**: Ein Passwortfeld, das die Seite versteckt, liest die Extension
  nie; so kann eine Seite kein Passwort unterschieben, das du nie eingegeben hast.
- **Nur in der Seite selbst oder einem Frame derselben Herkunft**, wie beim Ausfüllen; die Adresse
  nimmt der Service Worker aus dem Frame-Baum des Browsers, nicht von der Seite.
- **Das Passwort bleibt kurz und flüchtig**: Das Content Script gibt es sofort an den Service
  Worker weiter und behält nichts. Der hält es nur im Arbeitsspeicher, nie in einem
  Speicherbereich des Browsers, bietet es einmal der Seite an, die nach der Anmeldung im selben Tab
  geladen ist, und gibt es einmal an die Leiste; danach hat er es nicht mehr. Nicht abgeholt,
  vergisst er es nach einer Minute.
- **Die Seite sieht nicht hinein**: Die Leiste ist wie das Inline-Menü eine Seite der Extension in
  einem geschlossenen Shadow DOM. Sie öffnet sich zuerst unsichtbar, vergleicht mit deinen Einträgen
  und erscheint nur, wenn es etwas anzubieten gibt.
- **Keine verdeckte Leiste**: Speichern, Aktualisieren und „Nie für diese Seite“ zählen nur, wenn
  die Leiste sichtbar, nicht abgedeckt und nicht durchsichtig ist, mit denselben Prüfungen wie beim
  Inline-Menü. Sonst sagt sie: „Die Leiste war verdeckt oder durchsichtig. Kennwort hat nichts
  gespeichert.“
- **Gespeichert wird wie in der Web-App**: Verschlüsselt, signiert und an Eintrag, Tresor und
  Version gebunden, über denselben Code (`packages/client`).

Wann ist die Anmeldung fertig? Lädt die Seite danach eine neue Seite, fragt die Extension dort.
Bleibt die Seite (Anmeldung per Skript), fragt sie, sobald das abgeschickte Passwortfeld
verschwindet oder ausgeblendet wird; bleibt es stehen, gilt das als fehlgeschlagene Anmeldung, und
die Extension fragt nicht. Meldest du dich in einem Frame derselben Herkunft an, fragt sie erst,
wenn die Seite drumherum neu lädt. In Firefox und Safari kann die Leiste wie das Menü nicht
prüfen, ob sie sichtbar ist; dort speichert sie nicht und verweist auf die Web-App.

## Phishing-Warnung

Tippst du das gespeicherte Passwort eines Eintrags auf einer Seite ein, die nicht genau zu seiner
Website passt – etwa `portal-weber-haustechnik.test` statt `portal.weber-haustechnik.test` –, warnt
die Extension, sobald du das Feld verlässt, Enter drückst oder das Formular abschickst. Oben rechts
erscheint die Leiste mit **Ist das wirklich portal.weber-haustechnik.test?**, dem Eintrag, zu dem das
Passwort gehört, und dem Host der Seite, auf der du gerade bist:

- **Passwort ändern** öffnet die Seite zum Passwort-Ändern der echten Website
  (`/.well-known/change-password`). Hast du das Passwort schon abgeschickt, ändere es dort.
- **Eintrag öffnen** zeigt den Eintrag in der Web-App.
- **Das ist nicht … – trotzdem fortfahren** schließt die Warnung, etwa wenn du dasselbe Passwort
  bewusst auch hier benutzt. Auf derselben Seite warnt die Extension für dieses Passwort danach
  nicht noch einmal, bis du sie sperrst.

Die Warnung sperrt die Seite nicht; du kannst weiter tippen und klicken. Sie kommt nicht, wenn die
Seite genau die Website eines Eintrags mit diesem Passwort ist (dieselbe Regel wie beim Ausfüllen),
bei einem Passwort, das Kennwort nicht kennt, und solange Kennwort gesperrt ist. Auf einer Seite,
deren Host selbst eine öffentliche Endung ist, etwa ein Bucket unter `s3.amazonaws.com`, warnt sie
immer: Für einen solchen Host kann kein Eintrag gespeichert sein.

Was die Extension dabei sicherstellt:

- **Kein Passwort wandert im Klartext**: Solange Kennwort entsperrt ist, hält die Extension zu jedem
  gespeicherten Passwort mit Website nur einen kurzen, gesalzenen, langsam berechneten Hash von vier
  Byte (Argon2id) und Hashes der Hosts, im Arbeitsspeicher des Browsers (`chrome.storage.session`).
  Das Content Script in der Seite kennt keine gespeicherten Passwörter; es berechnet denselben kurzen
  Hash aus dem, was du getippt hast, und gibt nur ihn an den Service Worker weiter, nie den Wert und
  nie bei jedem Tastendruck. An den Server geht nichts davon.
- **Nur, was du selbst tippst**: Gezählt wird nur ein Wert, den du eingetippt oder eingefügt hast,
  in einem Feld, das die Seite zeigt. Setzt eine Seite selbst einen Wert ins Feld, auch über
  `execCommand`, oder ändert sie ihn, nachdem du getippt hast, prüft die Extension nichts; so kann
  eine Seite nicht ausprobieren, welche Passwörter du gespeichert hast.
- **Nur entsperrt**: Beim Sperren, nach der Sperrzeit und beim Schließen des Browsers verschwinden
  die Hashes mit den Schlüsseln. Sie entstehen neu, sobald Popup, Inline-Menü oder Leiste die
  Einträge laden, jedes Mal mit einem neuen Salt.
- **Die Seite deckt sie nicht zu**: Die Warnung ist wie die Leiste zum Speichern eine Seite der
  Extension in einem geschlossenen Shadow DOM. Legt die Seite etwas über sie, blendet sie aus oder
  macht sie durchsichtig, holt die Extension sie nach spätestens einer Viertelsekunde wieder nach
  oben. „Trotzdem fortfahren“ zählt nur, wenn die Warnung sichtbar, nicht abgedeckt und nicht
  durchsichtig ist, mit denselben Prüfungen wie das Speichern; sonst sagt sie: „Die Warnung war
  verdeckt oder durchsichtig.“

Wie in der Leiste zum Speichern können Firefox und Safari nicht bestätigen, dass die Warnung sichtbar ist; dort
bleibt sie stehen, bis du die Seite verlässt. Wie die Hashes genau gebildet werden und was sie
verraten, steht im [Sicherheitsdesign](sicherheitsdesign.md#p-17-ausfullen).

## Passkeys

Will eine Website einen Passkey anlegen („Mit Passkey registrieren“) oder dich damit anmelden,
fragt Kennwort oben rechts in derselben Leiste wie beim Speichern:

- **Passkey in Kennwort speichern?** – mit der Website (`für weber-haustechnik.test`) und deinem
  Benutzernamen dort. **Passkey speichern** legt einen Eintrag der Art „Passkey“ an; darfst du in
  mehrere Tresore schreiben, wählst du vorher den Tresor. Liegt für dieses Konto schon ein Passkey
  in Kennwort, sagt die Leiste das.
- **Mit Passkey anmelden?** – je Passkey für genau diese Website ein Knopf **Anmelden als …**.
- **Anderes Gerät verwenden** gibt an das Fenster des Browsers ab: einen Passkey auf dem Gerät
  selbst, einem Handy oder einem Sicherheitsschlüssel.
- **Schließen** (×) bricht ab; die Website erfährt nur, dass es nicht geklappt hat.

Ist Kennwort gesperrt, erscheint die Leiste nicht, und der Browser fragt wie ohne Kennwort. Liegt
kein passender Passkey darin, erscheint sie trotzdem, gleich groß, und sagt das; „Anderes Gerät
verwenden“ gibt dann an den Browser ab. So sieht die Website nicht an der Leiste, ob es in Kennwort
einen Passkey für sie gibt. Ein Passkey ist ein Eintrag wie jeder andere: verschlüsselt,
synchronisiert auf alle deine Geräte und mit allen teilbar, die den Tresor lesen. Er hat keine
Adresse, darum bietet ihn weder das Popup unter „Für <Host>“ noch das Inline-Menü zum Ausfüllen an;
die Suche findet ihn. Neu anlegen lässt er sich nur von der Website aus.

Was die Extension dabei sicherstellt:

- **Nur nach deinem Klick**: Speichern und Anmelden zählen nur mit denselben Prüfungen wie das
  Speichern eines Logins – Klick vom Browser zugestellt, Leiste sichtbar, nicht abgedeckt und nicht
  durchsichtig. Sonst sagt sie: „Die Leiste war verdeckt oder durchsichtig. Kennwort hat nichts
  signiert.“ Die Website bekommt erst eine Antwort, wenn du geklickt hast.
- **Nur für die richtige Website**: Eine Seite darf einen Passkey nur für ihren eigenen Host oder
  eine übergeordnete Domain anlegen und benutzen, die kein öffentliches Suffix ist –
  `portal.weber-haustechnik.test` für `weber-haustechnik.test`, aber nie
  `portal-weber-haustechnik.test` für `weber-haustechnik.test`, nie `co.uk` oder `github.io`.
  Prüft wird mit `tldts` gegen die Public Suffix List, wie beim Ausfüllen, und mit der Adresse des
  Frames aus dem Frame-Baum des Browsers, nicht mit dem, was die Seite behauptet.
- **Nie in fremden Frames**: Bedient wird nur die Seite selbst oder ein Frame derselben Herkunft,
  nie ein Dokument in einer Sandbox, auch nicht unter der Adresse der Website (etwa ein Anhang, den
  sie in einem `<iframe sandbox>` zeigt): Das geht an den Browser, der es ablehnt.
  Will ein eingebettetes Fremd-Formular einen Passkey, fragt der Browser selbst und prüft dabei,
  ob die Seite es mit `allow="publickey-credentials-get"` (oder `-create`) erlaubt hat.
- **Die Seite sieht nicht hinein**: Ein kleines Skript im Kontext der Seite stellt sich vor
  `navigator.credentials` und reicht die Anfrage an das Content Script weiter; es kennt keine
  Passkeys und entscheidet nichts. Die Website erfährt nur, was du bestätigt hast: den neuen Passkey
  oder die Anmeldung. Ob es in Kennwort einen Passkey für sie gibt, erfährt sie nicht.
- **Der Schlüssel bleibt im Eintrag**: Der private Schlüssel (ES256 auf P-256, Format F-12) liegt
  nur verschlüsselt im Eintrag und zum Signieren kurz im Arbeitsspeicher der Leiste, nie im Service
  Worker, im Content Script, in der Seite oder in einem Speicherbereich des Browsers.
- **Kein Zähler**: Wie bei den Passkeys von Apple, Google und Bitwarden bleibt der Zähler 0, weil
  ein Passkey auf mehreren Geräten liegt. Ein Anmelden ändert den Eintrag darum nicht, auch Leser
  eines Tresors melden sich an.

Nicht von Kennwort, sondern vom Browser beantwortet werden außerdem Passkeys im Autofill-Menü der
Seite (`mediation: "conditional"`), Seiten ohne HTTPS (außer `localhost`) und Websites, die kein
ES256 annehmen. In Firefox und Safari kann die Leiste wie beim Speichern nicht prüfen, ob sie sichtbar ist; dort
signiert sie nicht und verweist auf ein anderes Gerät. Wie die Prüfungen genau laufen, steht im
[Sicherheitsdesign](sicherheitsdesign.md#p-17-ausfullen).

## Wo die Schlüssel liegen

Entsperrte Schlüssel liegen nur in `chrome.storage.session`: im Arbeitsspeicher des Browsers, weg,
sobald der Browser schließt, und für Skripte auf Websites nicht erreichbar. Dort liegt Folgendes:

| Eintrag | Inhalt | Weg |
| --- | --- | --- |
| `kennwort-keys` | Account Key und Sitzungs-Token | beim Sperren, nach der Sperrzeit und beim Schließen des Browsers |
| `kennwort-device` | Server, Konto-ID, Geräteschlüssel und die Geräte-ID für die Geräteliste | bei „Anderes Konto“ und beim Schließen des Browsers |
| `kennwort-settings` | deine Einstellung „Einmalcode nach dem Ausfüllen kopieren“; kein Geheimnis | beim Schließen des Browsers |
| `kennwort-alert` | für die Phishing-Warnung je Passwort ein Hash von vier Byte und Hashes seiner Hosts, unter einem Salt je Entsperren; kein Passwort und kein Host im Klartext | beim Sperren, nach der Sperrzeit und beim Schließen des Browsers |

Öffnest du das Popup wieder, öffnet der Account Key den Schlüsselblock und den Kontozustand neu aus den
Geheimtexten des Servers. Entschlüsselte Einträge leben nur im Popup, im Inline-Menü und in der Leiste
zum Speichern und sind weg, wenn diese zugehen.

### Was auf der Festplatte liegt { #festplatte }

Genau ein Eintrag, in `chrome.storage.local`:

| Eintrag | Inhalt | Weg |
| --- | --- | --- |
| `kennwort-state` | der Kontozustand, wie die Extension ihn zuletzt gesehen oder geschrieben hat, verschlüsselt unter dem Account Key, und sein Zähler | bei „Anderes Konto“, beim Entfernen der Extension und wenn du ein anderes Konto verbindest |

Der Kontozustand ist das Gedächtnis der Extension: was sie am Server schon geprüft hat, etwa den
Schlüssel deiner Firma und wie weit die Tresore waren. Er ist ein Geheimtext, wie ihn der Server
ohnehin hat; ohne den Account Key, der nie auf die Festplatte kommt, öffnet ihn niemand. Verschlüsselt
steht darin auch, was sonst zum Kontozustand gehört: die Liste „Nie für diese Seite“, bei
Inhabern der private Wurzelschlüssel der Firma und, wenn dein Konto mehrere Firmen hat, die Zugänge
zu den weiteren. Bei
jedem Entsperren führt die Extension ihn in den Kontozustand ein, den der Server liefert. Spielt der
Server nach einem Neustart des Browsers einen älteren zurück, vergisst sie so nicht, was sie schon
geprüft hat.

Das hat Grenzen: Ist der Eintrag weg (Extension neu installiert, anderes Profil; „Browser-Daten
löschen“ lässt ihn in Chrome, Edge und Firefox stehen) oder hat jemand mit Zugriff auf deine Festplatte ihn auf einen älteren Stand zurückgesetzt, ist
die Extension gegenüber einem Server, der dazu passend einen älteren Kontozustand liefert, wie ein
neues Gerät. Genauer steht das im
[Sicherheitsdesign](sicherheitsdesign.md#p-03-entsperren).

Konto-ID und Geräteschlüssel liegen nicht auf der Festplatte: Nach einem Neustart des Browsers tippst du
sie weiter neu ein. Ob die Extension sie wie die Web-App auf dem Gerät behalten soll, ist noch nicht
entschieden.

**Automatisches Sperren**: Nach der Sperrzeit der Firma (sonst zehn Minuten) ohne Klick oder
Tastendruck im Popup sperrt die Extension. Weil das Popup meist zu ist, ist die Sperrzeit ein Alarm
des Browsers: Klingelt er, löscht der Service Worker die Schlüssel. Findet ein Popup Schlüssel ohne
laufenden Alarm, sperrt es ebenfalls.

Sonst legt die Extension nichts in einem Speicher ab, der auf die Festplatte geht – weder in
`chrome.storage.local` noch in `chrome.storage.sync`, `localStorage` oder IndexedDB. Ein Test schlägt
fehl, sobald ihr Code einen davon benutzt, und jeder Build prüft das fertige Bundle samt der Pakete,
die es einbindet. Die eine Ausnahme ist eine Datei (`src/disk-state.ts`), die `chrome.storage.local`
genau einmal nennt und nur den Eintrag `kennwort-state` annimmt; Test und Build prüfen auch das.
Sprache sowie Hell und Dunkel folgen darum Browser und System; eine eigene Wahl merkt sich die
Extension nicht. Ihre Einstellungen (bisher eine, oben) liegen in `chrome.storage.session` und
gelten nur bis zum Schließen des Browsers.

## Entpackt laden

Zum Entwickeln baust du die Extension und lädst den Ordner direkt in den Browser:

```sh
bun install
bun run --cwd apps/extension build:chrome    # oder build:firefox, build:safari, oder build für alle
```

- **Chrome, Edge**: `chrome://extensions` (Edge: `edge://extensions`) öffnen, den
  Entwicklermodus einschalten, **Entpackte Erweiterung laden** und `apps/extension/dist/chrome`
  wählen.
- **Firefox**: `about:debugging#/runtime/this-firefox` öffnen, **Temporäres Add-on laden** und
  die Datei `apps/extension/dist/firefox/manifest.json` wählen. Firefox entfernt das Add-on beim
  nächsten Neustart wieder. `build:firefox` prüft den Build danach mit `addons-linter` von Mozilla
  (dem Prüfer hinter `web-ext lint` und addons.mozilla.org); ein Fehler bricht den Build ab.
- **Firefox für Android**: Auf dem Rechner `npx web-ext run -t firefox-android
  --source-dir apps/extension/dist/firefox --android-device <Gerät>` mit einem per USB verbundenen
  Telefon, auf dem Firefox (oder Firefox Nightly) läuft und in den Einstellungen unter
  **Remote-Debugging über USB** eingeschaltet ist (`adb devices` zeigt das Gerät). Veröffentlicht
  wird über addons.mozilla.org, für Desktop und Android mit derselben Datei.
- **Safari** (macOS mit Xcode, Schritte einer Person): Den Ordner `apps/extension/dist/safari` mit
  `xcrun safari-web-extension-converter apps/extension/dist/safari --project-location <Ordner>
  --app-name Kennwort --bundle-identifier <Bundle-ID des Teams> --no-open` in ein Xcode-Projekt
  wandeln, das eine kleine App für macOS und iOS um die Extension legt. In Xcode unter
  **Signing & Capabilities** das eigene Team wählen und die App einmal starten. Danach in Safari
  unter **Einstellungen → Erweiterungen** Kennwort einschalten und den Zugriff auf Websites
  erlauben. Ohne Signatur geht das nur mit **Entwickler → Nicht signierte Erweiterungen erlauben**
  (das Menü „Entwickler“ unter **Einstellungen → Erweitert** einblenden); Safari vergisst das beim
  Beenden. Auf iOS und iPadOS wird die Extension unter **Einstellungen → Apps → Safari →
  Erweiterungen** eingeschaltet. Für den App Store signiert eine Person mit dem Zertifikat des
  Teams und reicht die App über App Store Connect ein. Die Schleife baut und prüft nur den Ordner:
  Xcode, Signatur und App Store brauchen einen Mac.

Nach einer Änderung baust du neu und lädst die Extension im Browser neu.

Der Build ist reproduzierbar (K-408): Derselbe Commit ergibt in jedem Browser-Ordner dieselben
Bytes, egal wann, wo und in welcher Zeitzone gebaut. `bun run reproducible` im Wurzelordner baut
alles zweimal und nennt jede Datei, die abweicht. CI tut das bei jedem Pull Request. Ein
entpacktes Store-Paket lässt sich Datei für Datei mit dem Nachbau vergleichen; Dateien, die der
Store selbst hinzufügt (bei Chrome `_metadata/`), gehören nicht zum Build. Wie man ein Release der Web-App
nachbaut und mit seinem signierten Manifest vergleicht, steht im
[Sicherheitsdesign](sicherheitsdesign.md#nachbauen-und-vergleichen-k-408).

Name, Beschreibung und der Text des Knopfs in der Symbolleiste stehen in
`apps/extension/public/_locales`, weil Browser und Stores sie selbst lesen. Alle anderen Texte
kommen wie in der Web-App aus `messages/de.json` und `messages/en.json`, übersetzt von einer
eigenen Paraglide-Laufzeit ohne `localStorage` (`apps/extension/paraglide`, erzeugt von
`bun run i18n`, das `bun install` schon aufruft); die Sprache folgt dem Browser.

Für die End-to-End-Tests baut `bun run --cwd apps/extension build:e2e` nach `dist/e2e` eine Fassung,
die zusätzlich die Adressen der Testseiten unter `.test` lesen darf: `activeTab` gibt die Adresse
nur nach einem echten Klick auf das Symbol frei, und den kann Playwright nicht machen. Ein Release
trägt diese Berechtigung nie. Jeder Build prüft außerdem sein fertiges Manifest
(`apps/extension/build/manifest-rules.ts`): dieselben Berechtigungen in jedem Browser, kein
Schlüssel, den nur ein anderer Browser liest (etwa `use_dynamic_url` nur für Chrome,
`browser_specific_settings.gecko` nur für Firefox), kein Host, den nur der Test-Build darf, und genau
ein Tastenkürzel, das nur das Popup öffnet. Die Tests des Inline-Menüs (`e2e/extension-fill.spec.ts`) füllen auf
Testseiten aus und spielen die Angriffe nach: Phishing-Domain, fremdes iFrame, verdecktes und
durchsichtiges Menü. Die Tests zum Speichern (`e2e/extension-save.spec.ts`) melden sich auf
Testseiten an, speichern und aktualisieren und prüfen, dass dasselbe Passwort, ein verstecktes
Passwortfeld, ein Absenden per Skript, eine Seite auf der Liste „Nie für diese Seite“ und eine
verdeckte Leiste nichts speichern. Die Tests der Phishing-Warnung (`e2e/extension-alert.spec.ts`)
tippen das Passwort des Portals auf einer ähnlich aussehenden Domain ein und prüfen, dass die
Warnung kommt und sich nicht zudecken lässt, aber nicht auf dem Portal selbst, nicht bei einem
anderen Passwort, einem versteckten Feld, einem Wert, den die Seite selbst setzt (auch über
`execCommand`) oder nach dem Tippen austauscht, und nicht gesperrt; auf einer Seite unter
`s3.amazonaws.com` kommt sie. Die Tests der Einmalcodes (`e2e/extension-totp.spec.ts`) füllen eine
Anmeldung in zwei Schritten aus, erst das Login, dann den Code, und prüfen den Code gegen RFC 6238;
eine Seite, die das Feld selbst fokussiert und Klicks und Tasten vortäuscht, eine ähnlich
aussehende Domain, eine Subdomain, die übergeordnete Domain, ein fremdes iFrame, die eigene Seite
in einem fremden Rahmen und ein durchsichtiges Menü bekommen keinen Code; kopiert wird nur auf
Klick, nach dem Ausfüllen nur mit der Einstellung, und auch auf einer Seite, die sich die
Zwischenablage verbietet. `e2e/extension-shortcut.spec.ts` drückt das Tastenkürzel wirklich: in
einem Chromium mit Fenster auf einem eigenen X-Server (Xvfb), weil der Browser ein Kürzel selbst
behandelt, bevor eine Seite es sieht; ohne Xvfb wird der Test übersprungen. Die Tests der Passkeys (`e2e/extension-passkey.spec.ts`) legen auf
einer Testseite, die mit dem Server von SimpleWebAuthn prüft, einen Passkey an und melden sich damit
an; eine ähnlich aussehende Domain, die die rpId des Portals beansprucht, bekommt `SecurityError`,
ein fremdes iFrame, „Anderes Gerät verwenden“ und ein gesperrtes Kennwort gehen an einen virtuellen
Authenticator des Browsers, und eine verdeckte Leiste signiert nichts.

## Tests in Firefox und Safari

Playwright lädt Extensions nur in Chromium. Die Tests unter `e2e/engines`
(`bun run e2e:engines`, Konfiguration `playwright.engines.config.ts`) laufen darum in
Playwrights Firefox und WebKit, das für Safari steht, und nehmen jeweils den Build dieses Browsers:

- **Popup** (`e2e/engines/popup.spec.ts`): Das gebaute Popup aus `dist/firefox` in Firefox und aus
  `dist/safari` in WebKit verbindet sich mit dem Test-Server, entsperrt, zeigt den Eintrag für den
  exakten Host, legt die Schlüssel nur in den Sitzungsbereich, stellt den Sperr-Alarm und sperrt
  wieder. Die Schnittstellen des Browsers (Sitzungsbereich, Alarme, Tabs) stellt der Test nach, in
  Firefox wie auf Android ohne `windows` und ohne `setAccessLevel`.
- **Ausfüllen** (`e2e/engines/fill.spec.ts`, mit `apps/extension/harness/engine-harness.ts`): Der
  Code des Content Scripts und des Service Workers in der Engine selbst. Das Menü öffnet nur auf
  einen echten Klick, gefüllt wird nur der exakte Host und ein Frame derselben Herkunft, nie ein
  fremder Frame, nichts bei verdecktem oder durchsichtigem Menü und nichts in ein verstecktes Feld.
  Dasselbe gilt für den Einmalcode in einem Feld, das die Seite dafür auszeichnet. Nur der Weg der
  Nachrichten zwischen den Frames ist nachgestellt.

In CI laufen beide Engines nebeneinander. Was nur im echten Browser geht – die Extension
installieren, Menü und Leiste als echte Extension-Seiten, das Tastenkürzel in Firefox und Safari,
Firefox auf einem Android-Gerät, Safari auf dem Mac –, prüfen diese Tests nicht; das bleibt
Handarbeit vor einem Release.
