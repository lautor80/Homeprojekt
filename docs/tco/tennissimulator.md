# Tennissimulator (Taktik üben) – Reiter „Training“ der Club-Tour

Kein eigener Menüpunkt mehr: Der Simulator ist der Reiter **Training** der App **Mein Bereich → Club-Tour** (`/tco/tour`,
Recht `tco.tour:edit`, siehe [club-tour.md](club-tour.md)). Ein Tennisspiel im Browser, das die
**taktische Entscheidung** trainiert: Die Figur läuft und trifft von selbst, der Spieler wählt Schlagart, Ziel, den Weg ans Netz
und die eigene Stellung. Bewertet wird die Entscheidung, nicht das Ergebnis. Auf den Schwierigkeitsgraden „Fortgeschritten“
und „Profi“ trifft und läuft der Spieler zusätzlich selbst (siehe unten). Die Turnierspiele der Club-Tour rechnet weiterhin
der Server; selbst zu spielen ist eine Möglichkeit, keine Pflicht.

**Eine App, ein Recht (Migration `268_tour_eine_app.sql`):** Das frühere Recht `tco.tennis:edit` und die App
„Tennissimulator“ in Menü, Kacheln und Rollenpflege gibt es nicht mehr. Die Migration gibt jeder Rolle mit dem alten Recht
`tco.tour:edit` und löscht das alte; in API-Schlüsseln wird es nur entfernt (der Simulator war für Schlüssel nie nutzbar),
ein angepinnter Favorit `/tco/tennis` zeigt danach auf `/tco/tour`, ein Funktionsschalter der alten App entfällt. Die
Adresse `/tco/tennis` bleibt als Route bestehen (alte Links): Sie öffnet die Club-Tour im Reiter „Training“.

Der Reiter ist auch ohne eigenen Tour-Spieler und ohne zugeordnetes Mitglied nutzbar; Trainingspunkte gibt es nur mit
Tour-Spieler.

## Spielarten

| Spielart | Ablauf |
|---|---|
| **Training** | acht Übungen zu typischen Lagen (Cross-Duell, kurzer Ball, Bedrängnis, Passierball, Volley, Stopp, Aufschlag plus eins, Return), je 8 Durchgänge, jede mit einem **Schwerpunkt** (siehe unten). Das Spiel hält an, bewertet wird die Schlüsselentscheidung; Merksatz nach jedem Punkt, 0 bis 3 Sterne (ab 50, 70, 85) |
| **Spielformen** | Spiele aus dem Vereinstraining mit eigener Zählweise gegen einen Gegner der Wahl (siehe „Spielformen“) |
| **Coaching** | Match mit Coach: hält vor jedem eigenen Schlag an, zeigt Ampel (Verteidigen, Aufbauen, Angreifen), Zielzonen auf dem Platz und bis zu drei Empfehlungen mit Begründung; „Noch einmal“ wiederholt den Punkt mit demselben Zufall |
| **Match** | freies Spiel, Zeit zum Entscheiden wählbar (Anhalten, Zeitlupe, Echtzeit); der Coach bewertet im Hintergrund, Auswertung am Ende |

Gegner: sieben erfundene Spieler von LK 21 bis LK 4 mit sechs Spielstilen, dazu ein **eigener Gegner** (Spielstärke, Schlaghand,
Spielstil, Stärken und Schwächen). Die eigene Figur ist im Reiter „Training“ der Tour-Spieler: Name, Hand, Rückhand, Spielstil,
Stärken aus den Fähigkeiten (`profil()` der Club-Tour) und Aussehen – ein eigenes „Mein Profil“ gibt es dort nicht mehr
(siehe `docs/tco/club-tour.md`, „Ein Profil“). Ohne Tour-Spieler: Standardfigur und Hinweis „Spieler anlegen“. Plätze: Sandplatz, Tennishalle,
Hartplatz am Abend (unterschiedlicher Absprung). Länge: Tiebreak bis 7, Kurzsatz bis 4, ein Satz, zwei Gewinnsätze mit Match-Tiebreak.

## Schwerpunkte der Übungen

Jede Übung hat einen Schwerpunkt (`Schwerpunkt` in `logik/uebungen.ts`) mit fester Regel für den **ganzen Ballwechsel**:

- **Partner:** `gegnerWahl(l, u, r, nur)` wählt nur unter den Schlägen, die `schwerpunkt.partner` zulässt (bleibt keiner übrig,
  gelten alle); `partnerStellung` setzt bei Bedarf seine Stellung. Vorher hielt sich nur das Zuspiel an die Übung, danach
  spielte der Partner frei.
- **Spieler:** `schwerpunkt.pruefen` prüft die gewählte Lösung (Schlagart, Ziel, Netz) im Augenblick des Treffens,
  `schwerpunkt.stellung` die gewählte Stellung. Bei Missachtung endet der Punkt sofort für den Partner (`Punkt.verstoss`,
  Ereignis `verstoss`, Punktende „Schwerpunkt Cross: Dein Ball ging longline – Punkt weg.“). Geprüft wird die **Entscheidung**,
  nicht wo der Ball durch die Streuung landet.
- **Bewertung:** Der Verstoß zählt als Schlüsselentscheidung mit 0 Punkten (`Urteil` „Schwerpunkt verlassen“, `ausgang:
  'verstoss'`), die Auswertung nennt die Zahl der Verstöße. Der Coach rechnet in einer Übung nur mit Lösungen innerhalb des
  Schwerpunkts (`analysieren(l, u, nur)` über `Punkt.erlaubt`): Empfehlung, Zielzonen und Bestwert widersprechen der Regel nie.
- **Warnung:** Nach der Wahl zeigt der Platz „Außerhalb des Schwerpunkts: …“ (`Punkt.verstossBei`); bis zum Treffen lässt sich
  die Wahl noch ändern.

| Übung | Schwerpunkt | Partner (jeder Schlag) | Punkt weg, wenn |
|---|---|---|---|
| Cross-Duell | Cross | lang cross in die Ecke des Zuspiels (Topspin oder Slice, Ziel mindestens 2,4 m seitlich und 9 m tief), nie ans Netz | Ziel nicht in der Cross-Hälfte (weniger als 1,1 m jenseits der Mitte: „durch die Mitte“, sonst „longline“), Stopp oder „Ans Netz“ – bei **jedem** eigenen Schlag. Fünf eigene Bälle im Schwerpunkt gewinnen den Punkt („Schwerpunkt gehalten“) |
| Der kurze Ball | Angriff | verteidigt von der Grundlinie: nie ans Netz, kein Stopp | erster Schlag ist Stopp, Lob oder kürzer als 7 m |
| In Bedrängnis | Befreien | greift weiter an: Topspin oder Druckschlag lang in die Ecken, nie ans Netz | beim ersten Schlag und solange die Ampel auf „Verteidigen“ steht: Druckschlag, Stopp oder kürzer als 7 m |
| Passierball | Passierball | rückt mit jedem Ball ans Netz auf (außer aus dem Volley oder von weiter als 10,4 m), kein Stopp, kein Lob | solange der Partner am Netz steht (Ziel seiner Laufbahn näher als 7 m): Stopp oder „Ans Netz“ |
| Am Netz | Am Netz | bleibt hinten und passiert (auch Lob), kein Stopp | eigene Stellung vom Netz hinter 7 m getippt |
| Stopp erkennen | Stopp | nur Topspin, Slice, Lob, nie ans Netz; stellt sich nach Schlägen von hinter der Grundlinie wieder auf 14,6 m | erster Schlag ist kein Stopp |
| Aufschlag plus eins | Aufschlag plus eins | bleibt hinten, kein Stopp | erster Schlag nach dem Aufschlag ist Stopp, Lob oder (außer als Volley) kürzer als 7 m |
| Return | Return | schlägt auf, bleibt danach hinten, kein Stopp | Return ist ein Stopp oder kürzer als 8 m |

Dieselbe Tabelle zeigt die Startseite („Alle Regeln ansehen“, aus `partnerText` und `verstossText`). Tests: je Übung über
mehrere Saaten jeder Schlag des Partners gegen eine zweite, im Test aufgeschriebene Regel; je Übung jeder Verstoß mit Meldung,
Punktverlust und 0 Punkten.

## Bewertung des Coachs

`coachWert` (`logik/coach.ts`) schätzt je Schlag die Chance auf den Punkt; der Abstand zur besten Lösung ergibt Note und Taktik-Wert.

| Abstand zur besten Lösung | Note |
|---|---|
| unter 5 Prozentpunkte | Stark entschieden |
| unter 11 | Gute Wahl |
| unter 20 | Geht besser |
| ab 20 | Falsche Idee |

Taktik-Wert je Entscheidung: 100 minus 3 je Prozentpunkt Abstand.

**Warum geeicht (28.12.2026):** `bewerten` rechnet nur bis zur nächsten Antwort des Gegners. Damit galt beim Aufbauen fast nur der
Druckschlag als gut, lange sichere Bälle bekamen „Geht besser“ oder „Falsche Idee“. Nachgespielt (401 Lagen, rund 6900 Schläge, je
30-mal zu Ende, acht Paarungen, alle Beläge) gewinnen beim Aufbauen fast alle langen Bälle gleich oft, der Druckschlag eher seltener.

| Prüfung | vorher | geeicht |
|---|---|---|
| Zusammenhang Bewertung und gewonnene Punkte (Korrelation in der Lage) | 0,45 | 0,73 |
| gewonnene Punkte, wenn man der Empfehlung folgt | 39,7 % | 45,8 % |

- Lang durch die Mitte zählt mehr; Stopp und Nachrücken zählen mehr aus dem Feld heraus und weniger von hinten.
- Die Zuschläge für Stopp und Netz sind bewusst kleiner als gemessen, damit der lange Ball beim Angriff eine gute Wahl bleibt.
- **Unverändert:** Spielmotor, Computergegner und Turnierspiele der Club-Tour (`bewerten`, `gegnerWahl`), dazu die Bewertung des Aufschlags.
- **Grenze:** Geeicht an der Simulation, nicht an echten Spielen.

## Spielformen

`logik/spielformen.ts` (`SPIELFORMEN`, `formPunkt`, `formZuspiel`), gestartet mit `SpielOpt.form` und `modus: 'coach'`: Das Spiel hält
vor jedem eigenen Schlag an, die Empfehlungen sind zu Beginn ausgeblendet (Lampe). Kein Aufschlag: Jeder Ballwechsel beginnt
mit einem ruhigen Zuspiel, abwechselnd vom Gegner und von der eigenen Figur (geschieht von selbst, `Punkt.amZug` ist so lange falsch).

| Spielform | Punkte | Ende |
|---|---|---|
| **Die 8, die lacht** | Einer spielt immer cross, der andere immer longline (Zuspiel eingeschlossen); Rollentausch nach je zwei Ballwechseln (`achtRolle`). Jeder Ballwechsel ein Punkt | 8 Punkte |
| **5 up 5 down** | Beide starten bei 5. Winner: +1 für den Schläger. Fehler: −1 für den, der ihn macht. Der andere Stand bleibt | 10 Punkte gewonnen, 0 Punkte verloren |
| **11er** | Jeder Ballwechsel ein Punkt, keine Vorgaben | 11 Punkte, ohne zwei Punkte Vorsprung |
| **Bestätigen** | Ein Punkt für zwei gewonnene Ballwechsel in Folge, danach von vorn | 5 Punkte |

- **Winner oder Fehler:** Kam der letzte Schlag vom Sieger, ist es ein Winner, sonst ein Fehler des Verlierers (auch ein erzwungener).
- **Richtung in der 8:** Ein Ziel in der falschen Richtung wird nicht angenommen (Hinweis, neu wählen), anders als beim Schwerpunkt
  der Übungen kostet es keinen Punkt. Trifft man den Ball weniger als 0,9 m neben der Mitte, sind beide Ecken erlaubt.
- **Kein „Noch einmal“** nach einem Ballwechsel: Er ist schon gezählt. Keine Sterne und keine Trainingspunkte.
- **Gespeichert** unter den letzten Spielen als `modus: 'coach'` mit dem Namen der Spielform im Ergebnis; kein neues Feld.

## Schwierigkeitsgrad

`logik/grad.ts`, gewählt auf der Startseite, je Benutzer gemerkt (`einst.grad`), gilt für Training, Coaching und Match.

| Grad | Zusätzlich zur Entscheidung |
|---|---|
| **Einsteiger** (Vorgabe) | nichts: Die Figur läuft und trifft von selbst. Der Ablauf ist Bit für Bit der bisherige (Test mit festem Fingerabdruck) |
| **Fortgeschritten** | **Treffen:** Nach der Entscheidung im Treffmoment tippen (Platz, Kreis „Treffen“ oder Leertaste) |
| **Profi** | Treffen und **Loslaufen:** nach dem Schlag des Gegners die eigene Hälfte auf der Seite des Balls antippen (Pfeiltasten) |

Beides sind ausdrückliche Eingaben in den Motor; ohne sie rechnet er unverändert. Die Spiele der Club-Tour (`tour/duell.ts`,
Server) setzen sie nie.

**Treffen** (`treffGuete(delta)` → `ausfuehren(…, treffen)`; `delta` = Sekunden zu früh oder zu spät):

| Abstand zum Treffmoment | Stufe | Tempo | Streuung | Länge |
|---|---|---|---|---|
| bis 0,08 s | perfekt | × 1,08 | × 0,8 | × 1 |
| bis 0,18 s | gut | × 1 | × 1 | × 1 (genau der Schlag von selbst) |
| bis 0,45 s | zu früh / zu spät | × 0,9 bis × 0,7 | × 1,3 bis × 1,9 | × 0,94 bis × 0,8 (gleitend, nicht beim Stopp) |
| darüber oder gar nicht | Rahmen | Ball ins Netz, Punktende „Nicht getroffen“ (erster Aufschlag: zweiter Aufschlag) | | |

Fair auf dem Handy: Die Entscheidung fällt wie bisher vorher (das Spiel hält dafür an). Danach bleiben mindestens 0,75 s bis
zum Treffmoment – ist der Ball schon näher, läuft das Spiel so lange langsamer (`TIMING_VORLAUF`). Im Treffmoment wartet der
Ball bis zu 0,45 s auf ein spätes Tippen. Gemessen wird in Spielzeit je Bild (höchstens 50 ms je Bild): Ein langsames Gerät
verengt das Fenster nicht. Die Hilfe ist sichtbar, nicht hörbar: ein Ring schrumpft auf den Kreis „Treffen“, der im Fenster
die Farbe wechselt; mit `prefers-reduced-motion` zählen stattdessen vier Punkte in Schritten herunter. Das Urteil des Coachs
hängt nicht vom Treffen ab.

Kleine Bildschirme (bis 700 px): Über dem Platz liegt nichts mehr (Rückmeldungen vom 25. und 26.12.2026: Coach-Karte und
Hinweise versperrten die Sicht). Aufbau in Streifen: oben (108 px) Spielstand neben den Knöpfen und die Ampel des Coachs
(`Platz.tsx`, Zustand `mehr`; Antippen klappt den Text auf), unten (128 px) Empfehlungen (`.tco-tennis__tipps`) oder
Rückmeldung und die Schlagwahl; der Treffen-Knopf steht rechts neben dem Platz. `logik/hochkant.ts` (`hochSicht`) rechnet für
das Hochformat Neigung und Blickwinkel der Kamera so aus, dass der Platz genau den freien Streifen füllt und in der Breite
passt; die Pixelhöhen `HOCH_OBEN`/`HOCH_UNTEN` müssen zu `tennis.css` passen (Test in `tco_tennis.test.ts`). Beim Spielen
rollt `Tennis.tsx` die Fläche unter den stehenden Seitenkopf (`unterKopfRollen`) und nimmt die Resthöhe des Bildschirms;
`Tour.tsx` lässt so lange Untertitel und Stadion-Schalter weg (`onAufPlatz`). Der Vollbild-Knopf entfällt auf dem Handy.

**Loslaufen** (`Punkt.laufen(seite)` → `laufGuete(start, zeit, weg, druck, werte)`): Schlägt der Gegner, bleibt die eigene
Figur auf ihrem Weg, bis der Spieler startet. Kommt der Ball mehr als 1 m neben die Figur, muss die Seite stimmen (sonst
„Andere Seite!“, kein Start). Die ersten 0,25 s zählen nicht. Wer danach nicht später startet als die Figur von selbst (ihre
Reaktionszeit, 0,2 bis 0,3 s), trifft unverändert; früher: bis 0,1 weniger Bedrängnis. Jede Verspätung von 4 % der Flugzeit
kostet 0,1 Bedrängnis (`Kontakt.druck`) – damit rechnen Streuung, Tempo, Ampel und die Empfehlung des Coachs von selbst. Reicht
die Zeit nicht mehr für den Weg (abzüglich 0,6 m Reichweite) oder startet der Spieler gar nicht, ist der Ball vorbei. Bei
Flugzeiten unter 1 s (Volley, Reflex) und beim Return läuft die Figur von selbst. Solange nicht gestartet ist, hält das Spiel
nicht für die Entscheidung an. „Eigene Hälfte antippen = Stellung nach dem eigenen Schlag“ bleibt.

**Sterne und Trainingspunkte** gelten auf jedem Grad nach denselben Regeln (Taktik-Wert der Entscheidungen; der Server prüft
wie bisher). Einen Bonus gibt es nicht: Das Treffen kostet auf den höheren Graden Punkte im Ballwechsel, aber nie Taktik-Wert.
Gemerkt wird je Übung der höchste Grad, auf dem sie mit mindestens zwei Sternen gelang (`uebungen.<id>.grad`, Anzeige
„geschafft als Profi“).

## Anleitung

`anleitung.ts` (Texte, Schritte, Zuspiele), `Anleitung.tsx` (Textseiten, Regeltabelle), `Platz` mit `lektion`. Startet beim
ersten Besuch des Trainings von selbst (`tutorial` im Stand fehlt oder ist `false`) und jederzeit über „Anleitung“. Zwölf
Schritte, jeder überspringbar: Willkommen – Schlag und Ziel – Was der Coach dir sagt – Ans Netz – Wo du stehst – Übungen und
Schwerpunkt (Cross) – Drei Schwierigkeitsgrade – Selbst treffen – Selbst loslaufen – Die Club-Tour in Kürze – So wird dein
Spieler stärker – Los geht es. Schritte auf dem Platz sind erfüllt mit dem ersten passenden Zug (`Lektion.ziel`); danach hält
das Spiel an. „Fertig“, „Überspringen“ und „Anleitung beenden“ setzen `tutorial: true`. Die beiden Seiten zur Club-Tour stehen
auch im Dialog „So funktioniert die Club-Tour“ (`tour/Hilfe.tsx`, Hilfe-Knopf im Kopf der Club-Tour).

## Aufbau

Alles unter `modules/tco/web/tennis/`. Die Logik kennt weder Browser noch Bildschirm und wird in
`server/test/tco_tennis.test.ts` geprüft.

| Datei | Inhalt |
|---|---|
| `logik/platz.ts` | Maße, Beläge, reproduzierbarer Zufall |
| `logik/flug.ts` | Ballflug mit Schwerkraft, Drall und Luftwiderstand (geschlossen gelöst), Absprung je Belag |
| `logik/spieler.ts` | Profil (LK, Hand, Stärken −2 bis +2, Stil), Lauftempo, die sieben Gegner |
| `logik/taktik.ts` | **Taktikbewertung**: Streuung und Chance „im Feld“ je Schlag, wo der Gegner den Ball erreicht (`abfangen`), seine beste Antwort gegen die eigene Stellung, daraus die Chance auf den Punkt (`bewerten`). Dieselbe Rechnung steuert den Computergegner (`gegnerWahl`; der Coach eicht sie mit `coachWert`) und würfelt den Schlag aus (`ausfuehren`) |
| `logik/coach.ts` | Ampel, Zielzonen, Empfehlungen mit Begründung (`analysieren`), Urteil über die eigene Wahl (`urteilen`), Auswertung (`bilanz`) |
| `logik/ablauf.ts` | ein Punkt in Echtzeit: wer wann schlägt, Laufwege, Aufsprung, Fehler, Punktende |
| `logik/zaehlen.ts` | Zählweise |
| `logik/uebungen.ts` | die Übungen (Zuspiel, Merksatz, Zahl der bewerteten Entscheidungen) und ihre Schwerpunkte |
| `logik/spielformen.ts` | Spielformen: Regeln, Zählweise, Zuspiel, Richtungsregel der 8 |
| `logik/grad.ts` | Schwierigkeitsgrade: Güte des Treffens und des Loslaufens |
| `anleitung.ts`, `Anleitung.tsx` | Anleitung und Kurzerklärung der Club-Tour |
| `logik/spiel.ts` | Match, Coaching oder Training über mehrere Punkte |
| `szene/` | 3D-Ansicht mit three.js: Platz und Umgebung (`welt.ts`), Spielfigur aus Modelldateien mit aufgenommenen Bewegungen und errechneten Schlägen (`figur.ts`, Lader `figurLader.ts`; einfache errechnete Figur `figurEinfach.ts` für Ballkinder, Linienrichter und als Ersatz, solange oder falls das Modell nicht lädt), Kamera, Ball, Zielzonen (`szene.ts`) |
| `Platz.tsx`, `Tennis.tsx` | Spielfeld mit Bedienung und Anzeigen, Startseite mit Profil und Auswertung. `Tennis` hat die Eigenschaften `eingebettet` (Reiter der Club-Tour: Baustein `Eingebettet` des Seitenrahmens – Untertitel und Ton stehen in einer Kopfzeile, ein laufendes Spiel nutzt die Resthöhe), `onTrainingspunkt` (die Club-Tour lädt danach ihren Stand neu), `tourSpieler` (die eigene Figur; ersetzt eingebettet das gespeicherte Profil), `kopf` (Inhalt über der Startseite: Hinweis „Spieler anlegen“ oder Spruch des Coachs) und `wocheHoechstens` (Wochengrenze der Trainingspunkte). `Platz` bekommt mit `aussehen` das Aussehen der eigenen Figur. Knopf und Dialog „Mein Profil“ gibt es nur noch ohne `eingebettet` |
| `ton.ts`, `tonRegeln.ts` | Geräusche: Schlag und Aufsprung als kurze Aufnahmen, Netz, Punkt und Auswahl im Browser erzeugt (siehe „Geräusche“) |

**Nichts wird von außen geladen:** Oberflächen des Platzes werden beim Start gezeichnet, die Figuren kommen als Modelldateien vom Portal selbst (`web/public/tennis/figuren/`, zusammen rund 5 MB, erste Figur rund 1,4 MB; erzeugt mit `scripts/tennis-figuren/`, MakeHuman-Daten unter CC0, Lizenz liegt bei), die Aufnahmen für Schlag und Aufsprung ebenso (`web/public/tennis/ton/`, 11 Dateien, zusammen rund 120 kB, CC0), die übrigen Geräusche entstehen im Browser. Die Content-Security-Policy bleibt unverändert. three.js (Entwicklungsabhängigkeit, wird
mitgebaut) steckt nur im nachgeladenen Stück der App, nicht im Startpaket.


### Geräusche

| Geräusch | Woher |
|---|---|
| Schlag | Aufnahmen vom Tennisplatz: `schlag-1.wav` bis `schlag-4.wav` |
| Aufsprung | Aufnahmen vom Tennisplatz: `aufsprung-1.wav` bis `aufsprung-4.wav`, für alle Beläge; je Belag anders abgespielt |
| Netz, Punkt gewonnen oder verloren, Auswahl | im Browser erzeugt (WebAudio) |

- **Stand der Aufnahmen (25.12.2026):** echte Aufnahmen vom Tennisplatz von Freesound, alle CC0 1.0: vier Schläge (jacklilley, kletton97) und vier Aufsprünge (drivr3joe). Alle Beläge nutzen dieselben Aufsprünge, den Unterschied macht `aufsprungKlang` (Sand tiefer und gedämpft). Quelle, Urheber und Ausschnitt je Datei: `web/public/tennis/ton/LIZENZ.txt`.
- **Ersetzen:** bessere Aufnahme unter demselben Namen ablegen und `LIZENZ.txt` ergänzen; weitere Aufnahmen in `TON_DATEIEN` (`tonRegeln.ts`) eintragen, sie wechseln sich ab. Nur CC0 oder gemeinfrei (CC BY nur mit genauer Nennung), kurz, Mono, Einsatz gleich am Anfang, unter 100 kB. WAV liest jeder Browser und hat keine Stille am Anfang; MP3 und M4A gehen auch, Ogg nicht verlässlich (Safari auf dem iPhone).
- **Laden:** Die Dateien werden beim Betreten des Platzes geholt und gelesen (`Ton.vorladen`, nur bei eingeschaltetem Ton; ohne `vorladen` beim ersten Geräusch). Die Tonausgabe entsteht erst beim ersten Geräusch, weil der Browser Ton erst nach einer Eingabe erlaubt. Tonausgabe und Aufnahmen teilen sich alle Plätze.
- **Abwechslung** (`tonRegeln.ts`, `Ton.probe`): Aufnahmen wechseln sich ab, Tempo ±5 %, Lautstärke ±10 %. Der Schlag wird mit der Abfluggeschwindigkeit lauter und heller; Aufschlag und Druckschlag lauter, Slice und Stopp leiser und gedämpft, Volley kürzer und heller, Rahmentreffer tief und dumpf. Der Aufsprung richtet sich nach dem Belag (`Ton.belag`): Sand gedämpft, Halle und Hartplatz hell und kurz.
- **Ersatz:** Fehlt eine Datei oder lässt sie sich nicht lesen, erzeugt der Browser Schlag und Aufsprung wie früher. Das wird einmal gemeldet (`fehlerMelden`).
- **Zuschauen in der Club-Tour** (`tour/Zuschauen.tsx`) nutzt dieselbe Klasse, übergibt aber noch keine Schlagart und keinen Belag (Aufsprung klingt dort wie auf Sand).
- Der Test „Ton“ in `server/test/tco_tennis.test.ts` prüft Dateien, Lizenzeintrag und die Regeln.

## Server

`GET` und `PUT /api/m/tco/tennis` (`modules/tco/server/tennis/routes.ts`, Recht `tco.tour:edit`): ein Dokument je Benutzer in `tco.tennis_stand`
(Migration 265) mit Profil, eigenem Gegner, Einstellungen (darin `grad`: `einsteiger`, `fortgeschritten`, `profi`),
Übungsständen (je Übung wahlweise `grad` 0 bis 2), den letzten 30 Spielen und `tutorial` (Anleitung gesehen). Die neuen Felder
sind im Schema freiwillig: Ältere Stände bleiben gültig, eine Migration gibt es nicht. Das Profil darin wird im
Reiter „Training“ nicht mehr benutzt (die Figur kommt vom Tour-Spieler); das Feld bleibt im Dokument, alte Stände bleiben gültig. Geprüft mit zod, höchstens
40 kB, ohne Änderungsbeleg (Spielstände, keine Vereinsdaten). Keine neue Schnittstelle nach außen, kein neuer Dienst.

## Grenzen

- Der Coach rechnet mit einem Modell: Streuung, Lauftempo und Fehlerquoten sind aus der LK geschätzt, nicht gemessen.
- Einzel, kein Doppel. Kein Spiel zweier Menschen gegeneinander.
- Auf „Einsteiger“ trifft die Figur immer. Das Treffen der höheren Grade ist ein Geschicklichkeitsteil am Bildschirm, kein Techniktraining.
- Beim Loslaufen zählt der Zeitpunkt und die Seite, nicht die genaue Stelle.
- Der Schwerpunkt prüft die gewählte Lösung, nicht den tatsächlichen Aufsprung.
