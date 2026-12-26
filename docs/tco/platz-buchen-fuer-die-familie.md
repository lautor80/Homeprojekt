# Platz buchen → für die Familie

Im Dialog *Platz buchen* wählt ein Mitglied unter **Für wen?** sich selbst oder eine Person seiner Familie (gleicher Zahler oder Familienverknüpfung, `mitglieder/familie.ts`).

**Rechnung:** immer an die Person, für die gebucht wird – zahlt sie über jemanden, an ihren **abweichenden Zahler** (der Dialog nennt den Empfänger vor dem Buchen). Das gilt auch für eigene Buchungen von Mitgliedern mit abweichendem Zahler. Technik: `tco.bookings.kunde` = Rechnungsempfänger (so rechnet die App „Rechnungen verwalten“ ab), neue Spalte `spieler` = für wen gebucht wurde (Migration `083_buchung_spieler.sql`); an der Notiz der Buchung steht „für <Name>“ (in Belegung und Rechnungen verwalten sichtbar). Die Buchung gehört dem, der gebucht hat (ändern, stornieren, *Meine Buchungen*). Unverändert: Buchungen durch Hallenwart/Verwaltung, Serien und Abos (Kunde = gewählte Person).
