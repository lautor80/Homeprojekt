# Alte Lastschrifteinzüge belegen

Stand 28.12.2026. Einzüge aus der Zeit vor der Sollstellung stehen in FI je Mitglied als eigene Buchung und haben keinen Beleg. „Alte Einzüge belegen“ erzeugt je Einzug ein Protokoll aus diesen Buchungen, legt es in Paperless ab und hängt es an alle Buchungen des Einzugs.

| Teil | Wo |
|---|---|
| Erkennung, Protokoll-PDF, Ablage | `modules/tco/server/fi/alteinzug.ts` |
| Abfragen | `fi/ansicht-routes.ts`: `GET /fi/alteinzuege?jahr=`, `POST /fi/alteinzuege/belegen` (Recht `tco.fi:buchen`) |
| Oberfläche | `web/fi/neu/AlteEinzuege.tsx` (Dialog), Knopf in `FehlendeBelege.tsx` |
| Paperless | Kontext `fi.alteinzug`, Dokumenttyp „Lastschriften“ (muss in Paperless vorhanden sein, sonst meldet der Lauf „Dokumenttyp … fehlt in Paperless“ und das Protokoll bleibt ohne Typ); Felder „SAP“ = true und Belegnummer der ersten Buchung |
| Test | `server/test/tco_fi_alteinzug.test.ts` |

## Regeln

- Ein Einzug sind Zahlungseingänge auf einem Geldkonto (Kennzahl BA/BK) mit gleichem Tag und gleicher externer Belegnummer, ab fünf Buchungen.
- Es zählen nur Buchungen ohne Beleg, ohne „Kein Beleg nötig“ und ohne Storno. Buchungen aus Läufen der Sollstellung (`tco.soll_pos`) gehören nicht dazu; sie bekommen das Protokoll des Laufs.
- Ausgehende Buchungen (Rücklastschriften, Erstattungen) bleiben außen vor.
- Titel des Protokolls: `JJJJ_MM_TCO_EINZUG_TT_Geldkonto_ExtNr`. Liegt in Paperless schon ein Dokument mit diesem Titel, wird es benutzt statt ein zweites abzulegen.
- Das Protokoll ist ein interner Beleg aus den Buchungen selbst. Die Summe der Gutschrift belegt der Kontoauszug.
- Gebucht wird nichts. Die Zuordnung steht als Änderungsbeleg `BELEG_ZUORDNEN` an den Buchungen und lässt sich wie jede Belegverknüpfung lösen.
