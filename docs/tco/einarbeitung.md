# Ankommen im Verein: Startplan für Neumitglieder (Issue #811)

Menü TC Oberthal → Mitglieder → **Ankommen im Verein** (`/tco/einarbeitung`), Seite des Mitglieds **Dein Start im Verein**
(`/tco/mein-einarbeitungsplan`, ohne Menüpunkt, Absprung über „Meine Aufgaben“ auf der Startseite). Migration
`222_einarbeitung.sql`, Code `modules/tco/server/einarbeitung` und `modules/tco/web/einarbeitung`, Handbuch
`modules/tco/anwenderhandbuch/einarbeitung.md`, Tests `server/test/tco_einarbeitung.test.ts`.

## Wiederverwendung der Checklisten

- **Vorlage** = normale Checkliste (`tco.ea_cfg.checkliste_id`, angelegt von der Migration: „Ankommen im Verein (Vorlage)“ mit 7 Schritten).
- **Plan** = Bezug dieser Checkliste mit der Adressnummer (`tco.cl_bezuege.adrnr`, eindeutig je Checkliste), Termin = Start.
  Fälligkeit über `cl_schritte.tage_vor` (negativ = Tage nach dem Start), Abhaken und Historie in `tco.cl_erledigt`.
- Die App Checklisten, die Ressort-Sicht und der Job „Aufgaben aus Checklisten“ lassen Bezüge mit `adrnr` aus.
  Die eingestellte Vorlage lässt sich nicht löschen; die Vorlage wechseln geht nur ohne laufende Pläne.

## Ansprechpartner (`einarbeitung/regeln.ts`, bei jedem Aufruf neu ermittelt)

| Regel (`tco.ea_schritt.regel`) | Ermittlung |
|---|---|
| `SPORT` | Jugendlich (Alter ≤ `ea_cfg.jugend_bis`, Standard 17) → `ressort_jugend_id`, sonst `ressort_sport_id`; leer = erstes Ressort mit „Jugend“ bzw. „Sport“ im Namen. Person = wer für das Ressort handelt (Vertretung bei Abwesenheit, `ressortsLesen`). Dazu Gruppenrollen Mannschaftsführer/Trainer/Betreuer der aktiven Gruppen des Mitglieds |
| `VERANSTALTUNG` | nächste 3 Termine (Kategorie Veranstaltung, Turnier, Arbeitseinsatz; 90 Tage; für alle oder Gruppen des Mitglieds): verantwortliche Person der Checkliste zur Veranstaltung, sonst der Ersteller des Termins (über den Anzeigenamen des Benutzers) |
| `RESSORT` | `ea_schritt.ressort_id` – wer handelt |
| `CHECKLISTE` | verantwortliche Person am Schritt bzw. an der Checkliste |

Ohne Treffer: Person der Checkliste. Kontakt: `kontaktLesen` → mailto und WhatsApp-Link (`whatsappLink`).

## Automatisches Abhaken (`ea_schritt.auto`, Person „automatisch“)

`PORTALZUGANG` (ein Benutzer des Mitglieds hat sich angemeldet und das Startkennwort geändert), `SPIELERPROFIL`
(`sp_profile`), `PLATZBUCHUNG` (`bookings.benutzer_id`, Status ≠ storniert), `VERANSTALTUNG` (Zusage zu einer Veranstaltung
seit dem Start, Termin vorbei). Geprüft beim Lesen (Mitglied, Übersicht) und im Job.

## Sichtbarkeit und Rechte

- `tco.einarbeitung:display` (Übersicht) und `:edit` (anlegen, löschen, abhaken, Vorlage, Regeln, Einstellungen); die Migration
  gibt sie den Rollen mit `tco.mitglieder:display`/`tco.antraege:display` bzw. `tco.mitglieder:edit`.
- Mitglied: `tco.meinedaten:edit` – eigener Plan; Erwachsene zusätzlich die Pläne der Jugendlichen ihrer Familie (`familienAdrnrs`).

## Anlegen, Erinnerung, Hinweise

- Übernahme des Mitgliedsantrags (`antrag/logik.ts` `uebernehmen`): Plan je neuem Mitglied, wenn `ea_cfg.anlegen`; nicht bei Vertragsänderungen.
- Job `tco.einarbeitung.erinnerung` (täglich 17:30): automatisch abhaken, Erinnerung nach `ea_cfg.erinnerung_tage` (Standard 14, 42) per
  E-Mail (Mailtext `einarbeitung.erinnerung`) und Push (`tco:EINARBEITUNG`) an Mitglied bzw. bei Jugendlichen auch an die erwachsene
  Familie; je Plan und Stufe einmal (`tco.ea_erinnerung`), verpasste ältere Stufen werden nicht nachgeholt.
- Arbeitsvorrat: Mitglied „Dein Start im Verein“ (Meine Aufgaben), Vorstand „… Neumitglieder ohne Fortschritt“ (Hinweise ab 28 Tagen:
  „noch nichts erledigt“, „noch nie gebucht“).

## Entscheidungen und offene Punkte

- Kein eigenes Feld „Organisator“ im Vereinskalender: Organisator = Verantwortliche der Checkliste zur Veranstaltung, sonst Ersteller.
- Kontakt über mailto/WhatsApp-Link (keine Nachricht über den Portal-Mailversand).
- Kein eigener Menüpunkt für Mitglieder (nur Neumitglieder haben einen Plan); Absprung über die Startseite.
