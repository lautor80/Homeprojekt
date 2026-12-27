# Platz buchen → Freie Zeit suchen und Warteliste

**Freie Zeit suchen** (*Platz buchen → Kalender → Freie Zeit suchen*): statt Tag für Tag zu blättern – Zeitraum (nächste 7 oder 14 Tage), Wochentage,
Uhrzeit *ab* / *bis spätestens*, Dauer (1, 1,5 oder 2 Std.) und bei Halle und Freiplätzen die Art wählen. Die Liste zeigt je Tag die freien Anfänge
(im Raster des Platzes) mit denselben Regeln wie beim Buchen (Öffnungszeit, Mindest-/Höchstdauer, Vorlauf, Belegung, Abo-Reservierung, Sperrzeiten);
höchstens 40 Treffer. Antippen öffnet den Buchungsdialog für diesen Termin. Die letzte Suche merkt sich das Gerät. `POST /platz/suche`.

**Warteliste** (seit 27.12.2026, vorher „Sag mir, wenn frei wird“ mit Nachricht an alle): Ein Mitglied tippt im Kalender eine belegte Zeit an (fremde Buchung,
Training, Sperrzeit, Angebot an andere), wählt bei längeren Belegungen die Wunschzeit und trägt sich ein – für diesen Platz oder wahlweise jeden Platz derselben
Art. Halle und Freiplätze sind gleich. Reihenfolge = Zeitpunkt des Eintragens; höchstens 5 Einträge je Mitglied; bei Buchungssperre kein Eintrag für die Halle.

Wird die Zeit ganz frei und buchbar, bekommt sie der Erste angeboten. Bis zur Frist gilt sie in `belegungLesen` für alle anderen als reserviert (auch für
Platzverwaltung und Serien); er selbst bucht sie über den normalen Buchungsdialog, damit Preis, Familie, Vorkasse und Buchungssperre wie immer gelten. Ablehnen,
Ablauf der Frist oder eine nicht bezahlte Vorkasse geben sie an den Nächsten. Übersprungen (bleibt auf der Liste) wird, wer gerade nicht buchen darf
(Buchungssperre Halle, Höchstzahl kommender Buchungen). Kommt eine Platzsperre dazwischen, wartet der Eintrag weiter.

| Restzeit bis Buchungsschluss (Beginn − Vorlauf des Platzes) | Vorgabe | Einstellung (`tco.platz_cfg`) |
|---|---|---|
| mehr als 24 Std. | 120 Min. je Angebot | `warteliste_frist` (0 = immer alle gleichzeitig, nichts reserviert) |
| letzte 24 Std. | 30 Min. je Angebot | `warteliste_kurz` |
| letzte 3 Std. | alle gleichzeitig, wer zuerst bucht | `warteliste_alle_stunden` |

Die Frist läuft nur von 7 bis 22 Uhr und endet spätestens mit Beginn der letzten Stufe; blieben dem Ersten weniger als 15 Minuten am Tag, erfahren es alle
sofort. Die Regeln stehen ohne Datenbank in `platz/warteliste-regeln.ts`. Eingestellt wird unter *Platzbuchung: Benachrichtigungen → Warteliste*
([Benachrichtigungen](platz-buchen-benachrichtigungen.md), Push-Art `tco:PLATZ_FREI`); *aus* = keine Warteliste.

Geprüft wird sofort nach allem, was im Portal eine Zeit frei macht (`onResponse`-Haken in `platz/routes.ts`), **vor jeder Buchung** (die Warteliste geht vor, auch
wenn die Zeit unbemerkt frei wurde), beim Öffnen des Kalenders (abgelaufene Angebote) und als Job `tco.platz.frei` alle 5 Minuten. Jedes Angebot entsteht in einer
eigenen Transaktion mit der Sperre „Platz und Tag“, die auch das Buchen nutzt – dieselbe Zeit wird nie doppelt vergeben.

Stände (`tco.platz_vormerkung.status`): `WARTET`, `ANGEBOTEN`, `ANGENOMMEN`, `ABGELEHNT`, `VERFALLEN`, `GEMELDET` (alle gleichzeitig benachrichtigt). Einträge
werden 7 Tage nach dem Termin gelöscht.

Technik: `modules/tco/server/platz/frei.ts`, Tabelle `tco.platz_vormerkung` (Migrationen `164_platz_vormerkung.sql`, `278_platz_warteliste.sql`), Oberfläche
`web/platz/Frei.tsx`, `GET/POST /platz/vormerkungen`, `GET /platz/vormerkungen/stand`, `DELETE /platz/vormerkungen/:id` (verlassen bzw. ablehnen).
Tests: `server/test/tco_platz_warteliste.test.ts`, `server/test/tco_platz_benachrichtigung.test.ts`.
