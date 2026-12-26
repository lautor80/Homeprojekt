# Einstellungen

Organisationsname, Logo, Akzentfarbe, Anschrift, Portal-Adresse für Links in E-Mails. Die Portal-Adresse (z. B. `https://portal.tc-oberthal.de`) gilt auch für Links, die die Oberfläche zum Weitergeben anzeigt – Formular-Link Mitgliedsantrag (`/beitritt`) und Schnuppertraining, Einladungslink Veranstaltung, Turnier-Links, Link am Zähler-QR-Code. Sie kommt über `/api/settings/public` bzw. `/api/auth/me` (`portal.url`) und wird in `web/src/branding.ts` (`portalAdresse()`) gehalten; ohne Eintrag gilt die gerade aufgerufene Adresse

Saisonale Gestaltung (Kopfleiste und Startseite je Jahreszeit, Weihnachten als Anlass): siehe [saisonale-gestaltung.md](saisonale-gestaltung.md).

## Fachkapitel mit Abschnitten (Issue 680)

Ein Modul kann mehrere Kapitel zu einem **Fachkapitel** zusammenfassen: Kapitel mit derselben `gruppe` (`EinstellungsGruppe` in `web/src/platform.ts`) stehen in der
Kapitelliste als **ein** Eintrag, rechts wählt man oben den Abschnitt (Reiterzeile, bricht auf dem Telefon um). Zusammengefasst wird in `kapitelEintraege`
(`web/src/einstellungen.ts`), angezeigt in `web/src/pages/EinstellungenPage.tsx`.

- **Adressen bleiben:** In der Adresse steht weiter der Abschnitt (`?kapitel=tco.hallenschluessel`); alle Absprünge aus den Fach-Apps (`einstellungLink`) gelten unverändert.
- **Rechte bleiben:** Jeder Abschnitt behält sein Recht. Ein Fachkapitel ist sichtbar, sobald man mindestens einen Abschnitt sehen darf; man sieht darin nur die erlaubten Abschnitte.
- **Reihenfolge:** Das Fachkapitel steht an der Stelle seines ersten Abschnitts; die Abschnitte einer Gruppe stehen in der Anmeldung beieinander.

Kapitel des TC Oberthal (`modules/tco/web/index.ts`):

| Kapitel | Abschnitte |
|---|---|
| Verein und Bank | – |
| **Tennishalle** | Abrechnung (mit dem Zahlungsziel der Hallenrechnung, bisher unter *Verein und Bank*) · Rechnungsversand (neu, siehe [Rechnungen verwalten](../tco/hallenabrechnung.md)) · Platzbuchung: Benachrichtigungen · Hallenschlüssel |
| **Finanzen** | Konten und Bank (bisher Kapitel *Finanzen*) · Beitragseinzug · Mahnwesen · Online-Zahlung · Zuwendungsbestätigungen · Haushaltsplan |
| **Clubhaus und Verzehr** | Clubhaus · Verzehr |
| **Mitglieder** | Geburtstage und Jubiläen · LSVS-Bestandsmeldung · Datenauskunft |
| Vorstandssitzungen, Instandhaltung, Förderung | – |
| Kontenfindung, E-Mail-Texte | Pflege an einer Stelle über alle Kapitel – geschrieben wird in die Fachkapitel (Kontenfindung: `fi/kontenfindung.ts`, eigene Konten in `tco.fi_kontenfindung`), keine Doppelpflege |
| Eigene Werte: Datenquellen, Claude-Verbrauch | – |

Geprüft in `server/test/einstellungen_kapitel.test.ts` (Abschnitte je Gruppe, Rechte unverändert, Absprünge treffen ein Kapitel).
