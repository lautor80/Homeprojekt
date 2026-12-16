# Vorstandssitzungen: Abstimmung über einen Beschluss per QR-Code

Migration `205_vs_beschluss_qr.sql`, Server `modules/tco/server/vorstand/beschluss-qr.ts`, `beschluss-qr-regeln.ts` (ohne Datenbank),
`beschluss-qr-routes.ts`, Oberfläche `modules/tco/web/vorstand/BeschlussQr.tsx` (Hook, Bereich im Dialog, Seite fürs Handy) und
`SitzungDialoge.tsx` (Dialog *Neuer Beschluss*). Tests: `server/test/tco_vorstand_beschluss_qr.test.ts`, `…_regeln.test.ts`.
Baut auf der digitalen Abstimmung je Beschluss auf ([vorstand-signatur.md](vorstand-signatur.md)).

## Ablauf

1. **Dialog öffnen:** Am Tagesordnungspunkt *Beschluss*. Läuft die Sitzung (oder ist das Protokoll im Entwurf), legt der Dialog
   sofort eine Abstimmung an (`POST /vorstand/tops/:id/abstimmung`) und zeigt den **QR-Code** unter den Feldern Ja, Nein,
   Enthaltung und Ergebnis – das bisherige Layout bleibt. *Groß zeigen* für Beamer oder Bildschirmfreigabe. Bei einem
   bestehenden Beschluss startet *Per QR-Code abstimmen* die Abstimmung (mit `eintrag_id`).
2. **Wortlaut:** Der Dialog speichert den Text 0,8 s nach der letzten Eingabe als Entwurf (`PUT /vorstand/abstimmung/:code/text`),
   damit die Handys sehen, worüber abgestimmt wird. Ab der ersten Stimme ist der Wortlaut gesperrt (Server und Dialog).
3. **Abstimmen:** Der QR-Code führt auf `/tco/beschluss?c=<Code>`. Nach der Anmeldung: Sitzung, Punkt, Wortlaut, Knöpfe **Ja**,
   **Nein**, **Enthaltung**, Kommentar (bis 500 Zeichen), *Stimme abgeben*. Bis zum Sichern änderbar (je Person eine Stimme).
   Die Seite merkt alle 15 s, wenn der Beschluss gesichert wurde.
4. **Live im Dialog:** Der Dialog fragt alle **3 Sekunden** `GET /vorstand/abstimmung/:code?seit=<Version>`. Jede Änderung
   (Stimme, Wortlaut, Schließen) zählt die Version hoch; ohne Änderung antwortet der Server nur `{ unveraendert: true }`.
   Im Hintergrund-Tab ruht die Abfrage. Angezeigt werden die Zahlen in den Feldern Ja/Nein/Enthaltung (schreibgeschützt,
   sobald Stimmen vorliegen), *x von y abgestimmt*, *Stand jetzt* (einfache Mehrheit), wer noch fehlt, und je Stimme Name,
   Stimme, Kommentar, Uhrzeit bzw. *von Hand*.
5. **Von Hand:** *Ohne Handy von Hand eintragen* – Person aus den noch Offenen, Ja/Nein/Enthaltung
   (`POST /vorstand/abstimmung/:code/stimme`, `stimme: null` nimmt eine Stimme zurück). Nur für Anwesende.
6. **Sichern:** Der Eintrag geht mit `abstimmung: <Code>` an `POST /vorstand/tops/:id/eintraege` bzw. `PUT /vorstand/eintraege/:id`.
   In derselben Transaktion: Beschlussnummer, Abstimmung schließen, jede Stimme mit Kommentar als digitale Stimme in
   `tco.vs_stimmen` (Weg `QR` oder `HAND`), Ja/Nein/Enthaltung aus den Stimmen (nicht aus dem Formular), Ergebnis nach
   einfacher Mehrheit oder wie im Feld *Ergebnis* gewählt. Weicht der gesicherte Wortlaut vom abgestimmten ab, lehnt der Server ab.
   Ohne Stimmen entfällt die Abstimmung, es gelten die Zahlen aus dem Dialog.
7. **Abbrechen** (auch Esc): verwirft die Abstimmung samt Stimmen (`DELETE /vorstand/abstimmung/:code`); liegen Stimmen vor,
   fragt der Dialog vorher. Entwürfe ohne Stimmen, die nie gesichert oder abgebrochen wurden, räumt die nächste neue
   Abstimmung nach 12 Stunden weg.

## Regeln

- **Wer abstimmt:** wie bei der digitalen Abstimmung – Teilnehmerliste ohne *entschuldigt*/*fehlt* oder Anwesenheitsliste;
  stimmberechtigt gezählt werden alle diese Anwesenden. Abgestimmt wird **immer für die Person der Anmeldung**
  (`tco.mitglied_benutzer`); eine mitgeschickte Adressnummer wird ignoriert. Von Hand trägt nur die Pflege ein.
- **Wann:** Sitzung *läuft* oder Protokoll *im Entwurf*. Vorher zeigt der Dialog einen Hinweis statt des QR-Codes.
- **Code:** 16 Zeichen, zufällig, je Abstimmung neu; nach dem Schließen trägt er nichts mehr ein.
- **Ohne Portaladresse** (Einstellungen) gibt es keinen QR-Code; der Dialog sagt das.

## Daten

- `tco.vs_abstimmungen`: Code, Punkt, Beschluss (beim Sichern), Wortlaut-Entwurf, Status `OFFEN`/`GESCHLOSSEN`, Version.
- `tco.vs_abstimmung_stimmen`: je Abstimmung und Person Stimme, Kommentar, Weg, Zeitpunkte – änderbar bis zum Schließen.
- `tco.vs_stimmen`: neu mit `kommentar` und Weg `HAND`. Die Sitzungsseite zeigt die Kommentare unter den digitalen Stimmen.
- Datenauskunft: beide Stimmtabellen mit Kommentar (`vorstand_stimmen`, `vorstand_abstimmung_stimmen`).
