# Design

Wie Kennwort aussieht und sich bedient, für Menschen und Agenten. Vorbild ist das Mockup „Kennwort
Mockup“ (Web-App, Extension-Popup gesperrt und entsperrt, Inline-Menü, Handy mit Liste und Eintrag)
und der Look von Kontext: ruhig, kompakt, Zinc-Grautöne, Geist. Eine neue Regel kommt im selben
Pull Request hierher wie die Änderung, die sie braucht.

## Grundsätze

- **Ruhig und dicht**: viel Information auf wenig Platz, aber nie gedrängt; keine Verläufe, keine
  Schatten außer bei schwebenden Elementen (Menüs, Dialoge, Inline-Menü).
- **Vertrauen zeigen, nicht behaupten**: Ein Hinweis wie „Mitgliedschaft signiert · Kette geprüft“
  steht nur da, wo der Client es wirklich geprüft hat. Grün heißt geprüft, sonst nichts.
- **Geheimnisse sind verdeckt**: Passwörter erscheinen als Punkte, bis jemand sie aufdeckt; Kopieren
  und Aufdecken sind eigene Knöpfe mit `aria-label`.
- **Eine Hauptaktion je Ansicht**, dunkel gefüllt; alles andere umrandet oder als Icon-Knopf.

## Farben

Tailwind 4 mit Zinc als Grundpalette; alle Werte als CSS-Variablen, hell und dunkel.

| Token | Hell | Dunkel | Wofür |
| --- | --- | --- | --- |
| `--background` | `#ffffff` | `#09090b` | Fläche |
| `--muted` | `#fafafa` | `#18181b` | Rail, Seitenleiste, Fußzeilen |
| `--accent` | `#f4f4f5` | `#27272a` | gewählte Zeile, Suchfeld am Handy |
| `--border` | `#e4e4e7` | `#27272a` | Linien, Rahmen |
| `--foreground` | `#09090b` | `#fafafa` | Text |
| `--muted-foreground` | `#71717a` | `#a1a1aa` | Nebentext, Beschriftungen (mindestens 4,5:1) |
| `--primary` | `#18181b` | `#fafafa` | Hauptknopf, Logo-Fläche |
| `--primary-foreground` | `#fafafa` | `#18181b` | Text auf `--primary` |
| `--success` | `#15803d` | `#4ade80` | „geprüft“, starke Passwörter |
| `--success-surface` | `#dcfce7` | `#052e16` | Chip „Mitgliedschaft signiert · Kette geprüft“, kurze Bestätigung nach Aufnahme |
| `--warning` | `#b45309` | `#fbbf24` | „Zum Ändern“, Hinweise |
| `--warning-surface` | `#fef3c7` | `#422006` | Badge „ändern“, Befristung |
| `--danger` | `#b91c1c` | `#f87171` | Löschen, Fehler, Phishing-Warnung, Badge „ändern“ in den letzten 7 Tagen vor dem Ablauf eines Eintrags und danach |
| `--danger-foreground` | `#fafafa` | `#09090b` | Text auf `--danger` (mindestens 4,5:1) |
| `--danger-surface` | `#fee2e2` | `#450a0a` | destruktive Hervorhebung im Menü und Dialog |
| `--info` | `#1d4ed8` | `#93c5fd` | offene Zugriffsanfragen, Ziffern im Generator |
| `--info-surface` | `#dbeafe` | `#172554` | Fläche für offene Zugriffsanfragen |

Nebentext auf `--accent` (gewählte Zeile, aktiver Tab) steht in `--foreground`: `--muted-foreground`
erreicht dort nur 4,4:1 statt 4,5:1. Flächen für Gruppen wie die Tab-Leiste sind `--muted`.

Farben, die man unterscheiden muss, unterscheiden sich auch in der Helligkeit. Kein Rot/Grün als
einziges Merkmal: dazu immer Text oder Icon.

## Schrift und Maße

- **Geist** für Text, **Geist Mono** für Passwörter, Einmalcodes, Hosts und Tastenkürzel; selbst
  ausgeliefert, nicht von Google Fonts.
- Größen: 11 px Abschnittstitel (Großbuchstaben, `letter-spacing: .04em`), 12 px Nebentext, 13 px
  Text am Desktop, 15 px Text am Handy, 17–18 px Titel der Detailansicht, 28 px Titel am Handy;
  Einmalcode 18 px (Desktop) bzw. 22 px (Handy) in Geist Mono.
- Abstände im 4-px-Raster; Zeilen in Listen 8 px innen, Karten 12–14 px innen.
- Radien: 6 px Knöpfe und Zeilen, 7–8 px Eingabefelder und Icons, 10–12 px Karten und Menüs,
  rund nur für Avatare und den Zähler an der Glocke; Badges und Filter-Chips 6 px (`rounded-md`, wie shadcn).
- Icons: lucide (die Daten aus `lucide`, gezeichnet von `Icon` in `packages/ui`, weil `lucide-solid` Solid 1 braucht), 16 px am Desktop, 18–22 px am Handy, Strich 2; neue Icons kommen über `@kennwort/ui/icons`.
- **Zeichen eines Eintrags** (`entryMark`, `Mark`): Ein Login zeigt den ersten sichtbaren Buchstaben seines Titels
  (auch Ziffer, Emoji oder andere Schrift, groß, wo ein Zeichen daraus wird; Anführungszeichen und Klammern davor
  zählen nicht), jede andere Art ihr Icon, ein Login ohne lesbaren Titel den Schlüssel. Gleich in Liste, Eintrag, Editor und Popup; halbfett in `--foreground` im selben
  Rahmen wie die Icons, 14 px in der Liste (16 px am Handy), 18 px im Kopf des Eintrags (22 px am Handy). Reine
  Zierde (`aria-hidden`), keine Farbe je Eintrag, nie das Logo der Website: Es zu laden, verriete, wo jemand Konten hat.

## Aufbau

**Desktop (ab `md`, 768 px)**: Rail ohne Logo mit Einträgen, Generator, Einmal-Links, Team, Einstellungen und der Glocke der
Mitteilungen (Zähler als Badge rechts neben dem Symbol), jeder Punkt mit seinem kurzen Namen unter dem Symbol
wie in der Tab-Leiste am Handy; die Rail ist so breit, wie der längste Name braucht. Unten abgesetzt „Sperren“
(Tooltip „Strg+L“, Strg/Cmd+L sperrt überall) und „Konto“ (Tooltip: wessen); in einem niedrigen Fenster (unter 512 px)
rücken die Punkte zusammen; reicht auch das nicht, scrollen die oberen, „Sperren“ und „Konto“ bleiben stehen, und
ein Schatten am Rand zeigt, solange dahinter noch etwas ist (`scroll-hint`). Tooltips zeigen nur, was nicht schon dasteht, in einer Zeile, und verdecken keinen Knopf der nächsten Zeile · Seitenleiste (232 px,
ab `lg`) mit Firma (ihr signierter Name, umbrechend; ohne einen „Eigene Firma“, nie Demodaten), „Alle Einträge“, „Favoriten“, „Zum Ändern“, „Mit mir geteilt“ (sobald jemand
etwas geteilt hat), Tresoren (der persönliche zuerst, geteilte mit Users-Icon und Zahl der Personen), unten der
Hinweis zur Verschlüsselung · Liste (340 px, unter `xl` 312 px, damit dem Eintrag neben der Rail genug Platz bleibt) mit Titel, Suche (`/`; bei jedem geöffneten Tresor, auch dem persönlichen, rechts
daneben „Zugriff · N“, auf jeder Breite an derselben Stelle: führt zu genau diesem Tresor unter Team → Tresore), unter `lg`, wo die Seitenleiste fehlt, die Filter-Chips und die Tresorauswahl
des Handys (auch hier 44 px hoch), und Einträgen (rechts in der Zeile Icon-Knöpfe, 28 px, die Benutzername und
Passwort kopieren, unter `xl` nur einer für das Passwort, sichtbar bei Hover und Tastaturfokus; ihr Platz ist immer frei, damit nichts springt und
„ändern“ stehen bleibt) · Detail mit
Kopfzeile in einer Reihe (Zeichen, Titel, darunter Art, Tresor und letzte Änderung; rechts Stern,
„Bearbeiten“ als einzige Hauptaktion und „⋯“ mit Teilen, Einmal-Link, Etikett, „Frühere Stände …“ (auch für wer nur liest, nicht bei einem geteilten Eintrag) und, nur für wer
bearbeiten darf, zuletzt „Verschieben …“ und „Löschen …“, nur dieses in `--danger`, als Menü auf der Popover-API), Feldkarte (höchstens `max-w-2xl`, Zeilen mindestens 56 px hoch, Kopieren und Aufdecken
als Ghost-Icon-Knöpfe mit Tooltip; eine Adresse, die sich mit `http`/`https` öffnen lässt (auch
`sparkasse.de` ohne Angabe davor), hat davor „Öffnen“ als Link im selben Aussehen, neuer Tab mit
`noopener noreferrer`)
und – sobald der Bereich mindestens 768 px breit ist (Container-Query, nicht die Fensterbreite) –
rechts Zugriff und Verlauf.

**Dateien am Eintrag** (vor dem Verlauf): eine Karte „Dateien“ wie die Felder, eine Zeile je Datei mit
Icon nach der Endung, dem ganzen Namen (bricht um, wird nie gekürzt: jede Endung bleibt sichtbar) und
klein der Größe; rechts die Icon-Knöpfe Ansehen (nur, wo es eine Vorschau geben kann),
Herunterladen und Löschen. Was hochlädt, steht als eigene Zeile darunter: der Schritt in Worten, ein schmaler
Balken in `--primary`, Abbrechen. Scheitert etwas, steht der Grund in `--danger` in derselben Zeile,
beim Hochladen mit „noch einmal versuchen“. Unten „Datei hinzufügen“ (Ghost-Knopf mit Büroklammer) und klein die
Grenze; zieht man Dateien darüber, bekommt die Karte einen gestrichelten Rahmen auf `--muted` und sagt „Dateien hier ablegen“.
Offline sind die Knöpfe grau, und die Karte sagt warum. Wer nur liest, sieht die Karte nur, wenn es
Dateien gibt. Die Vorschau ist ein Dialog `lg`: ein Bild als Standbild, eingepasst, oder
reiner Text in Geist Mono; nie eine Seite, kein PDF. Löschen fragt (`sm`, `destructive`) und nennt die 30 Tage; so lange steht die Datei
darunter unter „Frühere Dateien“, mit Datum und ohne Löschen. Kannte jemand, der gegangen ist, eine Datei, sagt ihre
Zeile „zum Ändern“ und bekommt einen Haken zum Abhaken. Am Handy rücken mehr als zwei Knöpfe unter den Namen.

**Export und Import mit Dateien:** unter dem Format steht beim verschlüsselten Export ein Haken „… angehängte Dateien
mitnehmen“ mit der Gesamtgröße, an. Solange Dateien unterwegs sind, zeigt die Karte Balken, Namen der Datei und
„Abbrechen“ und sagt, nach wie vielen Minuten ohne Eingabe sich Kennwort sperrt. Was fehlt, steht danach als Liste in einem Kasten in `--danger`, nach dem Grund geordnet: Datei und Eintrag.

**Import, Anbieter wählen:** ein Knopf je Anbieter, die häufigsten zuerst (Browser, dann die verbreiteten Manager, dann
Authenticator-Apps), „Andere Tabelle“ zuletzt. Hat einer mehrere Formate, steht über dem nächsten Schritt eine Auswahl,
vorbelegt mit dem, das am meisten mitbringt. Am Ende ist „Einträge ansehen“ die Hauptaktion.

**Fortschritt** (`Progress` in `packages/ui`): ein schmaler Balken, 6 px, rund, in `--primary` auf `--border`, hell und
dunkel; nie der Balken des Browsers. Er hat immer einen Namen (`aria-label`), daneben steht der Stand in Worten.

**Eintrag löschen**: „Löschen …“ fragt in einem Dialog `sm` (`destructive`, „Abbrechen“ hat den
Fokus) und legt den Eintrag in den Papierkorb seines Tresors. Unter der Liste eines Tresors und
unter „Alle Einträge“ steht dann, als Ghost-Knopf in `--muted-foreground` mit Papierkorb-Icon,
„Papierkorb · N“; er öffnet einen Dialog mit einer Zeile je Eintrag (Titel, darunter Tresor und
letzter Tag, rechts „Wiederherstellen“ und ein Icon-Knopf in `--danger` für „endgültig löschen“, der
noch einmal fragt). Damit er bei vielen Einträgen nicht erst ganz unten zu finden ist, führt ab `lg` auch „Papierkorb“ mit
der Zahl in der Seitenleiste dorthin (alle Tresore), darunter der letzte Punkt der Tresorauswahl neben den Filter-Chips: ohne
eigenen Platz. Ist er leer, fehlen alle drei. Wer nur liest, sieht auch den Papierkorb nicht.

**Nach dem Löschen und Verschieben** sagt ein Toast, was passiert ist: „„Sparkasse“ liegt im Papierkorb.“ mit dem Knopf
„Rückgängig“, der genau diese Einträge wiederherstellt, oder „„Sparkasse“ ist jetzt im Tresor Büro.“ Mit einem Knopf bleibt ein
Toast 12 statt 5 Sekunden stehen. Beim Sperren und beim Wechsel der Firma verschwindet er.

**Frühere Stände** (Verlauf): ein Dialog `lg` mit dem Titel des Eintrags und einem Satz dazu; darunter die Liste der Stände, neuester
zuerst (Zeit und Person, „aktuell“ am neuesten; je Zeile ein Knopf mit `aria-pressed`; lange Namen brechen um, statt gekürzt zu werden, denn am Handy gibt es kein `title`),
dann der gewählte Stand als Feldkarte wie im Eintrag (höchstens `max-h-64`, die Liste `max-h-56`), geheime Felder
verdeckt bis „Aufdecken“, und zwei Sätze: die Zeit stammt vom Server und ist nicht signiert, wer einen Stand schrieb,
steht in seiner Signatur. Wer bearbeiten darf, hat bei jedem früheren Stand „Diesen Stand wiederherstellen“ als
Hauptaktion (nicht `destructive`: es wird eine neue Version, nichts geht verloren) mit einem Satz dazu; wer nicht schreiben darf, bekommt stattdessen einen Satz, warum die Aktion fehlt (nur lesen dürfen, oder ein Tresor, der auf seinen Schlüsselwechsel wartet; der Satz zum Schlüsselwechsel hat Vorrang, auch für Leser, denn er gilt für alle). Wer bearbeiten darf, liest beim neuesten Stand einen Satz, dass man einen älteren wählt (nur wenn es einen älteren gibt). Der Fokus einer Zeile liegt innen (`focus-visible:-outline-offset-2`), weil die Liste abschneidet. Die gesperrte Zeile des Stands, der geschrieben wird, behält ihren vollen Ring (`disabled:aria-pressed:opacity-100`).

Zustände: Beim Laden steht ein Hinweis in einem dauerhaften `role="status"` (leer nur für Screenreader, `sr-only`);
schlägt das Laden fehl, steht ein `role="alert"` mit „Noch einmal versuchen“, und der Fokus wandert beim Klick in den
Statushinweis und, sobald die Liste da ist, auf den gewählten Stand (ist sie leer, auf den Satz, der das sagt). Statushinweis und leere Liste zeigen den Fokus mit dem Ring der anderen Elemente. Ist die Liste da, sagt der Statushinweis es (für Screenreader), und die Wahl eines Stands wird einmal angesagt; nach einem Fehler beim Wiederherstellen geht der Fokus zurück auf den Knopf, nach einem fehlgeschlagenen Neuversuch auf „Noch einmal versuchen“. Der Knopf „Wiederherstellen“ wird bei der Wahl ins Bild geholt, am Handy liegt er unter der Karte. Der gewählte Stand ist durch Hintergrund und Ring gekennzeichnet, nicht durch eine andere Schrift, damit die Zeile nicht springt. Ist die Liste leer, sagt ein Satz, dass kein Stand geprüft werden konnte. Beim Wiederherstellen nennt sich
der Knopf „Wird wiederhergestellt …“ und ist gesperrt, ebenso die Zeilen, damit der gesperrte Knopf zum Stand gehört, der
geschrieben wird. Ein Fehler steht als `role="alert"` im Dialog (der Fokus bleibt auf dem Knopf, siehe oben); wurde der Dialog währenddessen geschlossen, kommt der Fehler als Toast (bei einem Erfolg nur der Toast, den Dialog eines anderen Eintrags schließt er nicht); wurde nichts geschrieben, weil unter der Nummer ein
anderer Datensatz liegt oder der Eintrag inzwischen weiter ist, sagt der Dialog das und lädt die Liste neu. Hat der Server keine Zeit genannt, steht „Zeit unbekannt“ in der Zeile, die Sätze mit der Zeit sagen es ohne sie. Stände, die
nicht geprüft werden konnten, fehlen; fehlt nur der Schlüssel aus der Zeit vor einem Schlüsselwechsel, sagt ein Satz, wie
viele. Ohne Verbindung fehlt „Frühere Stände …“ im Menü ganz (wie „Verschieben“ und „Löschen“), bei geteilten Einträgen ebenso.

**Eintrag verschieben**: ein Dialog `md` mit dem Titel des Eintrags (oder „N Einträge
verschieben“), einem Satz dazu, was Verschieben heißt, der Auswahl „Ziel-Tresor“ und „Verschieben“
als Hauptaktion; nicht `destructive`, der Eintrag bleibt erhalten. Gelingt nur ein Teil, nennt der
Dialog statt der Auswahl die Einträge, die jetzt in beiden Tresoren stehen, nicht verschoben
sind oder im alten Tresor inzwischen fehlten (`role="status"`), mit „Schließen“; blieb ein Eintrag wegen seiner Dateien stehen, sagt ein Satz je Grund
warum. Solange Dateien mitgehen, steht der Name der aktuellen über den Knöpfen; „Abbrechen“, Esc und × beenden das, und
der Dialog bleibt mit „Wird abgebrochen“, bis er weiß, ob im Ziel etwas liegen blieb. Dann nennt er Tresor und Eintrag. Gibt es einen Eintrag im alten Tresor nicht mehr und hat der Ziel-Tresor ihn nicht bestätigt, bleibt der Dialog auch bei Esc und × offen, mit „Noch einmal versuchen“ und „Trotzdem schließen“. Gelingt nichts, bleibt die Auswahl mit dem Grund darunter.

**Mehrere Einträge**: „Auswählen“ (Ghost-Knopf neben „Neu“, mit `aria-pressed`, dann „Fertig“)
macht aus der Liste eine Liste von Checkboxen; was die Person nicht ändern darf, ist ausgegraut.
Darüber klebt eine umrandete Leiste mit „N ausgewählt“, „Alle N auswählen“ (Ghost-Knopf, sind alle gewählt
„Auswahl aufheben“; gilt für das Suchergebnis), „Verschieben …“ und „Löschen …“ (`danger`),
beide erst mit einer Auswahl benutzbar. Sie steht vor den Zeilen, damit die Tastatur nicht erst durch alle muss.
Umschalt und Klick oder Leertaste nehmen alle Zeilen seit der zuletzt gewählten mit.

**Eintrag bearbeiten und anlegen**: kein Dialog, sondern ein Formular an Ort und Stelle im Bereich
des Eintrags, mittig in derselben Spalte wie die Anzeige (nichts springt beim Öffnen; zwei Spalten nur, wenn der Eintrag Zugriff und Verlauf zeigt), mit demselben Kopf
(Zeichen, Titel) und denselben Abschnitten (Überschrift klein in Großbuchstaben, darunter eine Karte mit einer Zeile je Feld, Trennlinien und grauen Labels wie in der Anzeige);
am Handy ein eigener Screen ohne Liste. Titel (`h1`, „Neuer Eintrag“ oder „Eintrag
bearbeiten“) mit dem Tastenhinweis darunter (erst ab `md`, wie das Kürzel der Suche: am Handy gibt es
keine Tastatur dafür), dann Panels: Allgemein (Tresor und Art beim Anlegen; vorausgewählt ist der
geöffnete Tresor. Kann man dort nicht schreiben oder fällt der gezeigte weg, steht „Tresor wählen“ mit
einem Hinweis in `--danger` darunter und nichts wird gespeichert, bis man wählt; nie rückt still ein
anderer nach, auch nicht beim Import und beim Verschieben. Titel), Felder (mit „Feld hinzufügen“ als Ghost-Knopf), Tags. Ein geheimes Feld ist verdeckt und hat
rechts ein Auge (Ghost-Icon-Knopf mit `aria-pressed`, „… aufdecken“/„… verdecken“); aufgedeckt steht
es in Geist Mono. Der Zauberstab daneben erzeugt ein Passwort, deckt es auf und zeigt darunter auf
`--muted` Länge und Zeichenarten des Generators. Icon-Knöpfe neben Feldern sind am Handy 44 px.
Offline ist „Speichern“ gesperrt; die eine Meldung ist der Hinweis „Offline – nur lesen“, das
Formular bleibt mit den Eingaben offen. Unten klebt die Leiste mit dem Badge
„Nicht gespeichert“, sobald sich etwas geändert hat, „Abbrechen“ und dem Hauptknopf „Speichern“.
Esc bricht ab, Strg/Cmd+Enter speichert, Enter in einem Feld speichert wie gewohnt. Wer mit
Änderungen geht (Abbrechen, Esc, ein Link in der App, Schließen des Tabs), wird gefragt: „Änderungen
verwerfen?“ mit „Weiter bearbeiten“ (Fokus) und „Verwerfen“ in `--danger`; das ist ein echter
`<dialog>`, wie jede Bestätigung, die etwas zerstört.

**Firma anlegen**: Einrichtungs-Code, Firmenname, Dein Name, Passphrase zweimal; jedes Feld außer
„Passphrase wiederholen“ mit einem Satz Hilfe. Fehler nennen das erste leere oder ungültige Feld von
oben. Das Notfall-Blatt danach (Seite, Druck und PDF) nennt zuerst die Firma; nach einer Einladung oder über den
Anmeldedienst erst, wenn ihre Richtlinie geprüft ist, bis dahin fehlt die Zeile.

**Einladung annehmen**: Über der Passphrase stehen in `--muted` „Eingeladen von“ und „Firma“ aus dem Link, darunter
„So steht es im Link, geprüft ist es nicht.“ Kein Häkchen, kein Schild, keine Farbe, die Vertrauen verspricht. Fehlt
ein Name, fehlt seine Zeile; fehlen beide, fehlt die Fläche. Heißt die Firma laut Unterschrift anders als im Link, steht
das als Fehler über dem Notfall-Blatt.

**Entsperren**: Mit Maus steht der Cursor gleich im ersten leeren Feld (`createStartFocus`), am Handy nicht, sonst
ginge die Tastatur auf. Ein Gerät ohne gemerktes Konto bietet „Mit Notfall-Blatt anmelden“ an, so heißt dann auch die
Seite; „Anderes Konto“ steht nur dort, wo schon eins gemerkt ist. Ein leeres Feld nennt der Fehler beim Namen.

**Passphrase eintippen** (`PassphraseInput`: Entsperren, Firma anlegen, Einladung annehmen, Passphrase zurücksetzen und
ändern): Das Feld ist verdeckt, rechts daneben „{Feld} aufdecken“ mit `Eye`/`EyeOff` und `aria-pressed`; jedes Feld hat seinen
eigenen Knopf. Beim Abschicken ist es wieder verdeckt. Aufgedeckt bleibt es dasselbe Feld für Passwortmanager, ohne
Rechtschreibprüfung und Autokorrektur.

**Fehler in den Konto-Formularen**: Geht es sicher um ein Feld, steht der Fehler unter diesem Feld (`error` an `Input`: Rand und
Text in `--danger`, `aria-invalid`, `aria-describedby`) und der Cursor springt dorthin, erst beim Abschicken, nie beim
Tippen. Kommen mehrere Felder in Frage („Konto-ID, Geräteschlüssel oder Passphrase stimmt nicht“) oder keins, steht er
wie bisher oben auf der Karte. Es gibt immer nur einen Fehler.

**Notfall-Blatt**: Konto-ID, Geräteschlüssel und Wiederherstellungsschlüssel, jeder mit einem Satz in
`--muted-foreground` dazu, wofür man ihn braucht, zwischen Name und Wert. Darunter nebeneinander
„Drucken“ und „Als PDF speichern“ (umrandet), die Bestätigung als Checkbox und „Weiter“ als Hauptaktion.
Gedruckt wird nur das Blatt (`.kennwort-print`, `print.css`), schwarz auf weiß, eine Seite A4 ohne Rand des
Browsers, damit er weder Adresse noch Titel dazudruckt. In der Mobile-App fehlt „Drucken“: Ihr WebView kann es nicht.

**Erster Start** (in der Liste): Solange der Inhaber keinen Eintrag sieht, steht bei ihm statt
„Keine Einträge“ „Erste Schritte“: Titel, ein Satz, darunter eine Karte aus drei Zeilen wie in
den Einstellungen (`LinkRow`: Icon, Name, ein Satz, Chevron; die ganze Zeile ist anklickbar) – ersten Eintrag
anlegen (nur, wenn das Konto gerade einen anlegen kann, also nicht ohne Verbindung), importieren,
Team einladen. Wer eine Einladung angenommen hat und noch nicht bestätigt ist,
liest über der Liste einen Hinweis in `--info-surface` mit Uhr-Icon (`role="status"`): wer noch
bestätigen muss, und dass Einträge bis dahin warten. Der Name ist der aus der Mitgliederliste, ohne
Zusatz wie „geprüft“; ohne Namen heißt es „Wer dich eingeladen hat“.

**Seiten neben der Liste** (Mitglieder, Mitteilungen, Sicherheit, Einstellungen und die Seiten
darunter): `pageClass()` aus `packages/ui` legt alles in eine zentrierte Spalte, nie halb leer an
den linken Rand gedrückt. `reading` (768 px) für Formulare und Texte, `wide` (1152 px) für Seiten mit
zwei Spalten: Mitglieder mit der Liste links und den Firmen-Regeln rechts (ab `xl`), Mitteilungen mit
der Liste links und den Push-Einstellungen rechts (ab `lg`). Kopf jeder Seite: Titel, darunter ein Satz in
`--muted-foreground` (`introClass`). Ein Abschnitt ist ein Panel (`panelClass`, `panelTitleClass`):
Rahmen, Radius 12 px, 16–20 px innen, Titel 14 px halbfett. Leere Listen stehen in einem gestrichelten
Rahmen statt als loser Satz. Findet eine Suche nichts, steht dort „Nichts gefunden für „…““ und, wenn
der Filter oder Tresor Treffer verdeckt, der Knopf „N Treffer in allen Einträgen“ (`NothingFound`, auch im
Popup). Solange beim Öffnen noch Tresore laden, steht dort „Einträge werden geladen …“, bei schon
gezeigten Zeilen als Leiste am unteren Rand der Liste.

**Sicherheit** (`reading`): oben „Zu ändern“, darunter der Monatsbericht und die Prüfung gegen Datenlecks. Die
Zahlen sind Filter-Chips als Umschalter („Alle · 7“, dann je Grund), genau einer ist an; „Alle“ oder ein zweiter
Klick führt zurück. Solange Datenlecks nicht geprüft sind, steht dort „nicht geprüft“, nie „0“, auch im Satz der
leeren Liste. Bis die Einträge geladen sind,
steht dort nur der Ladetext, ohne Zahlen; fehlt ein Tresor, sagt es der Satz statt „Nichts zu tun“. Je Eintrag eine Zeile: Titel (höchstens zwei Zeilen), Benutzername, darunter jeder Grund mit einem
Punkt in `--warning`, das Dringendste zuerst; Datenleck und ein Ablauf in höchstens 7 Tagen in `--danger`. Rechts
„Jetzt ändern“, wenn ein neues Passwort hilft. 50 Zeilen, dann „Weitere anzeigen“. Ergebniszahl und leere Liste
sind ein `role="status"`; verschwindet oder wandert eine Zeile, bleibt der Fokus auf ihr oder geht auf die nächste.

**Team**: eine eigene Seite ohne Liste und Seitenleiste, mit zwei Reitern **Mitglieder** und
**Tresore** (`/members` und `/vaults`; `/team` öffnet die Mitglieder, `/groups` leitet auf `/vaults`
weiter). Rail und Tab-Leiste markieren „Team“ auf beiden.

**Team → Mitglieder**: unter „Jemanden einladen“ das Panel „Offene Einladungen“ (nur wenn es welche
gibt): je Zeile Name, „Eingeladen am … · gültig bis …“, „Link kopieren“ nur auf dem Gerät, das den
Link noch hat, und „Zurücknehmen“. „Inhaber“ in der Rollen-Auswahl fragt mit einem Dialog nach
(`sm`, nicht destruktiv: Hauptknopf „Zum Inhaber machen“); bis zur Antwort zeigt die Auswahl die
bisherige Rolle. Nach „Bestätigen“ (auch nach dem Code-Vergleich beim Anmeldedienst) fragt der Dialog „Tresore für {Name}“,
wenn es gemeinsame Tresore gibt, die man verwaltet: je Tresor eine Auswahl, zuerst „Kein Zugriff“, dazu „Überspringen“
und „Freigeben“ (gesperrt, bis etwas gewählt ist). Was scheitert, bleibt mit Namen und Rolle im Dialog stehen. „Firmenschlüssel“ (Vergleichscode, „Neuen Firmenschlüssel anlegen“) ist das letzte Panel
der rechten Spalte und eingeklappt (`Disclosure`): Man braucht es selten, und nie beim Einladen.

**Team → Tresore**: zweispaltig ohne Dialog für Mitglieder (links 264 px Liste der geteilten Tresore
mit Zähler für offene Anfragen, „Neuer Tresor“ als Modal und darunter „Nur für dich“; rechts das
Detail mit Kopf, Hinzufügen-Leiste für mehrere Personen mit Rolle und Befristung, offenen Anfragen
in `--info-surface`, nach Rolle gruppierten Mitgliedern mit „⋯“-Menü zum Ändern/Befristen/Entfernen
und rechts ab 1020 px Container-Breite dem Verlauf aus dem signierten Log und der Rollen-Legende).
Zwischen 600 px und 1020 px rutscht der Verlauf unter die Mitglieder; unter 600 px zeigt die Seite
Liste und Detail nacheinander, mit Zurück-Knopf und einem Bottom Sheet für „Personen hinzufügen“.
Im Kopf des Details führt „N Einträge“ (umrandet, mit Listen-Icon, zwischen den Badges) zu den Einträgen
des Tresors, das Gegenstück zu „Zugriff · N“ neben der Suche. Der gewählte Tresor steht in der Adresse
(`/vaults/<id>/access`): Browser-Zurück führt zu ihm zurück, und der Fokus steht wieder auf dem Link,
über den man gegangen ist. Nie steht dort ein anderer Tresor als der
in der Adresse: Ohne Zugriff heißt es „Kein Zugriff“ wie bei den Einträgen, bei einem gelöschten oder nicht zu
öffnenden Tresor steht das im gestrichelten Rahmen mit „Alle Tresore“. Nur ohne ID zeigt die Seite den ersten
geteilten Tresor und bleibt bei ihm, auch wenn er wegfällt. Der persönliche Tresor hat beides auch: Seine Seite sagt, dass ihn niemand
sonst sieht, auch Inhaber und Admins nicht.

**Im Fluss bleiben**: Sicherheit behält die Seitenleiste, der Punkt dort ist
markiert, und in der Rail bleibt „Einträge“ aktiv; „Sicherheit“ ist unter `lg` ein Filter-Chip neben
„Zum Ändern“, und die Seite hat oben den Link „← Einträge“. Die Seiten unter den Einstellungen (Import, Export, Notfallzugriff,
Firmen, Protokoll, Datenschutz, Passphrase ändern, Schlüssel erneuern) markieren „Einstellungen“ in Rail und Tab-Leiste
und haben oben den Link „← Einstellungen“.

**Einstellungen → Protokoll** (nur Inhaber und Admins, Gruppe Firma): links ein Panel mit den Filtern
Von, Bis, Person, Aktion und Tresor (am Handy zwei Spalten), darunter die Ereignisse, das Neueste zuerst,
50 Zeilen und „Weitere anzeigen“; ab `md` in Spalten Zeit, Person, Aktion mit Ziel, Nummer, am Handy
führt die Aktion. Rechts (ab `xl`, sonst oben) „Prüfung“ und „Exportieren“. Grün mit Schild nur, wenn das
ganze Log bis zum ersten Ereignis geprüft ist und nichts offen bleibt; ein Teil steht neutral mit den Nummern von bis und dem Knopf
„Ganzes Protokoll prüfen“. Stimmt etwas nicht, steht darüber ein Kasten mit rotem Rahmen
(`role="alert"`) mit Nummer und Grund, je eine Zeile für die Kette und für den Stand, den das Konto kennt,
und das Ereignis trägt ein rotes Badge. Nicht prüfbare Unterschriften stehen gelb mit Anzahl unter
„Prüfung“, die Erklärung samt nächstem Schritt offen darunter; grün ist die Prüfung dann nicht.
„Neuen Stand annehmen“ steht dort nur, wenn die Kette stimmt, und
öffnet einen Dialog der Art „destruktiv“ mit dem Fokus auf „Abbrechen“. Ladefortschritt, Trefferzahl und
„Kein Ereignis passt“ sind `role="status"`; verschwindet ein Knopf mit seinem Klick, geht der Fokus auf die
Liste oder die Überschrift „Prüfung“ statt an den Seitenanfang. „Was die Prüfung nicht beweist“
klappt darunter auf.

**Einstellungen**: Gruppen mit Titel und einem Satz – Allgemein, Firma, Daten, Konto, Geräte und
Anmeldung. Sperren ist keine Einstellung (Rail, am Handy Kopfzeile). Jede Gruppe ist eine Karte aus
Zeilen: links Name und Hilfe, rechts die Steuerung; eine Zeile, die eine eigene Seite öffnet, ist
ganz anklickbar, mit Icon und Chevron; der Knopf darin heißt nur wie die Zeile. „Firma“ beginnt mit
„Firmenname“, „Konto“ mit „Dein Name“: rechts der Name und „Ändern“ (Dialog), nur für den, der ihn
ändern darf; sonst sagt die Hilfe, wer es kann. Die Gruppen wechseln
über Tabs (`role="tablist"` mit Pfeiltasten und roving `tabindex`): ab `md` als klebende vertikale
Leiste links, am Handy als umbrechende Pill-Leiste oben, damit keine Gruppe abgeschnitten wird.

**Push-Einstellungen** (Mitteilungen): die Arten nach Thema gruppiert – Zugriff, Sicherheit, Notfall,
Konto, Sonstiges –, je Gruppe ein Titel in 11 px Großbuchstaben und Trennlinien ohne verschachtelten
Rahmen; jede Zeile hat links den Namen und einen kurzen Satz, rechts einen Switch. Ebenso
einzelne Schalter wie der Datenleck-Abgleich und die Aufnahme über den Anmeldedienst.

**Handy (unter `md`)**: ein Screen zur Zeit, über die URL gewählt; oben auf jeder Seite eine
schmale Kopfzeile mit der Mitteilungen-Glocke (bei offenem Konto; 44 px, Zähler als Badge) und rechts
daneben dem Schloss zum Sperren (44 px), großer Titel, Suchfeld,
Filter-Chips („Alle“, „Favoriten“, „Zum Ändern · 3“, „Mit mir geteilt“ wie in der Seitenleiste) und
daneben die Auswahl „Alle Tresore“ für einen einzelnen Tresor,
Liste mit Zeichen im 40-px-Rahmen, jede Zeile mit dem Namen ihres Tresors (bei einem mit mir geteilten Eintrag „Geteilt von …“) vor dem Benutzernamen und rechts, immer sichtbar, einem Knopf „Kopieren“ für das Passwort (44 px; ebenso auf jedem breiten Bildschirm ohne Hover, etwa einem Tablet); Eintrag mit Zurück-Link, großem Zeichen und den Knöpfen daneben, darunter der Titel (höchstens zwei Zeilen), Feldkarte; unten Tab-Leiste mit 5 Tabs
(Einträge, Generator, „Links“ für die Einmal-Links, Team, Einstellungen; gleich breit, außer ein
Name braucht mehr, abgeschnitten wird keiner) und Safe-Area-Abstand.
Berührungsziele mindestens 44 px. Der Hinweis „Offline – nur lesen“ schwebt hier nicht: Er ist ein
Band über der Tab-Leiste und nimmt sich seinen Platz; eine Tabelle,
deren Spalten nicht passen (Monatsbericht), wird je Zeile eine Karte mit beschrifteten Werten; in
einer Listenzeile mit Steuerung (Mitglieder) bekommt die Steuerung eine eigene Zeile unter dem Namen.

**Extension-Popup (360 × 600)**: Kopf mit Logo, Einstellungen (Zahnrad) und Sperren, Suche, Filter-Chips „Alle“ und
„Favoriten“, „Für <Host>“ mit Treffern (Kopieren von Benutzername, Passwort und Einmalcode als
Icon-Knöpfe; ausgefüllt wird im Inline-Menü), darunter alle Einträge, Fußzeile mit „Generator“,
Sperrzeit und Link zur Web-App. Ein Treffer mit Einmalcode zeigt
ihn als dritte Zeile: Geist Mono 13 px in zwei Gruppen, daneben klein „noch 25 s“.
Beim Öffnen steht der Cursor in der Suche, gesperrt in der Passphrase, beim Verbinden im ersten leeren Feld
(`createStartFocus`; nur mit Maus, am Handy ginge sonst die Tastatur auf). Generator und
Einstellungen ersetzen die Liste, ihr Knopf ist dann gedrückt; die Einstellungen sind Schalter mit
Titel und einer Zeile Erklärung, darunter das Tastenkürzel als `kbd`. Gesperrt: Schloss, „Kennwort ist gesperrt“, der Server darunter in Geist Mono, die
Passphrase mit dem Hauptknopf „Entsperren“, Link „Anderes Konto“; „Mit Passkey entsperren“ wird der
Hauptknopf, sobald es Entsperren per Passkey gibt. Noch nicht verbunden: „Mit Kennwort verbinden“
mit Server, Konto-ID, Geräteschlüssel (Secret Key) und Passphrase; über dem Hauptknopf klein in Grau,
was an den Server geht, mit Link „Datenschutz“.

**Inline-Menü**: schwebt unter dem Feld (über ihm, wenn unten kein Platz ist), 320 px breit, Radius
12 px mit Schatten; Kopf mit Logo und Host in Geist Mono, Treffer mit Titel und Benutzername, mit
Tastatur wählbar (↓ im Feld, dann ↑↓, Enter, Esc), Fußzeile mit Tastenhinweis („Neues Login“ ab
K-404). Ein Treffer mit Einmalcode zeigt darunter den Code (Geist Mono 13 px, zwei Gruppen, „noch
25 s“) und rechts den Icon-Knopf „Kopieren“; unter einem Feld für den Einmalcode stehen nur
Treffer mit Code, der Code an der Stelle des Benutzernamens, und Enter füllt ihn ein. Was das Menü
gerade getan hat („Einmalcode kopiert“), steht in `--success` über der Liste. Gesperrt: „Kennwort ist gesperrt“ und der Hauptknopf „Zum Entsperren öffnen“. Ein
verweigertes Ausfüllen nennt den Grund in Rot über der Liste. Es ist ein iFrame der Extension in
einem geschlossenen Shadow DOM.

**Speichern-Leiste** (Extension, nach einer Anmeldung): schwebt oben rechts in der Seite, 360 px
breit, Radius 12 px mit Schatten, wie das Inline-Menü ein iFrame der Extension in einem
geschlossenen Shadow DOM. Kopf mit Logo, „Kennwort“, dem Host in Geist Mono und × zum Schließen;
darunter „Login speichern?“ oder „Passwort aktualisieren?“ mit dem Titel des Eintrags, dem
Benutzernamen (nie dem Passwort), bei mehreren beschreibbaren Tresoren die Wahl des Tresors, der
Hauptknopf „Speichern“ oder „Aktualisieren“ und daneben „Nie für diese Seite“ als Ghost-Knopf.
Gesperrt: „Kennwort ist gesperrt“ und der Hauptknopf „Entsperren und speichern“. Danach kurz
„Gespeichert.“, dann schließt sie sich; ein verweigertes Speichern nennt den Grund in Rot.

**Phishing-Warnung** (Extension, beim Eintippen eines gespeicherten Passworts auf fremder Domain):
dieselbe Leiste oben rechts, mit Rahmen in `--danger`, sperrt die Seite nicht. Kopf wie dort mit dem
Host der Seite (passt ein Host nicht in den Kopf einer Leiste oder des Inline-Menüs, fehlt sein
Anfang, nie sein Ende); darunter ein Schild-Icon und „Ist das wirklich <Host>?“ in `--danger`, ein Satz mit
dem Titel des Eintrags, seinem Host und dem der Seite, der Hauptknopf „Passwort ändern“ (gefüllt in
`--danger`, öffnet `/.well-known/change-password` der echten Website), der Link „Eintrag öffnen“ und
als Ghost-Knopf „Das ist nicht <Host> – trotzdem fortfahren“. Ein verdeckter Klick nennt den Grund in
Rot.

**Passkey-Leiste** (Extension, wenn eine Website einen Passkey anlegen oder damit anmelden will):
dieselbe Leiste oben rechts. Kopf wie dort mit dem Host der Seite; darunter „Passkey in Kennwort
speichern?“ oder „Mit Passkey anmelden?“, klein „für <rpId>“, beim Speichern der Benutzername und bei
mehreren beschreibbaren Tresoren die Wahl des Tresors mit dem Hauptknopf „Passkey speichern“, beim
Anmelden je passendem Passkey ein Hauptknopf „Anmelden als <Name>“; immer „Anderes Gerät verwenden“
als Ghost-Knopf. Ohne passenden Passkey sagt sie das klein in Grau, über „Anderes Gerät verwenden“.
Immer gleich hoch (232 px), was nicht passt, rollt: Die Seite sieht die Größe des Frames. Gesperrt
erscheint sie nicht, der Browser fragt selbst.
Ein verdeckter Klick nennt den Grund in Rot.

## Komponenten

Eigene Komponenten in `packages/ui`, ohne Bibliothek, auf nativen Elementen:

| Komponente | Grundlage | Hinweise |
| --- | --- | --- |
| Button | `<button>` | Varianten `primary`, `outline`, `ghost`, `danger`, `icon`; Icon-Knöpfe immer mit `aria-label`. Höhe aus `--control` (`styles.css`): 32 px (`sm` 28 px), am Handy immer 44 px, ohne Klasse am einzelnen Knopf; die Seiten der Extension bleiben mit `data-dense` bei Mausbedienung klein |
| Eingabe, Suche | `<input>` mit `<label>` | 32 px hoch am Desktop, 44 px (`text-base`) am Handy; Suche mit Lupe und Desktop-Kürzel |
| Auswahl | natives `<select>` mit `selectClass` | wie die Eingabefelder: 32 px hoch (44 px am Handy, in der Liste unter `lg`), Radius 8 px, Rahmen in `--border`, eigener Chevron rechts in `--muted-foreground`; die Liste bleibt die des Browsers |
| Checkbox | `<input type="checkbox">`, `appearance-none` | 16 px, Radius 4 px, gefüllt in `--primary` mit Haken; für Auswahl in Formularen, die erst mit dem Absenden gilt. Nie eine native Checkbox |
| Switch | `<input type="checkbox" role="switch">` | 32 × 18 px, Daumen rutscht nach rechts; für Einstellungen, die sofort gelten. In Einstellungslisten als Zeile: links Name (fett) und ein Satz in `--muted-foreground`, rechts der Switch |
| Dialog | `<dialog>` mit `showModal()` | Eine Hülle für alle Dialoge: Hintergrund `black/50` mit Unschärfe; Karte mittig, `rounded-lg`, Schatten, Breiten `sm` (384 px, Bestätigungen), `md` (512 px, Standard), `lg` (672 px, Teilen, Etikett, Tresor-Mitglieder, Verlauf); Kopf mit Titel (16 px halbfett, `leading-snug`), Beschreibung und ×, lange Wörter darin (ein Dateiname, ein Eintragsname) brechen um (`wrap-anywhere`), statt die Karte zu weiten; dann Inhalt und Fußzeile (`footer` oder `DialogFooter` in einem Formular) mit den Knöpfen rechts, Abbrechen vor der Hauptaktion. `variant="destructive"` zeigt ein Warnzeichen in `--danger` neben dem Titel, die Hauptaktion ist dann `danger`. Am Handy ein Bottom Sheet: volle Breite, unten, oben gerundet, `overscroll-contain` + Safe-Area, Knöpfe 44 px untereinander mit der Hauptaktion oben. Fokusfalle und Esc vom Browser |
| Menü, Popover, Tooltip | Popover-API, CSS Anchor Positioning | Tastatur selbst: Pfeile, Home/End, Esc; `aria-expanded` am Auslöser |
| Disclosure | `<details>` mit `<summary>` | selten Gebrauchtes, eingeklappt: Chevron, der sich beim Öffnen dreht, die ganze Zeile klickbar, am Handy 44 px hoch; Tastatur und Zustand vom Browser |
| Combobox | `<input>` + Popover | Rolle `combobox`, `aria-activedescendant`, Auswahl auf `click` |
| Toast | eigener Bereich mit `aria-live="polite"` | höchstens ein Knopf (`sm`, am Handy 44 px) vor dem ×; verschwindet nicht, solange Fokus darin ist oder die Maus hineinbewegt wurde; eine neue Meldung zum selben Thema ersetzt die alte (Kopieren: es steht nie mehr als eine da, und sie sagt, was die Zwischenablage verliert); Fehler-Toasts mit `role="alert"` |
| Badge | `<span>` mit `badgeVariants` | wie shadcn: `rounded-md`, `px-2.5 py-0.5`, 12 px halbfett; `default`, `secondary`, `outline`, `destructive`, dazu `warning` („ändern“: dezent umrandet mit einem Punkt in `--warning`, keine gefüllte Pille; in den letzten 7 Tagen vor dem Ablauf eines Eintrags und danach `destructive`; in der Liste „Zum Ändern“ nur dann, sonst nähme es jedem Titel Platz) und `success` („Bestätigt“). Jedes Etikett, jede Rolle, jeder Status und jeder Zähler (in der Seitenleiste `outline`) nutzt sie; der Zähler an „Zum Ändern“ fehlt, solange er 0 wäre |
| Filter-Chip | `toggleVariants` (wie shadcn Toggle/ToggleGroup) | `h-8`, `rounded-md`, Rahmen, `px-3`, 14 px; ausgewählt `bg-accent`, gelesen aus `aria-pressed` (Knopf), `aria-current="page"` (Link) oder `data-state="on"`. Unter `lg` im 44-px-Link, im Popup als Knopf mit `aria-pressed` |
| Zähler an der Glocke | `CountDot` | kleiner runder Punkt in `--primary`, „99+“ ab 100; nur Anzeige, den Namen trägt der Link |
| Geheimnisfeld | Text + Aufdecken + Kopieren | Punkte in Geist Mono (`translate="no"`), 44-px-Knöpfe am Handy |
| Einmalcode | Geist Mono + Sekunden-Countdown | `tabular-nums`, `translate="no"`, Countdown als Text „noch N Sekunden“ |

`cn()` setzt Klassen zusammen, `variants()` wählt Varianten typisiert; Konflikte vermeiden
Komponenten über `data-*`-Attribute statt durch Überschreiben von Klassen.

## Texte

- Du-Form, kurz, ohne Fachwörter: „Ausfüllen“, „Zum Ändern“, „Zugriff anfragen“, „Kennwort ist
  gesperrt“.
- Sicherheitsbegriffe nur, wo sie helfen, und dann erklärt: „Ende-zu-Ende-verschlüsselt“ ja,
  „AAD“ nie in der Oberfläche.
- Ein Wort je Sache, nach dieser Liste; `scripts/terms.test.ts` liest sie und scheitert, wenn ein
  abgelöster Begriff in `messages/de.json` steht. Der englische Name darf nur in Klammern direkt
  hinter dem Begriff stehen: beim ersten Vorkommen je Bildschirm oder Doku-Seite, weil ältere
  Blätter und andere Passwortmanager ihn nutzen. Englische Texte sagen „Recovery Kit“, „Secret Key“
  und „Recovery Key“.

| Begriff | In Klammern | Abgelöst | Was es ist |
| --- | --- | --- | --- |
| Notfall-Blatt | Recovery Kit | Recovery-Kit, Wiederherstellungs-Kit, Kit | das Blatt mit Firma, Server, Konto-ID und den beiden Schlüsseln |
| Geräteschlüssel | Secret Key | Secret Key | meldet mit der Passphrase ein neues Gerät an. Einer je Konto, auf allen Geräten derselbe: Wo er erklärt wird, steht das dabei, nie „der Schlüssel dieses Geräts“ |
| Wiederherstellungsschlüssel | Recovery Key | Recovery Key | öffnet das eigene Konto ohne Passphrase; nur dieser heißt so |
| Wiederherstellung durch die Firma | – | Firmen-Recovery, Recovery | ein Inhaber stellt einen Zugang wieder her; ihr Schlüssel ist „der Schlüssel für die Wiederherstellung“ |
| Firmenschlüssel | – | Wurzelschlüssel, Root | bestätigt Mitglieder und Regeln der Firma |
| Schlüssel deines Kontos | – | Account Key | was Passphrase, Passkey und Wiederherstellungsschlüssel öffnen |
| verschlüsselt | – | Chiffretext, Geheimtext | als Eigenschaft sagen: „verschlüsselte Daten“; Namen von Firma und Mitgliedern gehören nicht dazu |
| Prüfsumme | – | SHA-1, Hash | was beim Datenleck-Abgleich in Teilen hinausgeht |

- Eine Fehlermeldung nennt nur Felder, die auf dem Bildschirm stehen.
- Jeder Text in `messages/de.json` und `messages/en.json`, Datum und Zahlen über `Intl`.

## Testdaten

Die Firma „Weber Haustechnik“ mit Jonas, Anna, Sandra, Max, Tim und Lea; Tresore Persönlich, Büro,
Buchhaltung, Kunden-Zugänge, Baustellen-Tablets; Adressen unter `weber-haustechnik.test`, Websites
unter `.test`.
