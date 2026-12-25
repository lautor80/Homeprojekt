# Club-Tour

App **Mein Bereich → Club-Tour** (Recht `tco.tour:edit`, Pflege `tco.tour:pflege`). Eine Saison mit **einem K.-o.-Turnier
pro Woche**: Jedes Mitglied hat genau einen Tour-Spieler, meldet sich je Woche an und legt den Matchplan fest. Die Spiele
steuert niemand selbst – der **Server rechnet** sie am Abend, der **Browser spielt sie in 3D nach**. So muss niemand am
Rechner sitzen, wenn das Spiel stattfindet.

Die Rechte sind neu und **nicht in der Rolle Mitglied**: Zuerst sieht nur der Administrator die App; die Migration gibt
beide Rechte außerdem der Rolle „Vorstand“. Freigabe für alle: Administration → Benutzer und Rollen → Rolle „Mitglied“ →
Recht *Club-Tour spielen* einschalten.

## Fachlich

| Thema | Regel |
|---|---|
| Tour-Spieler | genau **einer je Mitglied**, fest am Mitglied des Benutzers (`tco.mitglied_benutzer`). Benutzer ohne zugeordnetes Mitglied können zusehen, aber nicht mitspielen. Der Name ist frei wählbar: 3–24 Zeichen, eindeutig ohne Groß/Klein, nicht der Name eines Computergegners, Sperrliste. |
| Anlegen | 17 Werte in drei Gruppen (Technik, Körper, Kopf), jeder ab 8. Zum Start gibt es 40 Punkte; eine Stufe kostet 1 (bis 11), 2 (12–15) oder 3 (ab 16). Was übrig bleibt, sind freie Trainingspunkte. Höchstens drei Züge, keine Skills. Später ändert der Spieler nur noch **Name und Aussehen**. |
| Steigern, Skills | mit Trainingspunkten: Wert um eine Stufe (Preis wie oben, höchstens 20) oder ein Knoten des Skill-Baums (sechs Äste, Knoten nur nach einem Vorgänger). |
| Trainingspunkte | Übung im Tennissimulator mit mindestens 2 Sternen = 1 Punkt (Zug „Trainingsfleißig“: ab 1 Stern); je Übung höchstens einer pro Tag, **höchstens 6 je Woche**. Zug „Ehrgeizig“: der sechste Punkt der Woche zählt doppelt. Echtes Tennis als Quelle folgt in Teil 2. |
| Turnier der Woche | Kategorie (250, 500, 1000, 2000) und Name stehen im festen Kalender (`turnierDerWoche`). **Anmeldung bis Montag 20:00** (Europe/Berlin). |
| Auslosung | Feld 8, 16 oder 32 (höchstens 32 Meldungen). Freie Plätze füllen **Computergegner** – jede Woche andere, je Kategorie stärker. Gesetzt wird das beste Viertel der Rangliste (nur wer Punkte hat), der Rest wird zugelost. Auch ohne Meldung findet das Turnier statt (acht Computergegner), damit die Rangliste lebt. |
| Runden | abends 20:00: Feld 8 Donnerstag, Samstag, Sonntag; Feld 16 Dienstag, Donnerstag, Samstag, Sonntag; Feld 32 Dienstag bis Donnerstag, Samstag, Sonntag. Das Finale ist immer am Sonntag. |
| Matchplan | bei der Anmeldung gewählt, änderbar bis zum Beginn der eigenen nächsten Runde. |
| Spiel | Hartplatz, zwei Gewinnsätze mit Match-Tiebreak. Ab dem Termin gilt das Spiel **30 Minuten als „läuft“** (live wird in doppeltem Tempo nachgespielt): Wer es öffnet, sieht es nachgespielt; Ergebnis, Sieger und der Platz in der nächsten Runde stehen im Tableau, in Bilanz und Rangliste erst danach. |
| Kraft und Form | jede Runde kostet Kraft (Länge des Spiels, Ausdauer), jeder Tag bringt Kraft zurück (Erholung); ein Sieg hebt die Form, eine Niederlage senkt sie. Beides fließt in das Profil ein, mit dem gerechnet wird. |
| Punkte | nach ATP-Muster je Kategorie (`PUNKTE`): Wer in der ersten Runde verliert, bekommt 0 Punkte, das Turnier zählt trotzdem. |
| Rangliste | Summe der **besten 18 Ergebnisse der letzten 52 Wochen**, mit Platz der Vorwoche. Computergegner stehen mit drin (Mitglied „CPU“). Einen Platz hat, wer in dieser Zeit mindestens ein Turnier gespielt hat. |
| Pflege | der Vorstand kann den Namen eines Tour-Spielers ändern (unpassende Namen). |

## Aufbau

| Datei | Inhalt |
|---|---|
| `modules/tco/web/tennis/tour/regeln.ts` | Spielregeln ohne Datenbank, gleich im Browser und auf dem Server: Werte, Preise, Skill-Baum, Kalender, Feldgröße, Setzordnung, Punkte, Computergegner, Kraft und Form, `profil()` |
| `modules/tco/web/tennis/tour/duell.ts` | ein Spiel zweier Profile: `ausspielen(DuellOpt)` – das Ergebnis hängt nur von den Eingaben ab |
| `modules/tco/server/tour/regeln.ts` | Rechte, Berliner Uhr (Meldeschluss, Termine, Woche), Prüfung von Tour-Spieler und Name |
| `modules/tco/server/tour/spieler.ts` | anlegen, Name/Aussehen, steigern, Skill, Trainingspunkte |
| `modules/tco/server/tour/ablauf.ts` | Turniere anlegen, Kraft erholen, auslosen, Spiele einfrieren und rechnen, Sieger weitertragen, Punkte; `lauf()` und `anstossen()` |
| `modules/tco/server/tour/rangliste.ts` | Rangliste und Platz der Vorwoche |
| `modules/tco/server/tour/sicht.ts` | was die Oberfläche sieht: `TurnierKurz`, `SpielKurz`, Spiel zum Zuschauen (mit der 30-Minuten-Regel) |
| `modules/tco/server/tour/routes.ts` | API |
| `server/test/tco_tour.test.ts` | Tests: Regeln, Rechte, Spieler, Training, Anmeldung, Auslosung, ganze Turnierwoche mit vorgestellter Uhr, Rangliste, Pflege, Anstoß, Job |

## Datenmodell

Migration `266_tour.sql`, Schema `tco`. In der Tabellenansicht: Mein Bereich → Club-Tour.

| Tabelle | Inhalt |
|---|---|
| `tour_spieler` | `adrnr` (eindeutig, Mitglied), `name` (eindeutig über `lower(name)`), `daten` (jsonb = `TourSpieler`: Hand, Rückhand, Stil, Züge, Aussehen, Werte, Skills), `kraft` 0–100, `form` −10 bis +10, `punkte_frei`, `kraft_stand` (bis zu diesem Tag ist die Erholung eingerechnet) |
| `tour_turniere` | `woche` (Montag, eindeutig), `kategorie`, `name`, `status` (`anmeldung`, `laeuft`, `fertig`), `feld`, `runden`, `ende` (ab dann ist das Finale im Tableau sichtbar) |
| `tour_meldungen` | Turnier, Spieler, `plan` (Matchplan) |
| `tour_spiele` | Turnier, `runde` (0 = erste), `pos`; je Seite `*_spieler` **oder** `*_cpu` (Profil), dazu `*_name` und `*_gesetzt`; `termin`, `saat`, `duell` (eingefrorene Eingaben), `ergebnis`, `sieger`, `status` (`offen`, `laeuft`, `fertig`) |
| `tour_punkte` | je Turnier und Teilnehmer (Spieler **oder** `cpu_name`): `punkte`, `runden_gewonnen`, `sieg`, `sichtbar_ab` |
| `tour_training` | Spieler, `tag`, `uebung`, `punkt` – eindeutig je Spieler, Tag und Übung |

Änderungsbelege gibt es nur für den Tour-Spieler selbst (Objekt `TOUR_SPIELER`: Anlage, Name, Löschung). Kraft, Form,
Trainingspunkte, Meldungen, Spiele und Punkte sind Spielstände und werden nicht protokolliert. Die Datenauskunft nennt den
Tour-Spieler (Quelle `tour_spieler`). Wird ein Mitglied gelöscht, verschwinden sein Tour-Spieler, seine Meldungen und
Punkte; in gespielten Tableaus bleibt der Name stehen, ein noch offenes Spiel gewinnt der Gegner kampflos.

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
     Ein Spiel über zwei Sätze braucht rund 20 Sekunden Rechenzeit.
   - **Abschluss** in einer Transaktion: Ergebnis, Kraft und Form der beiden Tour-Spieler, Punkte des Verlierers, Sieger
     in die nächste Runde. Nach dem Finale: Punkte des Siegers, Turnier `fertig`.

Läufe im selben Prozess warten aufeinander. Dass ein Spiel doppelt gewertet wird, verhindert außerdem die Datenbank
(Status `fertig`, eindeutige Punkte je Turnier und Teilnehmer).

## Job

`tco.tour.lauf` – „Club-Tour: Turniere auslosen und Spiele rechnen“ (Administration → System → Jobs, Bereich Mein Bereich →
Club-Tour), alle 5 Minuten, Ausführungsrecht `tco.tour:pflege`. Ist die App abgeschaltet, läuft er nicht. Im
Arbeitsvorrat entsteht nichts (Ereignisquelle `job:tco.tour.lauf` ohne Aufgabe).

Zusätzlich stoßen `GET /tour`, `GET /tour/turnier/:id` und `GET /tour/spiel/:id` die fälligen Schritte im Hintergrund an,
ohne die Anfrage aufzuhalten (höchstens ein Lauf zugleich, frühestens alle 15 Sekunden). So läuft die Tour auch ohne
eingeplanten Job weiter, sobald jemand die App öffnet. `GET /tour/spiel/:id` friert die Eingaben eines fälligen Spiels
sofort ein, damit das Nachspielen ohne Wartezeit beginnt.

## API

Präfix `/api/m/tco/tour`, Recht `tco.tour:edit` (Pflege: `tco.tour:pflege`). Fachliche Fehler kommen als 400 mit `message`.

| Aufruf | Zweck |
|---|---|
| `GET /tour` | Übersicht: `mitglied`, `spieler`, `kraft`, `form`, `punkteFrei`, `woche { gesammelt, hoechstens }`, `rang`, `ranglistenPunkte`, `titel`, `bilanz [Siege, Niederlagen]`, `turnier` (laufende Woche), `naechstes`, `meinSpiel` |
| `PUT /tour/spieler` `{ spieler }` | anlegen; später nur Name und Aussehen. Antwort `{ ok, spieler }` |
| `POST /tour/steigern` `{ wert }` | Wert um eine Stufe. Antwort `{ ok, spieler, punkteFrei }` |
| `POST /tour/skill` `{ id }` | Skill freischalten. Antwort `{ ok, spieler, punkteFrei }` |
| `POST /tour/training` `{ uebung, sterne }` | meldet der Simulator nach einer Übung. Antwort `{ punkt, gesammelt }`; ohne Tour-Spieler `{ punkt: false, gesammelt: 0 }` |
| `GET /tour/turniere` | `TurnierKurz[]`: letzte 6 Wochen, laufende, nächste 8; kommende ohne Datensatz mit `id: null`, Status `geplant` |
| `GET /tour/turnier/:id` | `TurnierKurz` mit `runden` und `spiele: SpielKurz[]` |
| `POST /tour/turnier/:id/meldung` `{ plan }` | anmelden oder Plan ändern. Antwort `{ ok, turnier }` |
| `DELETE /tour/turnier/:id/meldung` | abmelden bis zum Meldeschluss |
| `GET /tour/spiel/:id` | `{ id, turnier, runde, termin, status, namen, aussehen, duell, ergebnis }` – `duell` ab Spielbeginn (vorher `null`), `ergebnis` sobald gerechnet; bei einem kampflosen Spiel bleiben beide `null` |
| `GET /tour/rangliste` | `{ platz, vorher, name, mitglied, punkte, turniere, ich }[]` |
| `GET /tour/pflege/spieler` | Pflege: `{ mitglied_id, mitglied, name, angelegt_am }[]` |
| `PUT /tour/pflege/name` `{ mitglied_id, name }` | Pflege: Namen ändern (`mitglied_id` = Adressnummer). Antwort `{ ok, name }` |

Die Typen `TurnierKurz` und `SpielKurz` stehen in `modules/tco/server/tour/sicht.ts`.

## Grenzen

- Die Sterne einer Übung meldet der Browser; der Server prüft nur Deckel und Übung. Für ein Spiel unter Vereinsmitgliedern
  reicht das.
- Kraft und Form ändern sich mit dem Rechnen des Spiels, also schon während der 30 Minuten des Nachspielens.
- Die Züge „Nervenstark“ und „Kämpfer“ wirken noch nicht im Spiel (`profil()` kennt sie nicht).
