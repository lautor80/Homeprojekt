# Club-Tour

App **Mein Bereich → Club-Tour** (`/tco/tour`, Recht `tco.tour:edit`, Pflege `tco.tour:pflege`). Eine Saison mit **einem K.-o.-Turnier
pro Woche**: Jedes Mitglied hat genau einen Tour-Spieler (Spielerin oder Spieler), meldet sich je Woche an und legt den Matchplan fest. Die Spiele
steuert niemand selbst – der **Server rechnet** sie am Abend, der **Browser spielt sie in 3D nach**. So muss niemand am
Rechner sitzen, wenn das Spiel stattfindet.

**Eine App mit dem Tennissimulator:** Der Simulator (Training, Coaching, Match – [tennissimulator.md](tennissimulator.md)) ist
der Reiter **Training**, gleich nach „Mein Spieler“. Reihenfolge der Reiter: Mein Spieler, Training, Skills, Turniere,
Rangliste, Pflege. Die Umkleide (Name, Aussehen, Outfit) öffnet sich im Reiter „Mein Spieler“ über einen Knopf in der Spielerkarte. „Training“ ist auch ohne eigenen Tour-Spieler und ohne zugeordnetes Mitglied nutzbar. Es gibt nur
noch **ein Recht**: `tco.tour:edit` gilt auch für die Routen des Simulators (`/api/m/tco/tennis`); `tco.tennis:edit` hat die
Migration `268_tour_eine_app.sql` in `tco.tour:edit` überführt. Die frühere Adresse `/tco/tennis` öffnet die Club-Tour im
Reiter „Training“. Nach einer Übung mit Trainingspunkt lädt die Club-Tour ihren Stand neu (Trainingspunkte in der Kopfzeile).

Die Rechte sind **nicht in der Rolle Mitglied**: Zuerst sieht nur der Administrator die App, die Rechte stehen
bewusst in keiner Rolle. Freigabe für alle: Administration → Benutzer und Rollen → Rolle „Mitglied“ →
Recht *Club-Tour spielen* einschalten.

## Fachlich

| Thema | Regel |
|---|---|
| Tour-Spieler | genau **einer je Mitglied**, fest am Mitglied des Benutzers (`tco.mitglied_benutzer`). Benutzer ohne zugeordnetes Mitglied können zusehen, aber nicht mitspielen. Der Name ist frei wählbar: 3–24 Zeichen, eindeutig ohne Groß/Klein, nicht der Name eines Computergegners, Sperrliste. |
| Spielerin oder Spieler | `Aussehen.geschlecht` (`'frau'` oder `'mann'`): Pflicht beim Anlegen (Schritt Identität, keine Vorauswahl), änderbar in der Umkleide. Fehlt das Feld (Spieler von vor der Auswahl), gilt `'mann'`. Es bestimmt nur Figur und Wörter („Rechtshänderin“, „Meine Spielerin“, „Draufgängerin“ – `tour/geschlecht.ts`), nicht die Spielstärke. `Aussehen.unterteil` (`'rock'` oder `'hose'`): Rock (Skort) statt Shorts bei `vereinsshirt`, `training`, `polo`, `meister`; technisch für beide erlaubt, angeboten nur der Spielerin (ohne Angabe: Spielerin Rock, Spieler Hose). Frisuren für alle: `kurz`, `locken`, `zopf`, `pferdeschwanz`, `lang`, `bob`, `dutt`, `stirnband`, `glatze`. |
| Computergegner beim Zuschauen | bekommen ein Aussehen fest aus dem Namen (`cpuAussehen` in `tour/regeln.ts`, eigene Prüfsumme – der Zufall des Spielmotors bleibt unberührt): weibliche Vornamen (`CPU_FRAUEN`, 15 der 32) spielen als Spielerin. `GET /tour/spiel/:id` liefert es in `aussehen`. |
| Anlegen | 17 Werte in drei Gruppen (Technik, Körper, Kopf), jeder ab 8. Zum Start gibt es 40 Punkte; eine Stufe kostet 1 (bis 11), 2 (12–15) oder 3 (ab 16). Was übrig bleibt, sind freie Trainingspunkte. Höchstens drei Züge, keine Skills. Später ändert der Spieler nur noch **Name und Aussehen**. |
| Steigern, Skills | mit Trainingspunkten: Wert um eine Stufe (Preis wie oben, höchstens 20) oder ein Knoten des Skill-Baums (sechs Äste, Knoten nur nach einem Vorgänger). |
| Trainingspunkte | Übung im Reiter „Training“ (Tennissimulator) mit mindestens 2 Sternen = 1 Punkt (Zug „Trainingsfleißig“ oder Coach Bodo Ballgefühl: ab 1 Stern); je Übung höchstens einer pro Tag, **höchstens 6 je Woche** (mit Coach Tessa Treffpunkt 7). Zug „Ehrgeizig“: der letzte Punkt der Woche zählt doppelt. Dazu echtes Tennis (unten). |
| Turnier der Woche | Kategorie (250, 500, 1000, 2000) und Name stehen im festen Kalender (`turnierDerWoche`). Die Namen lehnen sich an die ATP-Tour an, mit Orten aus der Gegend (keine echten Turnier- oder Markennamen). Ein schon angelegtes Turnier behält seinen Namen. **Anmeldung bis Montag 20:00** (Europe/Berlin). |
| Auslosung | Feld 8, 16 oder 32 (höchstens 32 Meldungen). Freie Plätze füllen **Computergegner** – jede Woche andere, je Kategorie stärker. Gesetzt wird das beste Viertel der Rangliste (nur wer Punkte hat), der Rest wird zugelost. Auch ohne Meldung findet das Turnier statt (acht Computergegner), damit die Rangliste lebt. |
| Runden | abends 20:00: Feld 8 Donnerstag, Samstag, Sonntag; Feld 16 Dienstag, Donnerstag, Samstag, Sonntag; Feld 32 Dienstag bis Donnerstag, Samstag, Sonntag. Das Finale ist immer am Sonntag. |
| Matchplan | einer von elf, bei der Anmeldung gewählt und vor jedem eigenen Spiel bis zum Beginn änderbar: auf „Mein Spieler“ in der Karte „Dein nächstes Spiel“, mit Tipp gegen diesen Gegner. Im Turnier gilt er bis zur nächsten Änderung, bei einem Forderungsspiel nur für dieses Spiel. Wie viel er bringt, hängt vom Gegner ab (Abschnitt „Matchpläne“). |
| Spiel | Hartplatz, zwei Gewinnsätze mit Match-Tiebreak. Ab dem Termin gilt das Spiel **30 Minuten als „läuft“** (live wird in doppeltem Tempo nachgespielt): Wer es öffnet, sieht es nachgespielt; Ergebnis, Sieger und der Platz in der nächsten Runde stehen im Tableau, in Bilanz und Rangliste erst danach. |
| Kraft und Form | jede Runde kostet Kraft (Länge des Spiels, Ausdauer), jeder Tag bringt Kraft zurück (Erholung); ein Sieg hebt die Form, eine Niederlage senkt sie. Beides fließt in das Profil ein, mit dem gerechnet wird. |
| Punkte | nach ATP-Muster je Kategorie (`PUNKTE`): Wer in der ersten Runde verliert, bekommt 0 Punkte, das Turnier zählt trotzdem. |
| Rangliste | Summe der **besten 18 Ergebnisse der letzten 52 Wochen**, mit Platz der Vorwoche. Computergegner stehen mit drin (Mitglied „CPU“). Einen Platz hat, wer in dieser Zeit mindestens ein Turnier gespielt hat. |
| Gegnerprofil | Stärke in Sternen, Achsen, Stärken und Schwächen, Rang, Bilanz und letzte Turnierspiele jedes Teilnehmers, dazu der Vergleich mit dem eigenen Spieler (Abschnitt „Gegnerprofil“). Matchplan, Kraft und Form bleiben geheim. |
| Taktikwechsel | während das eigene Spiel „läuft“, darf der Spieler **bis zu 3-mal** (mit Coach Viktor Variante 4-mal) den Matchplan wechseln. Der Wechsel gilt ab dem nächsten Spiel (Game) nach der Stelle, an der die Live-Übertragung gerade ist; diese Stelle bestimmt der Server. Das Spiel wird neu gerechnet – bis zur Wechselstelle verläuft es wie zuvor. Nicht mehr möglich, wenn das Match an der Live-Stelle zu Ende oder im letzten Spiel ist. Der Matchplan der Meldung (für die nächsten Runden) bleibt, wie er ist. |
| Motor-Version | beim Einfrieren wird `MOTOR_VERSION` gespeichert. Ein Spiel mit anderer (oder ohne) Version wird nicht nachgespielt, sondern zeigt nur das gespeicherte Ergebnis. Version 3 (Dezember 2026): ausgeglichene Matchpläne. |
| Echtes Tennis | bringt Trainingspunkte und Form – siehe „Echtes Tennis“. Die echte LK ist **nicht** die Grundstärke des Tour-Spielers. |
| Coach | einer von zehn (Abschnitt „Coaches“): Steigern in seinem Spezialgebiet kostet 1 Punkt weniger (mindestens 1), dazu eine kleine Nebenwirkung. Drei sind von Anfang an frei, sieben schalten Erfolge frei. Wechsel frühestens nach 28 Tagen. Ohne Wahl kein Rabatt. |
| Ein Profil | Die Figur im Reiter „Training“ ist der Tour-Spieler (Abschnitt „Ein Profil“); ein zweites Profil gibt es nicht. |
| Vereinskollektion | 26 Outfits, 4 Kopfbedeckungen und die lange Hose nach dem Vorbild des Fanshops; zwei Shirts sind frei, alles andere schalten Erfolge frei (Abschnitt „Vereinskollektion und Sammelstücke“). Es zählt nur, was im Tableau schon sichtbar ist. Der Server lehnt ein gesperrtes Stück ab; ein schon getragenes darf bleiben. |
| Sammelstücke | je Turniersieg eine Tasse – nur so zu bekommen. Abgeleitet aus den gewerteten Siegen, nichts wird eigens gespeichert. |
| Forderungsspiel | Spiel außer der Reihe gegen den Tour-Spieler eines anderen Mitglieds (Abschnitt „Forderungsspiele“): wird wie ein Turnierspiel gerechnet, zählt für Kraft, Form und Trainingspunkte, **nie für die Rangliste**. Höchstens 2 gewertete je Spieler und Woche, gegen denselben Gegner eines je Woche. |
| Pflege | der Vorstand kann den Namen eines Tour-Spielers ändern (unpassende Namen), den Aushang mit dem QR-Code drucken und eine Forderung absagen, solange ihr Spiel nicht begonnen hat. |

### Coaches

`COACHES` in `regeln.ts`; gespeichert wird die Kennung in `tour_spieler.trainer` (API-Feld `trainer`). Jeder Coach macht sein
Spezialgebiet beim Steigern 1 Punkt billiger (mindestens 1) und hat genau eine Nebenwirkung, die eine vorhandene Regel nutzt.
Die Kennungen `technik`, `koerper`, `kopf` sind die drei Trainer der ersten Fassung – wer einen gewählt hatte, behält ihn.

| Kennung | Coach | Spezialgebiet (1 Punkt billiger) | Wirkung (`CoachEffekt`) | frei durch |
|---|---|---|---|---|
| `technik` | Tessa Treffpunkt, Techniktrainerin | Gruppe Technik (8 Werte) | `trainingWoche`: 7 statt 6 Trainingspunkte je Woche aus Übungen | von Anfang an |
| `koerper` | Kuno Kondition, Fitnesstrainer | Gruppe Körper (4 Werte) | `erholung`: Kraft je Tag × 1,15 | von Anfang an |
| `kopf` | Mira Matchball, Mentaltrainerin | Gruppe Kopf (5 Werte) | `formNiederlage`: Niederlage kostet Form 1 statt 1,5 | von Anfang an |
| `aufschlag` | Arno Ass, Aufschlag-Coach | Aufschlag, Return, Topspin, Nerven | `nervenstark`: Zusatz im Match-Tiebreak wie der Charakterzug (nicht doppelt) | 1 Sieg |
| `taktik` | Viktor Variante, Taktik-Coach | Taktik, Übersicht, Slice, Stopp | `wechsel`: 4 statt 3 Matchplan-Wechsel im laufenden Spiel | 3 Turniere |
| `athletik` | Jule Laufweg, Athletik-Coach | Tempo, Beinarbeit, Ausdauer, Return | `kraftKosten`: Kraft je Spiel × 0,9 | 5 Siege |
| `gefuehl` | Bodo Ballgefühl, Übungsleiter | Volley, Stopp, Slice, Konzentration | `trainingStern`: Übungen zählen ab 1 Stern wie der Zug „Trainingsfleißig“ (nicht doppelt) | 8 Turniere |
| `kampf` | Rudi Rückstand, Wettkampf-Coach | Kampfgeist, Ausdauer, Rückhand, Return | `kaempfer`: Zusatz bei Satzrückstand wie der Charakterzug (nicht doppelt) | 1 Halbfinale |
| `titel` | Hedi Henkelpott, Turnier-Coach | Vorhand, Aufschlag, Nerven, Konzentration | `formSieg`: Sieg hebt die Form um 2,5 statt 2 | 1 Turniersieg |
| `feinschliff` | Fred Feinschliff, Spezial-Coach | Vorhand, Rückhand, Taktik, Volley | `spezialSkill`: Spezial-Skills kosten 3 statt 4 Punkte | Rangliste Platz 1 bis 10 |

- **Freischaltung:** `coachesFrei(CoachStand)` aus den Erfolgen (`erfolgeLesen`, nur was im Tableau sichtbar ist) und dem Platz der
  Rangliste. `GET /tour` liefert die freien Kennungen (`coaches`); `POST /tour/trainer` prüft beim Wählen noch einmal (400 mit der
  Bedingung). Wer einen Coach hat, behält ihn, auch wenn er später aus den besten 10 fällt.
- **Sperrfrist:** 28 Tage ab der Wahl (`TRAINER_SPERRE_TAGE`). Beim Wechsel wird die Kraft bis heute fortgeschrieben, damit die
  vergangenen Tage noch mit dem alten Coach zählen.
- **Wo die Wirkungen greifen:** `preis` mit `coachRabatt` (`steigern`), `skillPreis` (`skillFreischalten`), `trainingSterne` und
  `trainingWoche` (`trainingMelden`, `GET /tour`), `kraftProTag` (`kraftAm`), `kraftKosten` und `formNach` (`abschliessen`),
  `profil()` beim Einfrieren (`nervenstark`, `kaempfer`, `wechselPlus` – der vierte Wechsel steht damit im eingefrorenen Profil,
  `wechselMax`). Eine Kennung, die das Programm nicht kennt, wirkt wie kein Coach.
- **Sprüche:** je Coach zwei bis drei (`tipps`); `coachTipp` zeigt je Tag einen – auf „Mein Spieler“ und über der Startseite des Trainings.
- **Balance:** Die drei Start-Coaches haben das breiteste Spezialgebiet, die freigeschalteten ein schmales (vier Werte) und dafür
  eine Wirkung im Spiel oder in der Laufbahn. Keine Wirkung ändert die Grundstärke.

### Ein Profil

Die Figur wird nur an einer Stelle festgelegt: beim Anlegen und danach auf „Mein Spieler“ (Fähigkeiten, Skills, Coach) und in der
„Umkleide“ (Name, Aussehen). Der Reiter „Training“ hat kein eigenes „Mein Profil“ mehr: `Tour.tsx` gibt den Tour-Spieler an
`Tennis` (`tourSpieler`), dort wird er mit `profil(spieler)` zur Figur – Name, Hand, Rückhand, Spielstil, Stärken aus den
Fähigkeiten und Skills, ausgeruht (Kraft 100) und in normaler Form, damit Müdigkeit aus dem Turnier das Üben nicht verdirbt – und
`Platz` zeigt sein Aussehen; die Gegner sehen aus wie auf der Tour (`cpuAussehen`). Was das alte Profil einstellte, hat überall ein
Gegenstück: Name → Spielername, Schlaghand → Hand, Leistungsklasse → aus der Stärke, Stärken und Schwächen → aus den Fähigkeiten.
Die Karte „Profil“ zeigt diese Werte unter „Deine Figur im Training“. Ohne Tour-Spieler übt man mit einer Standardfigur (LK 15,
Allrounder) und sieht den Hinweis mit dem Knopf „Spieler anlegen“. Das gespeicherte Profil in `tco.tennis_stand` bleibt liegen
und gilt nur noch, wenn `Tennis` ohne `eingebettet` läuft (dafür gibt es keinen Menüpunkt mehr).

## Aufbau

| Datei | Inhalt |
|---|---|
| `modules/tco/web/tennis/tour/regeln.ts` | Spielregeln ohne Datenbank, gleich im Browser und auf dem Server: Werte, Preise, Skill-Baum, Kalender, Feldgröße, Setzordnung, Punkte, Computergegner, Kraft und Form, Coaches (`COACHES`, Freischaltung, Wirkungen), `profil()` |
| `modules/tco/web/tennis/tour/kollektion.ts` | Vereinskollektion und Sammelstücke ohne Datenbank, gleich im Browser und auf dem Server: Artikel (`KOLLEKTION`), Kopfbedeckungen (`KOPF`), lange Hose (`SWEATPANTS`), Bedingungen mit Text und Fortschritt, `gesperrt()`, Tassen (`tasseFuer`) |
| `modules/tco/web/tennis/tour/KollektionWahl.tsx` | Auswahl der Kollektion in der Umkleide (Gruppen, Bild, Sperre, Fortschritt, Anprobe) und das Regal der Sammelstücke |
| `modules/tco/web/tennis/szene/druck.ts` | zeichnet die Drucke der Outfits auf eine Zeichenfläche (Vereinslogo aus `web/public/tennis/vereinslogo.png`, sonst Schrift und Formen) |
| `modules/tco/web/tennis/tour/geschlecht.ts` | Wörter für Spielerin und Spieler an einer Stelle: `istFrau`, `spielerWort`, `meinSpieler`, `handName`, `stilName` |
| `modules/tco/web/tennis/szene/figur.ts` | 3D-Figur: `farbenAus(Aussehen)`; lädt über `figurLader.ts` ein Modell je Spielerin oder Spieler (Körper, Oberteil, Unterteil, Frisur als eigene Dateien unter `web/public/tennis/figuren/`), Hautton, Haar- und Outfitfarben werden beim Laden eingefärbt; Laufen, Stehen und Jubeln stammen aus Bewegungsaufnahmen, die Schläge werden auf dem Skelett errechnet. Dateien neu erzeugen: `scripts/tennis-figuren/README.md` |
| `modules/tco/web/tennis/tour/duell.ts` | ein Spiel zweier Profile: `ausspielen(DuellOpt)` – das Ergebnis hängt nur von den Eingaben ab |
| `modules/tco/server/tour/melden.ts` | Push „Dein nächster Gegner steht fest“ und „Forderung angenommen“ |
| `modules/tco/web/tennis/tour/plan.ts` | wie gut ein Matchplan zum Gegner passt (`planPassung`, `planBonus`) und der Tipp daraus (`planTipp`) |
| `modules/tco/server/tour/regeln.ts` | Rechte, Berliner Uhr (Meldeschluss, Termine, Woche), Prüfung von Tour-Spieler und Name |
| `modules/tco/server/tour/spieler.ts` | anlegen, Name/Aussehen, steigern (mit Coach-Rabatt), Skill, Trainingspunkte, Coach wählen (`trainerWaehlen`, `coachStand`), Erfolge, freie Outfits und Kopfbedeckungen (Prüfung beim Speichern), Tassen (`tassenLesen`) |
| `modules/tco/server/tour/ablauf.ts` | Turniere anlegen, Kraft erholen, auslosen, Spiele einfrieren und rechnen, Sieger weitertragen, Punkte; Taktikwechsel (`planWechseln`); `lauf()` und `anstossen()` |
| `modules/tco/server/tour/echt.ts` | echtes Tennis: Quellen lesen, zuordnen, gutschreiben (`echtesTennis`), Liste für „Mein Spieler“ (`echtLesen`) |
| `modules/tco/server/tour/halle.ts` | QR-Code in der Halle: Code, Aushang, offene Hallenzeiten, Bestätigung |
| `modules/tco/web/tennis/tour/HalleScan.tsx`, `HalleAushang.tsx` | Seite nach dem Scannen und Foto-Knopf; Karte „QR-Code für die Halle“ im Reiter Pflege (Vorschau, PDF öffnen, neuer Code) |
| `modules/tco/server/tour/rangliste.ts` | Rangliste und Platz der Vorwoche, Zahl der Tassen (Turniersiege insgesamt) |
| `modules/tco/server/tour/sicht.ts` | was die Oberfläche sieht: `TurnierKurz`, `SpielKurz`, Spiel zum Zuschauen (mit der 30-Minuten-Regel) |
| `modules/tco/server/tour/profil.ts` | Gegnerprofil und direkter Vergleich (`profilLesen`) |
| `modules/tco/server/tour/routes.ts` | API |
| `server/test/tco_tour.test.ts` | Tests: Regeln, Rechte, Spieler, Training, Anmeldung, Auslosung, ganze Turnierwoche mit vorgestellter Uhr, Rangliste, Pflege, Anstoß, Job, Spielerin (Geschlecht, Rock oder Hose, alte Spieler bleiben gültig, Aussehen der Computergegner), eine App (Migration 268: Rollen, API-Schlüssel, Favoriten, Funktionsschalter) |
| `server/test/tco_tour_kollektion.test.ts` | Tests ohne Datenbank: Umfang und Leiter der Kollektion, Texte und Fortschritt, alte Aussehen bleiben gültig, Tassen je Turniersieg |
| `server/test/tco_tour_teil2.test.ts` | Tests: Outfits, Kopfbedeckung, lange Hose und Tassen über die API, Trainer, Taktikwechsel (nichts doppelt gebucht, Folgerunde mit dem neuen Sieger), Motor-Version, echtes Tennis |
| `server/test/tco_tour_halle.test.ts` | Tests: QR-Code in der Halle (Zeitfenster, Arten, Grenze 8, einmal am Tag, Deckel, nicht doppelt, neuer Code, Foto) |
| `server/test/tco_tour_coaches.test.ts` | Tests: zehn Coaches, jede Wirkung in den Regeln, im Spielmotor und auf dem Server, Freischaltung, Sperrfrist, Migration 269; die Figur im Training aus dem Tour-Spieler |

## Datenmodell

Migrationen `266_tour.sql`, `267_tour_teil2.sql`, `268_tour_eine_app.sql` (nur Rechte, keine Tabellen) `271_tour_forderung.sql`, `282_tour_plaene.sql` (Prüfregel der Matchpläne), `290_tour_gegner_push.sql` und `291_tour_halle_qr.sql`, Schema `tco`. Der Stand des Simulators liegt in `tco.tennis_stand` (Migration 265). In der Tabellenansicht: Mein Bereich → Club-Tour.

| Tabelle | Inhalt |
|---|---|
| `tour_spieler` | `adrnr` (eindeutig, Mitglied), `name` (eindeutig über `lower(name)`), `daten` (jsonb = `TourSpieler`: Hand, Rückhand, Stil, Züge, Aussehen, Werte, Skills), `kraft` 0–100, `form` −10 bis +10, `punkte_frei`, `kraft_stand` (bis zu diesem Tag ist die Erholung eingerechnet), `trainer` und `trainer_seit` (Tag der Wahl), `echt_stand` (bis zu diesem Tag wurde echtes Tennis geprüft), `echt_lk` (zuletzt gesehene LK, nur Vergleichswert) |
| `tour_turniere` | `woche` (Montag, eindeutig), `kategorie`, `name`, `status` (`anmeldung`, `laeuft`, `fertig`), `feld`, `runden`, `ende` (ab dann ist das Finale im Tableau sichtbar) |
| `tour_meldungen` | Turnier, Spieler, `plan` (Matchplan) |
| `tour_spiele` | Turnier **oder** Forderung (`turnier_id` oder `forderung_id`, genau eines), `runde` (0 = erste), `pos`; je Seite `*_spieler` **oder** `*_cpu` (Profil), dazu `*_name` und `*_gesetzt`; `termin`, `saat`, `duell` (eingefrorene Eingaben samt `version` und `wechsel`), `ergebnis`, `sieger`, `status` (`offen`, `laeuft`, `fertig`), `stand` (zählt jedes Neurechnen), `gebucht` (je Seite `{ kraft, form }`: was das Rechnen beim Tour-Spieler gebucht hat), `gegner_gemeldet` (Paarung per Push gemeldet) |
| `tour_punkte` | je Turnier und Teilnehmer (Spieler **oder** `cpu_name`): `punkte`, `runden_gewonnen`, `sieg`, `sichtbar_ab` |
| `tour_training` | Spieler, `tag`, `uebung`, `punkt` – eindeutig je Spieler, Tag und Übung |
| `tour_forderungen` | `von_spieler`, `an_spieler` (Tour-Spieler, nie dieselben), `plan_von`, `plan_an` (Matchplan je Seite), `status` (`offen`, `angenommen`, `gespielt`, `abgelehnt`, `zurueckgezogen`, `verfallen`, `abgesagt`), `angelegt_am`, `verfaellt_am`, `beantwortet_am`, `woche` (Montag der Woche des Annehmens, nur bei `angenommen` und `gespielt`), `punkte` (gutgeschriebene Trainingspunkte `[Fordernder, Geforderter]`). Eindeutig: je Paar eine offene Forderung und ein gewertetes Spiel je Woche. Das Spiel steht in `tour_spiele` (`forderung_id`). |
| `tour_echt` | Gutschriften aus echtem Tennis: Spieler, `art` (`buchung`, `trainer`, `sieg`, `lk`, `halle`), `quelle` (Schlüssel des Ereignisses), `tag` (Tag des Ereignisses), `text`, `punkte`, `form` – eindeutig je Spieler, Art und Quelle |
| `tour_halle_code` | eine Zeile: gültiger `code` des Aushangs, `seit`, `von` (wer ihn vergeben hat) |

Änderungsbelege gibt es nur für den Tour-Spieler selbst (Objekt `TOUR_SPIELER`: Anlage, Name, Löschung). Kraft, Form,
Trainingspunkte, Meldungen, Spiele und Punkte sind Spielstände und werden nicht protokolliert. Die Datenauskunft nennt den
Tour-Spieler (Quelle `tour_spieler`); `tour_forderungen` hängt nur am Tour-Spieler und hat keine eigene Adressnummer. Wird ein Mitglied gelöscht, verschwinden sein Tour-Spieler, seine Meldungen,
Punkte und Forderungen samt deren Spielen; in gespielten Tableaus bleibt der Name stehen, ein noch offenes Spiel gewinnt der Gegner kampflos.

## Ablauf

`lauf(jetzt)` in `ablauf.ts` führt alle fälligen Schritte aus. „Jetzt“ ist ein Parameter, jeder Schritt darf beliebig oft
laufen, und ein ausgefallener Lauf wird beim nächsten nachgeholt (auch mehrere Runden auf einmal).

1. **Turnier anlegen:** immer das der nächsten Woche (Anmeldung offen); das der laufenden Woche nur, solange der
   Meldeschluss noch nicht vorbei ist. So ist die Anmeldung eine ganze Woche offen.
2. **Kraft erholen:** je Kalendertag (Berlin) `kraftProTag`, höchstens 100.
3. **Auslosen** nach dem Meldeschluss: Feldgröße, Computergegner, Setzung nach dem Stand der Rangliste, alle Spiele aller
   Runden mit Termin und Saat anlegen; Status `laeuft`.
4. **Spiele rechnen**, sobald der Termin erreicht ist:
   - **Einfrieren:** Profile aus Spieler, Kraft, Form und Matchplan (`profil()`), dazu Saat, Belag `hart`, Format `match`
     – gespeichert in `tour_spiele.duell`. Daraus rechnet der Server, und daraus spielt der Browser nach: gleiche
     Eingaben, gleiches Spiel.
   - **Rechnen:** `ausspielen(duell)`; nach jedem Punkt gibt der Server mit `setImmediate` anderen Anfragen den Vortritt.
     Ein Spiel über zwei Sätze braucht etwa 5 bis 20 Sekunden Rechenzeit.
   - **Abschluss** in einer Transaktion: Ergebnis, Kraft und Form der beiden Tour-Spieler, Punkte des Verlierers, Sieger
     in die nächste Runde. Nach dem Finale: Punkte des Siegers, Turnier `fertig`.

   Das Spiel einer Forderung läuft durch dieselben Schritte (`forderung_id` statt `turnier_id`): Matchplan aus der
   Forderung, halbe Kraft, Form als Fleißpunkte, keine Punkte, keine nächste Runde.
5. **Forderungen** (`forderungenWerten` in `forderung.ts`): unbeantwortete verfallen lassen; ist das Ergebnis eines
   Forderungsspiels sichtbar, die Trainingspunkte gutschreiben und die Forderung auf `gespielt` setzen.
   Danach meldet `gegnerMelden` (`melden.ts`) feststehende Paarungen per Push (Abschnitt „Push zum nächsten Gegner“).
6. **Echtes Tennis** gutschreiben (`echt.ts`), je Spieler höchstens einmal am Tag. Der Schritt steht am Ende: Ein Fehler in
   einer fremden Quelle hält die Turniere nicht auf.

Läufe und Taktikwechsel im selben Prozess warten aufeinander (eine Kette). Dass ein Spiel doppelt gewertet wird, verhindert außerdem die Datenbank
(Status `fertig`, eindeutige Punkte je Turnier und Teilnehmer).

## Push zum nächsten Gegner

`melden.ts`, Art `tco:TOUR_GEGNER` (Katalog in `modules/tco/server/push.ts`), an den Benutzer des Mitglieds selbst, nur mit dem Recht `tco.tour:edit`:

- **Turnier:** nach der Auslosung (Montag 20:00) und nach jeder gewonnenen Runde: Gegner, Runde, Beginn, Turnier. Gemeldet
  wird erst, wenn beide Spiele davor im Tableau entschieden sind (30 Minuten nach dem Termin) – sonst verriete die Nachricht
  ein Ergebnis, das noch übertragen wird. Je Spiel genau einmal (`tour_spiele.gegner_gemeldet`), nicht mehr nach Spielbeginn.
- **Forderung:** Der Fordernde erfährt, dass sie angenommen ist und wann gespielt wird (`annahmeMelden`, Aufruf beim Annehmen).
- **Ausschalten:** Häkchen in der Karte „Dein nächstes Spiel“ (ohne eigenes Spiel beim nächsten Turnier) oder Benutzermenü →
  Benachrichtigungen. Beides ist dieselbe Einstellung (`core.push_abwahl`), eingeschaltet ist sie, solange niemand sie abwählt.
- Scheitert der Versand, läuft die Tour weiter. Beim Einspielen schon feststehende Paarungen meldet das Portal nicht nach.

## Taktikwechsel

`POST /tour/spiel/:id/wechsel` → `planWechseln()` in `ablauf.ts`:

1. Der Wechsel reiht sich in die Kette der Läufe ein. Ist das Spiel noch nicht gerechnet, wird es zuerst gerechnet.
2. Geprüft wird: eigenes Spiel, im 30-Minuten-Fenster, nicht kampflos, gleiche Motor-Version, noch ein Wechsel übrig
   (`WECHSEL_MAX`, gezählt in `duell.wechsel` je Seite), anderer Plan als der gerade gespielte.
3. **Live-Stelle** = (jetzt − Termin) in Sekunden × `LIVE_TEMPO` (Spielzeit). Aus `ergebnis.spielEnde` (Spielzeit am Ende
   jedes Spiels) ergibt sich das gerade laufende Spiel; der Wechsel gilt ab dem nächsten (`abSpiel`). Gibt es keines mehr,
   wird abgelehnt.
4. `{ seite, abSpiel, plan }` kommt an `duell.wechsel`, `ausspielen` rechnet neu (gleiche Saat).
5. `abschliessen(…, ersatz)` ersetzt in einer Transaktion (Zeile gesperrt, `stand` muss noch der gelesene sein): gebuchte
   Kraft und Form des ersten Rechnens zurück (`tour_spiele.gebucht`), dann neu buchen; Punkte der beiden Seiten löschen
   und neu vergeben; Platz in der nächsten Runde neu besetzen; `stand` + 1. Hat das Folgespiel schon begonnen (Status
   nicht `offen` – wegen der Termine kommt das nicht vor), wird der Wechsel abgelehnt.

Wer zuschaut, fragt mit `GET /tour/spiel/:id/stand` nach und lädt das Spiel neu, wenn sich `stand` geändert hat.

## Echtes Tennis

`echtesTennis(jetzt)` in `echt.ts`. Es zählen nur Ereignisse der **letzten 14 Tage**, frühestens **ab dem Anlagetag** des
Tour-Spielers, und nur **vergangene** Termine. Jede Gutschrift steht in `tour_echt` (eindeutig je Spieler, Art, Quelle) –
der Schritt darf beliebig oft laufen. Nur das eigene Mitglied sieht seine Gutschriften (`GET /tour` → `echt`).

| Art | Quelle | Zuordnung zum Mitglied | Gutschrift |
|---|---|---|---|
| `buchung` | `tco.bookings` (Freiplatz und Halle): Status `1` (Einzel), nicht storniert (`storno_portal` leer), Ende vorbei | Steht in `spieler` ein Name („gebucht für“), dann das Mitglied mit genau diesem Namen (nur wenn es ihn genau einmal gibt) – sonst der Bucher über `benutzer_id` → `tco.mitglied_benutzer` | 1 Trainingspunkt |
| `trainer` | `tco.tn_trainingszeit` (feste Trainingszeit der Teilnehmer je Saison und Wochentag) an Tagen, die laut Trainingsplan nicht trainingsfrei sind (`trainingsfreiLesen`) | `adrnr` | 1 Trainingspunkt |
| `sieg` | `tco.sb_berichte` (Status `eingereicht`) mit `tco.sb_spieltage.datum`: gewonnenes Einzel oder Doppel nach `matchWerten`, nicht kampflos | ID-Nr. des Spielers im Bericht = `tco.mitgliedera.id_nr` (nur wenn sie an genau einem Mitglied steht) | Form +2 (höchstens bis 10), einmal je Spiel |
| `lk` | `tco.mitglieder_lk` (jüngstes Jahr): LK kleiner als die zuletzt gesehene (`tour_spieler.echt_lk`); der erste Blick merkt sich nur den Stand | `adrnr` | 2 Trainingspunkte |

| `halle` | QR-Code in der Halle (`halle.ts`, Abschnitt „QR-Code in der Halle“), sofort beim Bestätigen | Anmeldung → `tco.mitglied_benutzer` | 1 Trainingspunkt |

`buchung`, `trainer` und `halle` zusammen **höchstens 3 je Woche** (`ECHT_WOCHE`, Montag bis Sonntag des Ereignisses), zusätzlich zu
den 6 aus Übungen. Die LK zählt nicht zum Deckel.

Weggelassen wird, was sich nicht eindeutig einem Mitglied zuordnen lässt (`ausgelassen` im Ergebnis von `echtesTennis`):
Buchungen aus EP3 ohne Benutzer (`kunde` ist dort nur der Name auf der Rechnung), „gebucht für“-Namen, die es bei den
Mitgliedern nicht genau einmal gibt, Spieler im Spielbericht ohne ID-Nr. oder mit einer ID-Nr., die an mehreren Mitgliedern
steht. Mitspieler einer Buchung kennt das Portal nicht – außer der Person, für die gebucht wurde. Abo-Termine (Status `3`) zählen hier nicht:
Der Inhaber ist nicht immer dabei. Für Abo und Mitspieler gibt es den QR-Code.

### QR-Code in der Halle

`halle.ts`. Der Aushang in der Halle trägt den Link `/tco/tour/halle?c=<Code>`. Wer ihn öffnet und **Ich habe hier gespielt** antippt, bekommt
sofort 1 Trainingspunkt (`tour_echt`, Art `halle`, Quelle `Tag|Platz|von|bis`). Entscheidung vom 01.01.2027: Es zählt, wer scannt; der
Abo-Inhaber gilt nicht von selbst als Teilnehmer.

| Thema | Regel |
|---|---|
| Zeitfenster | 15 Minuten vor Beginn bis 2 Stunden nach dem Ende einer belegten Hallenzeit (`HALLE_VOR`, `HALLE_NACH`), auch über Mitternacht. Tag und Woche der Gutschrift richten sich nach dem Spieltag |
| Was zählt | Abo, Einzelstunde, Mannschaft und festes Training (`TRAINING`, `SCHNUPPER`); nicht Sperrzeiten, Veranstaltungen und Reservierungen |
| Personen | je Abo- oder Einzelstunde bis zu 8 (`HALLE_MAX`); Training und Mannschaft ohne Grenze, weil ein Block mehrere Gruppen umfassen kann |
| Je Mitglied | einmal am Tag, im Deckel von 3 je Woche, nie doppelt für dieselbe Zeit: `scanBestaetigen` prüft gegen Buchung und Trainerstunde, `buchen` in `echt.ts` gegen `halle` |
| Gleichzeitig | Sperre je Hallenzeit (`pg_advisory_xact_lock`), dann die Zeile des Tour-Spielers |
| Code | genau einer (`tour_halle_code`), „Neuer Code“ macht den alten ungültig. Er beweist keine Teilnahme, er ist ein Hinweis |
| Datenschutz | Die Seite nennt nur Art und Uhrzeit, nie Namen anderer |
| Installierte App | Die Kamera öffnet den Browser; in der App liest `POST /tour/halle/foto` den Code aus einem Foto (`qrLesen`) |

**Aushang:** Das Blatt ist ein fertiges Bild ohne Code, gezeichnet mit `scripts/club-tour-aushang/aushang.cjs`: als WebP für die Vorschau
(`web/public/tennis/aushang/club-tour-halle.webp`) und als JPEG für das PDF (`modules/tco/server/assets/aushang-club-tour.jpg`).
`aushangPdf` in `halle.ts` legt den gültigen QR-Code darüber und liefert ein PDF (A4). Die Oberfläche öffnet es im `PdfDialog` mit Drucken,
Teilen und Herunterladen, damit es auch am Handy und in der installierten App geht. Die Lage des Codes steht im Skript, in `halle.ts` und in
`HalleAushang.tsx` und muss gleich sein.

## Forderungsspiele

Außer der Reihe kann ein Mitglied den Tour-Spieler eines anderen Mitglieds fordern (`forderung.ts`, Regeln und Zahlen in
`FORDERUNG` in `tour/regeln.ts`). Niemand muss online sein oder selbst spielen: Das Spiel rechnet der Lauf wie ein
Turnierspiel, beide können live zuschauen, das Ergebnis steht nach denselben 30 Minuten fest.

| Thema | Regel |
|---|---|
| Fordern | Gegner (Tour-Spieler eines Mitglieds, nicht man selbst, kein Computergegner) und eigener Matchplan. Die Forderung ist **3 Tage** offen, danach verfällt sie. Der Fordernde kann sie zurückziehen, solange sie offen ist. |
| Antwort | Der Geforderte nimmt an (mit seinem Matchplan) oder lehnt ab. Ablehnen, Zurückziehen und Verfallen kosten niemanden etwas. |
| Termin | mit dem Annehmen: die nächste volle Viertelstunde, frühestens 10 Minuten später (`forderungTermin`). |
| Rechnen | wie ein Turnierspiel aus Fähigkeiten, Skills, Coach, Kraft, Form und Matchplan (`einfrieren`, `ausspielen`, `abschliessen`). Zuschauen, Wartezeit und Matchplan-Wechsel im laufenden Spiel sind dieselben. |
| Kraft | die **Hälfte** dessen, was ein gleich langes Turnierspiel kostet (`forderungKraft`, mindestens 1; Ausdauer, Skill „Marathon“ und Coach wirken wie sonst). |
| Form | Fleißpunkte: **Sieg +1, Niederlage +0,3** (`forderungForm`; Turnier: +2 und −1,5). Der Coach für Formgewinn gibt beim Sieg ein Viertel mehr, der Zug „Ruhig“ halbiert beides. |
| Trainingspunkte | **Sieg 2, Niederlage 1** – gutgeschrieben, sobald das Ergebnis sichtbar ist (danach ändert kein Matchplan-Wechsel mehr das Ergebnis). Sie stehen neben dem Deckel der Übungen (6 je Woche): Gedeckelt sind sie durch die Zahl der Spiele, also höchstens 4 je Woche. Turnierspiele bringen keine Trainingspunkte, sondern Ranglistenpunkte. |
| Rangliste | bleibt unberührt: keine Punkte, keine Bilanz, keine Erfolge für Outfits, Coaches und Tassen. |
| Grenze je Woche | je Spieler höchstens **2 gewertete Forderungsspiele** (Montag bis Sonntag, Woche des Annehmens; als Fordernder und Geforderter zusammen). Wer voll ist, kann nicht fordern und nicht gefordert werden. |
| Grenze je Gegner | gegen denselben Gegner höchstens **eines je Woche**; zwischen zwei Spielern höchstens eine offene Forderung. |
| Weitere Grenzen | höchstens 3 eigene offene Forderungen; mindestens 30 % Kraft zum Fordern und zum Annehmen; kein anderes eigenes Spiel (Turnier oder Forderung) im Abstand von weniger als 30 Minuten zum Termin. |
| Absage | der Vorstand (`tco.tour:pflege`) kann eine offene oder angenommene Forderung absagen, solange das Spiel nicht begonnen hat. Das Spiel entfällt, die Woche wird wieder frei. |
| Hinweis | keine Mail und keine Meldung: Am Reiter „Turniere“ steht die Zahl der offenen Forderungen an einen selbst (`GET /tour` → `forderungen.offen`); ein angesetztes Spiel steht auf „Mein Spieler“ unter „Dein nächstes Spiel“. |

Genau einmal: Kraft und Form bucht `abschliessen` mit dem Spiel (bei einem Matchplan-Wechsel ersetzt, nicht doppelt – wie im
Turnier über `gebucht`). Die Trainingspunkte vergibt `forderungenWerten` unter einer Sperre auf der Forderung und nur im
Status `angenommen`; danach lehnt `abschliessen` ein Neurechnen ab. Die Grenzen prüft der Server beim Fordern und noch
einmal beim Annehmen (beide Tour-Spieler werden dafür gesperrt); zusätzlich sichern zwei eindeutige Indizes das Paar ab.

## Matchpläne

Ein Matchplan wirkt an zwei Stellen:

1. **Schlagwahl** (`gegnerWahl` in `logik/taktik.ts`): Jeder Plan bevorzugt seine Schläge. Für alle Pläne gleich zählt, wie sicher der
   Ball ins Feld kommt. Bis Motor-Version 2 galt das nur für „Sicher von hinten“, deshalb gewann dieser Plan fast immer. „Druck auf die
   Rückhand“ richtet sich danach, ob der Gegner den Ball mit der Rückhand trifft (vorher zählte die Feldseite, und zwar die falsche).
2. **Passung** (`planPassung` in `tour/plan.ts`): −1 bis +1, mal 3 LK-Stufen besser oder schlechter (`planBonus`, angewandt in `Duell`).
   Dazu ein fester Ausgleich je Plan (`AUSGLEICH`), damit ohne Anlass alle ungefähr gleich viel wert sind.

| Plan | passt | passt nicht |
| --- | --- | --- |
| Sicher von hinten | gegen Draufgänger | gegen Konterspieler |
| Kontern und passieren | eigene Laufarbeit über dem eigenen Schnitt, gegen Netzstürmer | eigene Laufarbeit unter dem Schnitt, gegen Slice-Künstler |
| Druck auf die Rückhand | Rückhand des Gegners schwächer als die Vorhand | Rückhand stärker als die Vorhand |
| Druck auf die Vorhand | Vorhand des Gegners schwächer als die Rückhand | Vorhand stärker als die Rückhand |
| Vorhand diktieren | eigene Vorhand über dem eigenen Schnitt | eigene Vorhand unter dem Schnitt |
| Aufschlag angreifen | Aufschlag des Gegners unter dessen Schnitt | Aufschlag über dem Schnitt |
| Serve-and-Volley | eigener Aufschlag (doppelt gezählt) und Netzspiel über dem eigenen Schnitt | beides unter dem Schnitt |
| Ans Netz | eigenes Netzspiel über dem eigenen Schnitt, gegen Konterspieler | eigenes Netzspiel unter dem Schnitt |
| Tempo machen | Laufarbeit des Gegners unter dessen Schnitt | Laufarbeit über dem Schnitt |
| Tempo rausnehmen | gegen Topspin-Spieler | gegen Slice-Künstler |
| Nach vorn locken | Netzspiel des Gegners unter dessen Schnitt | Netzspiel über dem Schnitt, gegen Netzstürmer |

**Tipp** (`planTipp`): der Plan mit der höchsten Passung. Liegt sie unter 0,25, heißt der Rat „Sicher von hinten“ ohne klaren Vorteil. Gerechnet
wird mit ausgeruhten Profilen ohne Form, damit der Tipp nichts Geheimes verrät. Weil Tipp und Spiel dieselbe Rechnung nutzen, dürfen sie nicht
getrennt geändert werden; jede Änderung an einem **vorhandenen** Plan braucht eine neue `MOTOR_VERSION`. Die sechs Pläne vom 29.12.2026 kamen
ohne neue Version dazu: Sie haben eigene Zweige, die fünf alten rechnen unverändert, frühere Spiele bleiben nachspielbar.

**Liste der Pläne:** `PLAN_IDS` in `logik/spieler.ts` (Reihenfolge der Auswahl), Namen und Texte `PLAENE` in `tour/regeln.ts`. Ein weiterer Plan
braucht außerdem die Prüfregel der Datenbank (zuletzt Migration `282_tour_plaene.sql`). Computergegner spielen ohne Matchplan.

**Vor dem Spiel** (`planVorSpiel` in `ablauf.ts`, `vorbereitungLesen` in `profil.ts`): ändert den Plan der Meldung bzw. die eigene Seite der
Forderung, solange das Spiel nicht begonnen hat. Ein eigenes Weiterkommen, das noch nicht im Tableau steht, verrät die Antwort nicht.

**Messung** (29.12.2026, Motor-Version 3): eigener Anteil der Punkte in Prozent, beide Spieler LK 14, Gegner mit „Sicher von hinten“, 34 bis 84
Tiebreaks je Feld, Zufallsfehler rund ±2. Fett: der Plan, den der Tipp nennt. Nach Änderungen an der Schlagwahl neu messen.

| Begegnung | Sicher | Rückhand | Netz | Tempo machen | Tempo raus |
| --- | --- | --- | --- | --- | --- |
| beide gleich, kein Anlass | 48 | 51 | 50 | 48 | 54 |
| Gegner ist Draufgänger | **64** | 55 | 56 | 55 | 54 |
| Gegner: Vorhand +1, Rückhand −1,5 | 52 | **65** | 54 | 50 | 50 |
| eigenes Netz +1,5 gegen Konterspieler | 47 | 47 | **60** | 48 | 58 |
| Gegner: Laufarbeit −1,5 | 50 | 51 | 57 | **62** | 58 |
| Gegner ist Topspin-Spieler | 51 | 51 | 49 | 48 | **59** |

**Messung der sechs neuen Pläne** (29.12.2026, gleiche Bedingungen, 72 bis 97 Tiebreaks je Feld, Zufallsfehler rund ±1,7). „Kein Anlass“: beide
gleich stark; dort lag „Sicher von hinten“ bei 51.

| Plan | kein Anlass | passende Begegnung |
| --- | --- | --- |
| Druck auf die Vorhand | 52 | 58 (Gegner: Vorhand −1,5, Rückhand +1) |
| Vorhand diktieren | 49 | 62 (eigene Vorhand +1,5) |
| Serve-and-Volley | 52 | 57 (eigener Aufschlag +1,5) |
| Nach vorn locken | 52 | 57 (Gegner: Netz −1,5) |
| Aufschlag angreifen | 51 | 60 (Gegner: Aufschlag −1,5; „Sicher“ dort 54) |
| Kontern und passieren | 52 | 58 (gegen Netzstürmer; „Sicher“ dort 48), 59 (eigene Laufarbeit +1,5; „Sicher“ dort 53) |

## Gegnerprofil

`GET /tour/profil/:wer` (`profil.ts`), Kennung wie in der Rangliste: `s<Nummer>` für Tour-Spieler, `c<Name>` für Computergegner.
Geöffnet aus der Rangliste, der Teilnehmerliste eines Turniers und „Dein nächstes Spiel“ (`Gegnerprofil.tsx`).

- **Stärken und Schwächen** (`staerkenSchwaechen`): bis zu drei Achsen, die mindestens 0,75 über oder unter dem eigenen Schnitt liegen.
- **Computergegner** haben nur ein Profil des Spielmotors: fünf Achsen (`achsenCpu`), Stärke aus der LK (`staerkeCpu`), Werte des zuletzt
  ausgelosten Turniers. Gelesen wird die erste Runde – spätere Runden verrieten ein Weiterkommen.
- **Nichts vorab verraten:** Ergebnisse, Bilanz und Formkurve (`kurven` in `rangliste.ts`) zählen erst, wenn das Spiel im Tableau entschieden ist.
  Kraft und Form fehlen, weil schon das Rechnen sie bucht; der Matchplan bleibt immer geheim.
- **Vergleich** (`vergleich`): Achsen und Sterne des eigenen Spielers und alle Spiele gegeneinander. Forderungsspiele stehen nur hier, also nur für die
  beiden Beteiligten. Dazu `tipp: { plan, grund, klar, coach }`, der Tipp zum Matchplan.
- **Teilnehmerliste:** `GET /tour/turnier/:id` liefert `teilnehmer` mit Sternen und Formkurve, vor der Auslosung die Gemeldeten (ohne Matchplan).

## Job

`tco.tour.lauf` – „Club-Tour: Turniere auslosen und Spiele rechnen“ (Administration → System → Jobs, Bereich Mein Bereich →
Club-Tour), alle 5 Minuten, Ausführungsrecht `tco.tour:pflege`. Ist die App abgeschaltet, läuft er nicht. Im
Arbeitsvorrat entsteht nichts (Ereignisquelle `job:tco.tour.lauf` ohne Aufgabe).

Zusätzlich stoßen `GET /tour`, `GET /tour/turnier/:id` und `GET /tour/spiel/:id` die fälligen Schritte im Hintergrund an,
ohne die Anfrage aufzuhalten (höchstens ein Lauf zugleich, frühestens alle 15 Sekunden). So läuft die Tour auch ohne
eingeplanten Job weiter, sobald jemand die App öffnet. `GET /tour/spiel/:id` friert die Eingaben eines fälligen Spiels
sofort ein, damit das Nachspielen ohne Wartezeit beginnt.

## Vereinskollektion und Sammelstücke

Quelle der Wahrheit ist `modules/tco/web/tennis/tour/kollektion.ts` (Browser und Server). Vorbild sind die Artikel des
Fanshops; Namen, Schnitt und Farben folgen dem Shop, die Drucke sind **nachgezeichnet**. Im Repo liegen keine Bilder aus
dem Shop. Das Vereinslogo ist die Datei, die das Portal schon für Druckstücke nutzt (`modules/tco/server/assets/logo_weiss.png`,
Kopie unter `web/public/tennis/vereinslogo.png`).

**Bedingungen.** Jede Bedingung ist ein Paar aus Maß und Zahl: `siege`, `turniere`, `halbfinale`, `finale`, `titel`,
`echt` (Gutschriften aus echtem Tennis, alle Arten), `dezember` (gespielte Turniere, deren Montag im Dezember liegt) –
jeweils „mindestens n“ – und `rang` (Platz der Rangliste höchstens n). `erfolgeLesen` liefert die Zahlen, der Rang kommt
aus der Rangliste (`coachStand`). `bedingungText` und `fortschritt` („noch 2 Turniere“) machen daraus die Texte der Umkleide.

| Kennung | Artikel | Schnitt | Druck (Motiv) | Bedingung |
|---|---|---|---|---|
| `vereinsshirt` | Shirt Glory | Shirt (kurzer Arm) | vorn `logo` | frei |
| `training` | Trainingsshirt | Shirt (kurzer Arm) | vorn `emblemKlein` | frei |
| `light` | T-Shirt Oversized Light | Shirt (kurzer Arm) | vorn `emblemKlein` | `turniere` ≥ 1 |
| `polo` | Poloshirt Regular Basic | Shirt (kurzer Arm) | vorn `emblemKlein` | `siege` ≥ 1 |
| `established` | T-Shirt Regular Established | Shirt (kurzer Arm) | vorn `jahr` | `turniere` ≥ 2 |
| `hype` | T-Shirt Boxy Hype | Shirt (kurzer Arm) | vorn `oval` | `siege` ≥ 3 |
| `classic` | T-Shirt Regular Classic | Shirt (kurzer Arm) | vorn `emblem` | `siege` ≥ 5 |
| `urban` | T-Shirt Regular Urban | Shirt (kurzer Arm) | vorn `emblemKlein`, hinten `tennisclub` | `turniere` ≥ 6 |
| `pitch` | T-Shirt Oversized Pitch | Shirt (kurzer Arm) | vorn `emblemKlein`, hinten `platz` | `turniere` ≥ 9 |
| `joachim` | T-Shirt Regular Joachim | Shirt (kurzer Arm) | vorn `streifen` | `siege` ≥ 12 |
| `adrian` | T-Shirt Regular Adrian | Shirt (kurzer Arm) | vorn `zahl71` | `siege` ≥ 20 |
| `club` | T-Shirt Oversized Club | Shirt (kurzer Arm) | vorn `emblemKlein`, hinten `sunday` | `echt` ≥ 1 |
| `liebe` | Shirt Liebe | Shirt (kurzer Arm) | vorn `liebe` | `echt` ≥ 10 |
| `meister` | Meister-Trikot | Shirt (kurzer Arm) | vorn `meister` | `titel` ≥ 1 |
| `origin` | Sweatshirt Regular Origin | Sweatshirt (langer Arm) | vorn `emblemKlein` | `turniere` ≥ 3 |
| `hypehoodie` | Hoodie Regular Hype | Hoodie (langer Arm, Kapuze) | vorn `oval` | `siege` ≥ 8 |
| `hoodie` | Hoodie Heavyweight Signature | Hoodie (langer Arm, Kapuze) | vorn `emblemKlein`, hinten `since` | `halbfinale` ≥ 1 |
| `wavy` | Sweatshirt Oversized Wavy | Sweatshirt (langer Arm) | vorn `emblemKlein`, hinten `welle` | `halbfinale` ≥ 3 |
| `glory` | Hoodie Glory | Hoodie (langer Arm, Kapuze) | vorn `logo` | `finale` ≥ 1 |
| `classichoodie` | Hoodie Regular Classic | Hoodie (langer Arm, Kapuze) | vorn `emblem` | `titel` ≥ 1 |
| `core` | Hoodie Regular Core | Hoodie (langer Arm, Kapuze) | vorn `emblemKlein`, hinten `kreis` | `titel` ≥ 3 |
| `christmas` | Sweatshirt Christmas | Sweatshirt (langer Arm) | vorn `strick` | `dezember` ≥ 1 |
| `trainingsjacke` | Zipper Basic | Jacke (Reißverschluss) | vorn `emblemKlein` | `turniere` ≥ 5 |
| `fleece` | Fleecejacke Explore | Jacke (Reißverschluss) | vorn `emblemKlein` | `turniere` ≥ 12 |
| `softshell` | Softshelljacke Regular Basic | Jacke (Reißverschluss) | vorn `emblemKlein` | `rang` ≤ 10 |
| `windbreaker` | Windbreaker | Jacke (Reißverschluss) | hinten `emblem` | `rang` ≤ 3 |

Dazu die Kopfbedeckungen `beanie-schwarz` (`turniere` ≥ 2), `beanie-grau` (`siege` ≥ 6), `beanie-rot` (`halbfinale` ≥ 2),
`bommel` (`turniere` ≥ 15) im freiwilligen Feld `Aussehen.kopf` und die lange Hose `Aussehen.unterteil = 'lang'`
(`turniere` ≥ 4). Die Kennungen `vereinsshirt`, `training`, `polo`, `trainingsjacke`, `hoodie` und `meister` gab es schon
vorher; sie tragen jetzt den Artikel mit derselben Bedingung. Unbekannte Outfit-Kennungen bleiben erlaubt und sehen aus wie
`vereinsshirt`. Computergegner tragen acht Stücke der Kollektion (`cpuAussehen`).

**Prüfung.** `spielerSichern` prüft nur, was sich gegenüber dem gespeicherten Aussehen ändert (`gesperrt('outfit' | 'kopf' |
'unterteil', …)`). Die Umkleide zeigt gesperrte Stücke mit Schloss; ein Klick probiert sie nur in der Vorschau an.

**Figur.** `figurLader.ts` legt den Druck als gezeichnete Fläche (1024 × 512: links vorn, rechts Rücken) über das Material
des Oberteils. Der Ort auf der Fläche kommt aus der Ruhelage des Eckpunkts und die Seite aus seiner Normale, beides vor dem
Verformen durch das Skelett – deshalb wandert der Druck bei keiner Bewegung und kann nicht durchstechen. Kapuze (Hoodies)
und Mütze sind erzeugte Körper am Knochen `Spine2` bzw. `Head`; das Haarmaterial zeichnet nichts oberhalb des Mützenrands.
Die errechnete Ersatzfigur (`figurEinfach.ts`) zeigt nur die Farben.

**Tassen.** Jeder gewertete Turniersieg (`tco.tour_punkte.sieg`, sichtbar ab `sichtbar_ab`) ist eine Tasse; `tassenLesen`
leitet sie beim Lesen ab, eine eigene Tabelle gibt es nicht. So zählen auch Siege von vor dieser Fassung, und ein
Matchplan-Wechsel, der den Sieg zurücknimmt, nimmt die Tasse mit. `tasseFuer(woche, kategorie, name)`:

| Sieg | Tasse |
|---|---|
| in der Weihnachtswoche (Turnierwoche mit dem 24.12.), jede Kategorie | „Weihnachtstasse JJJJ“, rot mit Stern |
| 2000er-Turnier | „Sammlertasse JJJJ“, schwarz-gold mit Pokal |
| 1000er, 500er, 250er | „Tasse <Turniername>“, schwarz/rot/weiß; Motiv (Schläger, Ball, Platz, 71) wechselt mit der Woche |

Wer das Finale verliert, bekommt keine Tasse. „Mein Spieler“ zeigt das Regal, leere Plätze nennen den Weg zu jeder der
fünf Ausgaben. Die Rangliste zeigt je Zeile die Zahl der Tassen (Turniersiege insgesamt, auch der Computergegner).

## API

Präfix `/api/m/tco/tour`, Recht `tco.tour:edit` (Pflege: `tco.tour:pflege`). Fachliche Fehler kommen als 400 mit `message`.

| Aufruf | Zweck |
|---|---|
| `GET /tour` | Übersicht: `mitglied`, `spieler`, `kraft`, `form`, `punkteFrei`, `woche { gesammelt, hoechstens }`, `rang`, `ranglistenPunkte`, `titel`, `bilanz [Siege, Niederlagen]`, `turnier` (laufende Woche), `naechstes`, `meinSpiel`, `vorbereitung { plan, tipp }` (nur vor dem Beginn; `tipp` ist `null`, solange der Gegner nicht feststeht), `trainer` (Kennung des Coachs), `trainerWechselAb` (JJJJ-MM-TT oder `null`), `coaches` (Kennungen der wählbaren Coaches), `erfolge { siege, turniere, halbfinale, titel, finale, echt, dezember }`, `outfits` und `kopf` (freigeschaltete Kennungen), `tassen` (`{ ausgabe, name, motiv, farbe, druck, henkel, turnier, kategorie, woche, am }[]`, neueste zuerst), `echt { woche, hoechstens, liste: { art, tag, text, punkte, form }[] }` (letzte 14 Tage), `forderungen { offen, gewertet, hoechstens }` (offene Forderungen an einen selbst, gewertete Forderungsspiele der Woche). `meinSpiel.forderung` ist `true`, wenn das nächste Spiel ein Forderungsspiel ist; `bilanz` zählt nur Turnierspiele |
| `PUT /tour/spieler` `{ spieler }` | anlegen; später nur Name und Aussehen. Antwort `{ ok, spieler }`; 400 bei gesperrtem Outfit, gesperrter oder unbekannter Kopfbedeckung (`aussehen.kopf`) und gesperrter langer Hose (`aussehen.unterteil = 'lang'`) |
| `POST /tour/trainer` `{ trainer }` | Coach wählen. Antwort `{ ok, trainer, trainerWechselAb }`; 400, solange die Sperre läuft oder der Coach noch nicht freigeschaltet ist |
| `POST /tour/steigern` `{ wert }` | Wert um eine Stufe. Antwort `{ ok, spieler, punkteFrei }` |
| `POST /tour/skill` `{ id }` | Skill freischalten. Antwort `{ ok, spieler, punkteFrei }` |
| `POST /tour/training` `{ uebung, sterne }` | meldet der Simulator nach einer Übung. Antwort `{ punkt, gesammelt }`; ohne Tour-Spieler `{ punkt: false, gesammelt: 0 }` |
| `GET /tour/turniere` | `TurnierKurz[]`: letzte 6 Wochen, laufende, nächste 8; kommende ohne Datensatz mit `id: null`, Status `geplant` |
| `GET /tour/turnier/:id` | `TurnierKurz` mit `runden` und `spiele: SpielKurz[]` |
| `POST /tour/turnier/:id/meldung` `{ plan }` | anmelden oder Plan ändern. Antwort `{ ok, turnier }` |
| `DELETE /tour/turnier/:id/meldung` | abmelden bis zum Meldeschluss |
| `GET /tour/spiel/:id` | `{ id, turnier, runde, termin, status, namen, aussehen, duell, ergebnis }` – `aussehen` je Seite: das des Tour-Spielers, bei einem Computergegner das aus dem Namen; `duell` ab Spielbeginn (vorher `null`), `ergebnis` sobald gerechnet; bei einem kampflosen Spiel bleiben beide `null`. Zwei Tage nach Spielbeginn (`ANSEHEN_TAGE`) kommt ein beendetes Spiel ohne `duell` und mit `nachspielbar: false`; die Oberfläche bietet es dann nicht mehr zum Ansehen an. Ergebnis und Statistik bleiben gespeichert. Dazu `stand`, `nachspielbar` und `wechsel { uebrig, moeglich, plan }` (nur für das eigene laufende Spiel, sonst `null`) |
| `POST /tour/spiel/:id/plan` `{ plan }` | Matchplan für das eigene Spiel vor dem Beginn (Turnier oder Forderung). Antwort `{ ok, vorbereitung { plan, tipp } }`; 400, wenn nicht das eigene Spiel oder schon begonnen |
| `POST /tour/spiel/:id/wechsel` `{ plan }` | Taktikwechsel; Antwort wie `GET /tour/spiel/:id` (neues `duell`, `stand` + 1). 400, wenn nicht das eigene Spiel, nicht live, kein Wechsel übrig, derselbe Plan oder an der Live-Stelle schon entschieden |
| `GET /tour/spiel/:id/stand` | `{ stand }` – leicht, zum Nachfragen beim Zuschauen |
| `GET /tour/profil/:wer` | Gegnerprofil: `{ wer, name, mitglied, cpu, ich, aussehen, hand, rueckhand, stil, zuege, spezial, sterne, achsen, staerken, schwaechen, rang, punkte, turniere, titel, bilanz, spiele, vergleich }` – 404, wenn es den Teilnehmer nicht gibt |
| `GET /tour/rangliste` | `{ wer, platz, vorher, name, mitglied, punkte, turniere, tassen, kurve, ich, spieler }[]` – `spieler` ist die Nummer des Tour-Spielers zum Fordern (`null` bei Computergegnern und bei sich selbst) |
| `GET /tour/forderungen` | `{ woche { gewertet, hoechstens }, kraft, kraftMin, offenMax, gegner: { id, name, sperre }[], liste: ForderungZeile[] }` – eigene laufende Forderungen und die erledigten der letzten vier Wochen; `sperre` nennt den Grund, warum ein Gegner gerade nicht gefordert werden kann. Nur Spielernamen. |
| `POST /tour/forderung` `{ gegner, plan }` | fordern (`gegner` = Nummer des Tour-Spielers). Antwort `{ ok, id }`; 400 bei jeder verletzten Grenze, 404 bei unbekanntem Gegner |
| `POST /tour/forderung/:id/annehmen` `{ plan }` | annehmen: setzt das Spiel an. Antwort `{ ok, spiel, termin }` |
| `POST /tour/forderung/:id/ablehnen` | ablehnen (nur der Geforderte, nur solange offen) |
| `DELETE /tour/forderung/:id` | zurückziehen (nur der Fordernde, nur solange offen) |
| `GET /tour/halle?c=` | nach dem Scannen: `{ spieler, zeiten: { id, platz, von, bis, art, tag }[], woche, hoechstens, bestaetigt }`; 404 bei ungültigem Code |
| `POST /tour/halle` `{ code, zeit }` | bestätigen. Antwort `{ woche, hoechstens }`; 400 bei jeder verletzten Grenze |
| `POST /tour/halle/foto` | Foto des Aushangs (höchstens 8 MB), liefert den Code |
| `GET /tour/pflege/halle/pdf` | Pflege: Aushang als PDF (A4) mit dem gültigen Code; 400 ohne Code |
| `GET /tour/pflege/halle` | Pflege: Aushang `{ portal_fehlt, seit, von, link, qr }` |
| `POST /tour/pflege/halle/code` | Pflege: neuen Code vergeben |
| `GET /tour/pflege/forderungen` | Pflege: `{ id, von, an, status, angelegt, termin, absagbar }[]` |
| `POST /tour/pflege/forderung/:id/absagen` | Pflege: Forderung absagen, solange das Spiel nicht begonnen hat |
| `GET /tour/pflege/spieler` | Pflege: `{ mitglied_id, mitglied, name, angelegt_am }[]` |
| `PUT /tour/pflege/name` `{ mitglied_id, name }` | Pflege: Namen ändern (`mitglied_id` = Adressnummer). Antwort `{ ok, name }` |

Die Typen `TurnierKurz` und `SpielKurz` stehen in `modules/tco/server/tour/sicht.ts`, `ForderungZeile` in `forderung.ts`. Bei einem Forderungsspiel nennt `GET /tour/spiel/:id` als `turnier` nur den Namen „Forderungsspiel“ (`id: null`).

## Grenzen

- Die Sterne einer Übung meldet der Browser; der Server prüft nur Deckel und Übung. Für ein Spiel unter Vereinsmitgliedern
  reicht das.
- Kraft und Form ändern sich mit dem Rechnen des Spiels, also schon während der 30 Minuten des Nachspielens.
- Ein Taktikwechsel rechnet das ganze Spiel neu (einige Sekunden). In dieser Zeit läuft die Übertragung weiter; liegt die
  Wechselstelle sehr nah, kann der Zuschauer einen Moment des alten Verlaufs gesehen haben.
- Spiele, die vor Teil 2 eingefroren wurden, haben keine Motor-Version und gelten als nicht nachspielbar.
- Trainerstunden zählen nach der festen Trainingszeit und dem Trainingsplan – eine Anwesenheit je Stunde wird im Portal
  nicht erfasst.
- Forderungen melden sich nur in der App (Zahl am Reiter „Turniere“). Wer selten hineinschaut, lässt eine Forderung verfallen – das kostet nichts.
- Die Grenzen je Woche gelten für die Woche des Annehmens. Eine am Sonntag gestellte Forderung, die am Montag angenommen wird, zählt für die neue Woche.
- Die Mindestkraft gilt für den, der gerade handelt: beim Fordern für den Fordernden, beim Annehmen für den Geforderten.
- Echtes Tennis wird je Spieler einmal am Tag geprüft: Eine Buchung vom Abend erscheint am nächsten Tag.
