# Platz buchen → Freie Zeit suchen und „Sag mir, wenn frei wird“

**Freie Zeit suchen** (*Platz buchen → Kalender → Freie Zeit suchen*): statt Tag für Tag zu blättern – Zeitraum (nächste 7 oder 14 Tage), Wochentage,
Uhrzeit *ab* / *bis spätestens*, Dauer (1, 1,5 oder 2 Std.) und bei Halle und Freiplätzen die Art wählen. Die Liste zeigt je Tag die freien Anfänge
(im Raster des Platzes) mit denselben Regeln wie beim Buchen (Öffnungszeit, Mindest-/Höchstdauer, Vorlauf, Belegung, Abo-Reservierung, Sperrzeiten);
höchstens 40 Treffer. Antippen öffnet den Buchungsdialog für diesen Termin. Die letzte Suche merkt sich das Gerät. `POST /platz/suche`.

**Sag mir, wenn frei wird:** Ein Mitglied tippt im Kalender eine belegte Zeit an (fremde Buchung, Training, Sperrzeit) und merkt sie vor – auf diesem
Platz oder, wahlweise, auf irgendeinem Platz derselben Art (Halle bzw. Freiplatz). Ist die Zeit ganz frei und buchbar, geht eine Nachricht hinaus
(Anlass *Vorgemerkte Zeit ist frei geworden* der [Benachrichtigungen](platz-buchen-benachrichtigungen.md), Push-Art `tco:PLATZ_FREI`); wer zuerst bucht,
bekommt den Platz – die Nachricht reserviert nichts. Je Vormerkung eine Nachricht; höchstens 5 offene Vormerkungen je Mitglied; eine freie Zeit lässt
sich nicht vormerken („gleich buchen“). Offene Vormerkungen stehen unter *Meine Buchungen → Einzelbuchung (kommend)* und lassen sich dort löschen.
Ist der Anlass in den Einstellungen *aus*, bietet der Kalender das Vormerken nicht an.

Geprüft wird sofort nach allem, was im Portal eine Zeit frei macht (Storno, Ändern, Verlegen, Abo beenden, Training absagen/ändern/löschen – ein
`onResponse`-Haken in `platz/routes.ts`), und als Job `tco.platz.frei` alle 5 Minuten (fängt den Rest, z. B. EP3-Import, abgelaufene Sperren).
Abgelaufene Vormerkungen werden nach 7 Tagen gelöscht.

Technik: `modules/tco/server/platz/frei.ts`, Tabelle `tco.platz_vormerkung` (Migration `164_platz_vormerkung.sql`), Oberfläche `web/platz/Frei.tsx`.
Tests: `server/test/tco_platz_benachrichtigung.test.ts`.
