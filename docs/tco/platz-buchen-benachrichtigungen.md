# Platz buchen → Benachrichtigungen, Kalendereintrag und Plätze sperren

**Einstellungen** (*Administration → Einstellungen → TC Oberthal → Tennishalle → Platzbuchung: Benachrichtigungen*, Recht `tco.platz:admin`): je Anlass, ob und auf
welchem Weg die Buchenden eine Nachricht bekommen – *aus*, *E-Mail*, *Push*, *Push, ohne Push-Gerät E-Mail* oder *Push und E-Mail*. Vorgabe:

| Anlass | Vorgabe | wann |
|---|---|---|
| Bestätigung einer neuen Buchung | E-Mail | sofort nach dem Buchen in *Platz buchen* |
| Eigene Änderung oder Stornierung | E-Mail | Mitglied ändert/storniert seine Einzelbuchung oder einen Abo-Termin (Einzelabrechnung) |
| Erinnerung vor dem Termin | Push, 2 Std. vorher, ohne Abo-Termine | Job `tco.platz.erinnerung` (alle 15 Min.); je Termin einmal; wer erst innerhalb dieser Zeit gebucht hat, bekommt keine |
| Absage oder Verlegung durch den Verein | Push und E-Mail | Platzverwaltung storniert/verlegt einen Termin, beendet ein Abo, storniert einen Abo-Termin oder sperrt Plätze; nur kommende Termine |
| Vorgemerkte Zeit ist frei geworden | Push, ohne Push-Gerät E-Mail | siehe [Freie Zeit suchen und vormerken](platz-buchen-freie-zeit-und-vormerken.md); *aus* = kein Vormerken |
| Freie Hallenstunden für morgen anbieten | Push | täglich 17:30, nur wer es selbst eingeschaltet hat, siehe [Freie Stunden anbieten lassen](platz-buchen-freie-stunden-anbieten.md); *aus* = kein Knopf |
| Vorkasse: reserviert, bezahlt, verfallen | E-Mail | Buchungen mit [Vorkasse](platz-buchen-vorkasse.md): „reserviert – bitte bezahlen“, „Zahlung erhalten – Platz gebucht“ (mit Kalendereintrag und Rechnung, statt der Bestätigung), „Reservierung verfallen“, „Zahlung erhalten – war schon verfallen“ |

Jedes Mitglied schaltet die Push-Arten zusätzlich für sich ab (*Benutzermenü → Benachrichtigungen → Platz buchen*). Hat es Push auf einem Gerät eingeschaltet,
die Art aber abgewählt, geht bei *Push, ohne Push-Gerät E-Mail* keine Ersatz-E-Mail. Ohne eingerichteten Mailversand wird keine E-Mail versucht.
Empfänger: der Benutzer, der gebucht hat; bei Abos der Platzverwaltung und aus EP3 übernommenen Buchungen das Mitglied gleichen Namens mit Portalzugang.
E-Mail: Adresse des Benutzers, sonst die des Mitglieds. Anrede und Gruß: *E-Mail-Texte → Platz buchen: Rahmen der Benachrichtigungen* (`platz.nachricht`).

**Kalendereintrag:** Bestätigung, Erinnerung und Absage tragen den Termin als `.ics` im Anhang (gleiche UID je Termin – Änderung und Absage ersetzen bzw.
entfernen den Eintrag). *Meine Buchungen → In Kalender übernehmen* lädt alle kommenden eigenen Termine (Einzel und Abo) als eine Datei (`GET /platz/kalender.ics`).
Die Kalenderdatei baut der Kern (`server/src/lib/ics.ts`, für alle Module), den Zeitpunkt einer Uhrzeit in Oberthal `zeitpunkt()` in `server/src/datum.ts`.

**Plätze sperren** (z. B. Regen, Platzpflege): *Platzverwaltung → Belegung → Plätze sperren* und für den Hallenwart in *Platz buchen → Sperren*
(`tco.platzbuchung:verwalten`). Plätze (Vorauswahl: alle Freiplätze), Tage (höchstens 31, ab heute), Uhrzeit und Grund wählen; der Dialog zeigt die betroffenen
Buchungen. *Sperren* storniert sie (Kommentar „Platzsperre: <Grund>“, auch abgerechnete), trägt eine Sperrzeit „Gesperrt: <Grund>“ ein (aufheben unter
*Training & Sperrzeiten*) und benachrichtigt die Buchenden (Anlass „Absage durch den Verein“). Training und Medenspiele bleiben eingetragen.
`POST /platz/admin/sperre[/vorschau]`, `POST /platz/verwalten/sperre[/vorschau]`.

Technik: `modules/tco/server/platz/benachrichtigung.ts`, `platz/sperre.ts`, Einstellung in `tco.platz_cfg`, Erinnerungsvermerk `tco.platz_erinnerung`
(Migration `163_platz_benachrichtigung.sql`), Push-Arten `tco:PLATZ_BUCHUNG`, `tco:PLATZ_ERINNERUNG`, `tco:PLATZ_ABSAGE`, `tco:PLATZ_FREI`, `tco:PLATZ_ANGEBOT`. Tests: `server/test/tco_platz_benachrichtigung.test.ts`.
