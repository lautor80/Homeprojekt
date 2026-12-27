# Platz buchen: Vorkasse für Erstkunden (Issue #558)

fertig (Einstellung **Administration → Einstellungen → Finanzen → Online-Zahlung → Vorkasse für Hallenbuchungen**; Migration `212_platz_vorkasse.sql`,
Code `modules/tco/server/platz/vorkasse.ts`, Ziel `BUCHUNG` in `modules/tco/server/zahlung`; Änderungsbelege unter *PLATZ_VORKASSE*; baut auf der
[Online-Zahlung](online-zahlung.md) auf).

**Wofür:** Neue Hallennutzer ohne Mitgliedschaft sollen eine Hallenstunde erst verbindlich bekommen, wenn sie bezahlt ist – per SumUp (bzw. PayPal)
oder nachdem der Kassenwart den Zahlungseingang bestätigt hat.

## Annahmen (17.12.2026, von Torsten nicht anders entschieden)

| Frage | Annahme |
| --- | --- |
| Wer ist Erstkunde? | Hallennutzer **ohne Mitgliedschaft** (Benutzer ohne Zuordnung zu `tco.mitglieder`), der noch **keine bezahlte Hallenrechnung** hat (`rgkopf.status = '4'` mit seiner Adressnummer oder seinem Namen). Einstellung *nur Erstkunden*; alternativ *alle Hallennutzer ohne Mitgliedschaft* oder *aus* (Vorgabe). Mitglieder zahlen immer per Rechnung/Lastschrift. |
| Kennzeichen je Person (17.12.2026) | In der Mitgliederanzeige (Feld *Vorkasse Hallenbuchung*) und im Personendetail der App „Rechnungen verwalten“: **Standard** (Einstellung gilt), **immer** (Vorkasse bei jeder eigenen Hallenbuchung – auch Mitglieder, auch bei Einstellung *aus*), **nie** (ausgenommen, auch als Erstkunde). Tabelle `tco.vorkasse_person` (Migration 223, Änderungsbelege *VORKASSE_PERSON*), Code `platz/vorkasse-person.ts`, Regel `vorkasseNoetig`. Auch „immer“ gilt nur, wenn ein Anbieter bereitsteht. Buchungen eines Mitglieds für Familienangehörige bleiben ohne Vorkasse. |
| Welche Buchungen? | Nur eigene **Einzelbuchungen in „Platz buchen“** auf **Hallenplätzen mit Abrechnung** und bekanntem Preis > 0 €. Nicht: Freiplätze, Abos/Abo-Bewerbung, Buchungen durch Hallenwart/Platzverwaltung (Serienbuchung, „Buchung für ein Mitglied“). |
| Reservierungsfrist | Einstellbar 10–1440 Minuten, Vorgabe **30** (so lange gilt eine SumUp-Bezahlseite; Torsten will 60). Seit 18.12.2026 **spätestens bis Spielbeginn** (kurzfristige Buchung), aber mindestens 10 Minuten (`fristBis` in `zahlung/regeln.ts`). |
| Nichtzahlung | Nach der Frist storniert das Portal die Buchung (Grund „Vorkasse nicht bezahlt“), Vormerkungen werden benachrichtigt. Ohne begonnene Zahlung sofort beim nächsten Öffnen des Kalenders bzw. Buchen; mit begonnener Zahlung erst der Job **Online-Zahlungen prüfen** (alle 10 Min.), nachdem er beim Anbieter nachgefragt hat und erst, wenn die Bezahlseite abgelaufen ist. |
| Späte Zahlung | Kommt die Zahlung nach der Freigabe, bleibt sie *bezahlt* und wird Klärungsfall **Online-Zahlung klären** (`OZ_KLAEREN`): erstatten oder als Guthaben verrechnen. |
| Späte Zahlung, Stunde neu gebucht (27.12.2026) | Hat dieselbe Person dieselbe Stunde (Platz, Tag, Uhrzeit) nach der Freigabe neu gebucht und ist sie noch nicht abgerechnet, bezahlt das Geld diese Buchung (`folgebuchungSuchen`): offene oder von Hand bestätigte Vorkasse, oder eine Buchung der Platzverwaltung ohne Vorkasse. Rechnung und Mail „bezahlt“ entstehen wie sonst, eine zweite laufende Bezahlseite wird beendet. |
| Manuelle Bestätigung | Kassenwart (`tco.onlinezahlung:admin`) bestätigt den Zahlungseingang einer offenen Vorkasse mit Begründung (z. B. bar). Die Buchung gilt dann und wird **normal über die App „Rechnungen verwalten“** abgerechnet (das Geld läuft nicht über das Portal). |
| Storno | Offen: normal stornieren, nichts zu erstatten. Bezahlt: Ändern gesperrt, Stornieren bis zur Stornofrist erlaubt – die Zahlung wird Klärungsfall „erstatten oder als Guthaben“. Erstattung löst der Kassenwart beim Anbieter aus (wie bisher). |
| Kein Anbieter bereit | Dann gilt **keine** Vorkasse (sonst könnte niemand buchen); das Einstellungskapitel warnt. Sichern mit Vorkasse ohne eingeschalteten Anbieter wird abgewiesen. |
| Gutscheine | Bei Vorkasse wird kein Guthaben verrechnet – bezahlt wird genau der Preis der Buchung. |

## Ablauf

```
Buchen (POST /platz/buchungen) ── Einzelbuchung status 1 + tco.platz_vorkasse OFFEN (frist = jetzt + Minuten)
   │                                 → Dialog „Jetzt bezahlen“ (Ziel BUCHUNG, bezug = BID)
   ├─ Anbieter bestätigt Betrag ── Rechnung anlegen (zuordnen mit vorkasse: ohne Spieltermin-Prüfung, ohne Gutscheine),
   │                                 Status 3 → FI-Buchung Verrechnungskonto an 8003 mit Rechnungsbezug → Rechnung 4,
   │                                 Buchung assigned = 'Y', Vorkasse BEZAHLT; danach Bestätigung + ggf. „Halle aufsperren“
   ├─ Frist abgelaufen ─────────── Buchung status 2 „Vorkasse nicht bezahlt“, Vorkasse VERFALLEN
   ├─ Kassenwart bestätigt ─────── Vorkasse BESTAETIGT, Abrechnung über die App „Rechnungen verwalten“
   └─ Kunde storniert ──────────── Vorkasse STORNIERT (bezahlt → Klärungsfall an der Online-Zahlung)
```

Die Nachricht „Halle aufsperren“ an den Hallenwart geht erst nach der Zahlung hinaus.

## Vorkasse für säumige Zahler (18.12.2026, Wunsch Torsten)

- **Auslöser:** Mahnstufe mit Folge *Vorkasse* (siehe [Mahnwesen](mahnwesen.md)) und eine zugestellte Mahnung ab dieser Stufe auf eine offene **Hallenrechnung**. Gilt auch für Mitglieder und bei Einstellung *aus*. Reihenfolge: Kennzeichen an der Person (*nie* → keine Vorkasse, *immer* → Vorkasse) schlägt alles, dann Mahnung, dann Einstellung. Buchungssperre einer Stufe geht vor (gar keine Buchung).
- **Abweichender Zahler gemahnt:** Vorkasse nur für die Stunde, Hinweis ohne Rechnungsnummern (`mahn_zahler`).
- **Gespeichert** wird nur an der Vorkasse (Migration `230_vorkasse_mahnung.sql`: `mahn` = Rechnungen mit Betrag, `mahn_zahler`). Kein Kennzeichen an der Person, deshalb kein Zurücksetzen nötig.
- **Eine Zahlung:** `vorhaben` BUCHUNG = Stunde + heute noch offene Beträge der gemerkten Rechnungen (inzwischen bezahlte/Lastschrift fallen heraus), `daten.rechnungen`. Beim Abschluss eine FI-Buchung mit je einer Position 8003 und Rechnungsbezug → alle Rechnungen bezahlt. Ist eine Rechnung beim Zahlungseingang nicht mehr mit dem Betrag offen → Klärungsfall.
- **Hinweis:** `POST /platz/pruefen` liefert `vorkasse.mahnung` (Rechnungen, Summe, Zahler); Buchungsdialog zeigt Rechnungsnummern als Link auf das PDF (`/platz/rechnungen/:rgnr/pdf`, ohne Paperless frisch erzeugt). Mail „reserviert“ nennt Rechnungen und Gesamtbetrag, Mail „bezahlt“ hängt alle bezahlten Rechnungen an.
- **Einzeln bezahlen:** `GET /platz/rechnungen` → `gemahnt`; Start mit Ziel RECHNUNG ist für angemahnte Rechnungen auch bei ausgeschalteten Hallenrechnungen erlaubt (`rechnungGemahnt`), `angebot.bereit` liefert die Anbieter.
- **Stammdaten:** Mitglieder-Detail und Personendetail der App „Rechnungen verwalten“ zeigen `vorkasse_mahnung` (`mahnFolgeText`).
- **Nebenbei behoben:** Vorkasse war bei Einstellung *aus* trotz Kennzeichen *immer* nicht bezahlbar (Ziel BUCHUNG hing an der Einstellung).

## Vorkasse für alle im Zeitraum und freiwillige Sofortzahlung (27.12.2026, Wunsch Torsten)

Migration `275_vorkasse_alle_wahl.sql`, Regeln `vorkasseAlleAktiv` / `vorkasseWahlMoeglich` (`zahlung/regeln.ts`), Tests in `server/test/tco_platz_vorkasse.test.ts`.

- **Für alle im Zeitraum** (`oz_cfg.vorkasse_alle_von` / `_bis`): Wer in diesem Zeitraum bucht, zahlt gleich online – auch Mitglieder und Stammkunden, auch bei Personengruppe „aus“. **Annahme:** Maßgeblich ist der Tag der Buchung, nicht der Spieltermin. Beide Felder leer = aus, nur „von“ = ohne Ende. Das Kennzeichen „nie Vorkasse“ bleibt ausgenommen; Abos und Buchungen durch Hallenwart/Platzverwaltung laufen nicht über diesen Weg und sind nicht betroffen.
- **Als Option** (`oz_cfg.vorkasse_wahl`): Ohne Pflicht liefert `/platz/pruefen` `vorkasse_wahl: { minuten }`; der Buchungsdialog zeigt den Haken „Gleich online bezahlen (statt auf Rechnung)“ und schickt `online_zahlen: true` an `/platz/buchungen`. Der Ablauf ist danach derselbe wie bei der Pflicht (vorläufig reserviert, Frist, Rechnung mit der Zahlung, Freigabe ohne Zahlung). `platz_vorkasse.freiwillig` merkt sich die Wahl; die Übersicht zeigt „freiwillig online“. Wählbar auch mit „nie Vorkasse“ – das Kennzeichen nimmt nur die Pflicht. Ohne die Einstellung wird `online_zahlen` ignoriert.
- **Prüfen vor dem Buchen:** `/platz/pruefen` wertet die Pflicht jetzt für jede neue Buchung des Buchenden aus, auch wenn er für jemanden aus der Familie bucht – so wie `/platz/buchungen` sie schon immer anlegt.
- Die Pflicht geht vor: Besteht sie, gibt es keine Wahl.

## Storno mit laufender Bezahlseite

`buchungZahlungAbbrechen` (nach `DELETE /platz/buchungen/:bid`): fragt laufende Zahlungen beim Anbieter ab; bezahlt → wie späte Zahlung (Klärungsfall, Mail „zu spät“); sonst ABGEBROCHEN und bei SumUp `DELETE /v0.1/checkouts/{id}` (Bezahlseite deaktiviert). PayPal braucht das nicht, weil ohne Einziehen durch das Portal kein Geld fließt.

## Nachrichten an den Buchenden (18.12.2026, Mockup `Konzepte/vorkasse-sumup/`)

Code `modules/tco/server/platz/vorkasse-mail.ts`; Weg je Einstellung **Platzbuchung: Benachrichtigungen → Vorkasse: reserviert, bezahlt, verfallen**
(Vorgabe E-Mail, siehe [Benachrichtigungen](platz-buchen-benachrichtigungen.md)); Rahmen `platz.nachricht`. Nicht kritisch: Fehler stehen im E-Mail-Protokoll.

| Wann | Betreff | Inhalt |
| --- | --- | --- |
| direkt nach dem Buchen | Platz reserviert – bitte bis HH:MM Uhr bezahlen | Termin, Betrag, Frist, Weg zum Bezahlen (*Meine Buchungen → Jetzt bezahlen*) |
| Zahlung bestätigt | Zahlung erhalten – Platz gebucht: … | Betrag, Anbieter, Referenz, Rechnungsnummer; Anhänge `Termin.ics` und `Rechnung-<Nr>.pdf` (Vermerk „bezahlt“); Hinweis, wenn die Halle verschlossen ist. **Ersetzt** die normale Buchungsbestätigung. |
| Frist abgelaufen (Kalender oder Job) | Reservierung verfallen: … | Stunde wieder frei, Kalendereintrag als Absage |
| Zahlung als Klärungsfall | Zahlung erhalten – deine Reservierung war schon verfallen (sonst: … wir müssen sie klären) | nicht gebucht, Kassenwart erstattet bzw. meldet sich |

**Rechnung „bezahlt“:** `onlineBezahlt` (`halle/versand.ts`) erkennt eine Rechnung, die mit einer einzigen Online-Zahlung voll bezahlt ist (Vorkasse oder
„Jetzt bezahlen“ über den ganzen Betrag, ohne Klärungsfall). Das PDF zeigt dann *Bezahlt am*, Zahlungsweg und Referenz statt Zahlungsziel/GiroCode bzw.
Lastschrift-Ankündigung – auch beim späteren Drucken in der App „Rechnungen verwalten“.

## Anzeige in der App „Rechnungen verwalten“ (20.12.2026)

Torsten: In der App „Rechnungen verwalten“ war nicht zu sehen, dass eine Stunde per Vorkasse/SumUp hereinkommt, und es gab keinen Weg, die Rechnungen später gezielt zu finden.

- **Offene Buchungen** (`offeneBuchungen` in `halle/daten.ts`): je Buchung `vorkasse` (OFFEN oder BESTAETIGT, Frist, Anbieter der zuletzt begonnenen Zahlung, Bemerkung). Tag *Vorkasse offen* / *Vorkasse bestätigt*; bei offener Vorkasse statt der Auswahl „kommt per Vorkasse … Frist …“ und die Aktion *Zahlungseingang bestätigen* (`tco.onlinezahlung:admin`, gleicher Endpunkt wie in den Einstellungen).
- **Schutz:** `zuordnen` (ohne `vorkasse`-Option) überspringt Buchungen mit offener Vorkasse (`vorkasseOffen` in der Meldung); *Vergangene zu …* und *Automatisch zuordnen* schlagen sie nicht vor. Sonst würde die Stunde doppelt abgerechnet und die spätere Zahlung zum Klärungsfall.
- **Rechnungen** (`rechnungenLesen`): `online` = wie online bezahlt (VORKASSE, MAHNUNG = bei einer Vorkasse wegen Mahnung mitbezahlt, JETZT = „Jetzt bezahlen“), Anbieter, Tag, Referenz, Klärungsfall. Tag *Vorkasse · SumUp* in der Statusspalte und im Positionskopf, Kartensymbol in der Personenliste.
- **Personenliste:** `vorkasseOffen` je Person (blaue Zeile „n× Vorkasse offen – Zahlung läuft“).
- **Filter „Zahlweg“** (`?zahlweg=VORKASSE|ONLINE`, in Ansichten speicherbar): VORKASSE = Rechnungen aus Vorkasse/Mahn-Vorkasse und Buchungen mit Vorkasse; ONLINE = alle online bezahlten Rechnungen. Der Statusfilter gilt weiter; beim Wechsel auf einen Zahlweg nimmt die Oberfläche *4 – Bezahlt* dazu.

## Schnittstellen

- `POST /platz/pruefen` liefert zusätzlich `vorkasse: { minuten } | null`; `POST /platz/buchungen` liefert `vorkasse` (Stand, Betrag, Frist).
- `GET /platz/meine`: je Einzelbuchung `vorkasse`.
- `POST /zahlung/start` mit `ziel: 'BUCHUNG'`, `bezug: <BID>` (nur eigene, offene, Frist nicht abgelaufen).
- `GET /zahlung/vorkasse` (`tco.onlinezahlung:display`), `POST /zahlung/vorkasse/:bid/bestaetigen` (`tco.onlinezahlung:admin`).
- Datenauskunft: Abschnitt *Vorkasse für Hallenbuchungen* (`tco.platz_vorkasse`).

Tests: `server/test/tco_platz_vorkasse.test.ts`.
