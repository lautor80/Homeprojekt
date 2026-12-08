# Trainingsplan (Jugend)

*Jugend → Trainingsplan erstellen*: Jahreskalender des Jugendtrainings wie der bisherige Aushang – zwölf Monatsspalten, Ferien rot, Feiertage gelb, Sonntage grau, Sondertermine blau – als **PDF im TCO-Layout** (A4 quer, eine Seite). An **Schulferien und gesetzlichen Feiertagen des Saarlands ist nie Training** (Daten aus `tco.ferien`, n8n-Webhook „Schulferien“ – fehlen sie für das Jahr, werden sie beim Öffnen geladen bzw. über *Ferien laden*). Je Jahr wählbar: **Samstag/Sonntag vor Ferienbeginn** und nach Ferienende ohne Training (auch über Feiertage hinweg, z. B. Osterwochenende), **Sondertermine** mit Datum (z. B. Weihnachtsfeier; frei eingetragen oder aus dem Vereinskalender übernommen, wahlweise „kein Training“ – ein Sondertermin **mit** Training hebt ein freies Wochenende vor/nach den Ferien auf, Ferien und Feiertage nicht) und ein Hinweis.

Ein neues Jahr übernimmt die Schalter des Vorjahres. Der Plan ist ein Entwurf, bis er **freigegeben** wird – dann sehen und drucken ihn alle Mitglieder. Rechte `tco.trainingsplan:display` (Rolle Mitglied vorbelegt) und `tco.trainingsplan:edit` (Jugendwart; vorbelegt für Rollen mit „Jugendwart“ im Namen, `tco.jt:edit` oder `tco.schnupper:edit`). Migration `tco/121`; `modules/tco/server/trainingsplan/` (`logik.ts` Rechnung, `pdf.ts`, `routes.ts`), Oberfläche `modules/tco/web/trainingsplan/`. Tests `tco_trainingsplan`, `tco_trainingsplan_routen`

## Trainingsfreie Tage in der Trainerrückmeldung

Die Tage ohne Training kommen überall aus **einer** Rechnung: `trainingsfreiLesen(db, von, bis)` in `modules/tco/server/trainingsplan/logik.ts` (rein: `trainingsfreieTage`, Plan je Jahr: `planJahrLesen`). Es zählt der gesicherte Plan des Jahres – **auch vor der Freigabe** (die Freigabe regelt nur, ob Mitglieder ihn sehen); ohne gesicherten Plan gelten Ferien, Feiertage und die Schalter des Vorjahres.

- *Meine Trainingszeiten* (`GET /jt/meine/monat` liefert `frei: { datum, art, text }[]`): Monatskalender, Liste und Erfassung kennzeichnen den Tag als **trainingsfrei** mit Grund (Ferien, Feiertag, Sondertermin; Legende „Trainingsfrei“). Gemeinsame Anzeige-Hilfen in `modules/tco/web/trainingsplan/frei.ts`.
- **Erfassen bleibt möglich** (Annahme: Camp, Turnierbetreuung o. Ä. finden auch an freien Tagen statt) – der Dialog weist darauf hin.
- **Trainingstage anlegen** (Trainer und Jugendleitung) lässt trainingsfreie Tage aus und meldet, wie viele.
- **Zeitnachweis** (PDF): Zeilen an trainingsfreien Tagen tragen den Vermerk „trainingsfrei: …“.
- **Kalenderprüfung**: „Klärungsbedarf“ für abgerechnete Stunden an trainingsfreien Tagen nach derselben Rechnung (bisher nur Ferien/Feiertage).

Tests: `tco_trainingsplan` (Rechnung), `tco_jt_meine` (Rückmeldung, Trainingstage, Nachweis).
