# Vorstandssitzungen: Signatur des Protokolls, digitale Abstimmung und Ablage in Paperless

Migration `165_vs_signaturen.sql`, Server `modules/tco/server/vorstand/signatur.ts`, `signatur-regeln.ts` (ohne Datenbank), `signatur-routes.ts`, `protokoll-ablage.ts`, Oberfläche `modules/tco/web/vorstand/Signatur.tsx`. Tests `tco_vorstand_signatur.test.ts`, `tco_vorstand_signatur_regeln.test.ts`.

## Signatur des Protokolls

Jedes Vorstandsmitglied aus der **Teilnehmerliste** der Sitzung gibt seine Meinung zum Protokoll ab – **Zustimmung**, **Enthaltung** oder **Ablehnung** – und kann einen **Kommentar** schreiben (bis 2.000 Zeichen). Signiert wird, solange das Protokoll **im Entwurf** ist (ab *Sitzung beenden* bis zur Freigabe).

- **Nur selbst:** Die Person kommt immer aus der Anmeldung (Benutzer → Mitglied, `tco.mitglied_benutzer`), nie aus der Anfrage. Es gibt keine Route, mit der jemand für eine andere Person signiert – auch nicht mit Administrationsrechten. Wer keinem Mitglied zugeordnet ist, kann nicht signieren.
- **Unveränderlich:** Jede Signatur ist eine eigene Zeile in `tco.vs_signaturen`. Ändern oder löschen verweigert die Datenbank (Trigger); Zeitpunkt (Uhr der Datenbank) und **Hash-Kette** setzt ein Trigger. Die Kette wird beim Anzeigen und im PDF geprüft – eine an der Anwendung vorbei geänderte Zeile fällt auf. Eine neue Meinung derselben Person kommt als weitere Zeile dazu; es gilt die letzte, die früheren stehen im *Verlauf*.
- **Fassung:** Jede Signatur trägt den Fingerabdruck (SHA-256) des Protokollinhalts zum Zeitpunkt der Signatur – Kopf, Teilnahme, Tagesordnungspunkte mit Text, Beschlüssen samt Abstimmung, Aufgaben (ohne *erledigt*), Anlagen; Verantwortliche wie gespeichert. Wird das Protokoll danach geändert, steht die Signatur als „zu einer früheren Fassung“ da und zählt nicht mehr als signiert; das Mitglied wird gebeten, neu zu signieren.
- **Signierte Sitzungen** lassen sich nicht mehr löschen.
- Die **Freigabe** setzt keine Signaturen voraus; die Rückfrage zeigt den Stand („3 von 5 signiert · 2 Zustimmung, 1 Ablehnung“).

**Wo:** Abschnitt *Signaturen des Protokolls* auf der Sitzungsseite (je Vorstandsmitglied Meinung, Zeitpunkt, Kommentar; Knopf *Signieren* für das eigene Mitglied; *Verlauf*) und – für das eigene Handy – die Seite **Protokoll signieren** (`/tco/protokoll-signieren?s=<Sitzung>`). Die Sitzungsleitung (`tco.vorstand:edit`) zeigt dazu einen **QR-Code** (Beamer oder Ausdruck). Der Link trägt kein Geheimnis: Wer scannt, meldet sich an; das Protokoll sehen dort nur die Vorstandsmitglieder der Sitzung (bzw. wer die Sitzungen ohnehin lesen darf). Voraussetzung für den QR-Code ist die Adresse des Portals (`portal.url`).

**Im Protokoll (PDF)** steht vor dem Freigabevermerk der Abschnitt *Signaturen der Vorstandsmitglieder*: je Person Meinung (farbig), Zeitpunkt, Weg (QR), Kommentar, „nicht signiert“ bzw. „zu einer früheren Fassung“, dazu der Fingerabdruck der Fassung und das Ergebnis der Prüfung der Hash-Kette.

## Digitale Abstimmung je Beschluss (freiwillig)

Anwesende – Teilnehmerliste ohne *entschuldigt*/*fehlt* oder Anwesenheitsliste (QR-Code bzw. von Hand) – können während der Sitzung und im Entwurf zu jedem Beschluss **Ja**, **Nein** oder **Enthaltung** abgeben: auf der Sitzungsseite am Beschluss oder auf der Seite *Protokoll signieren* am Handy. Auch hier nur für sich selbst; je Person gilt die letzte Stimme (`tco.vs_stimmen`, nur anfügen). Ändert sich der Wortlaut des Beschlusses, zählen die vorher abgegebenen Stimmen nicht mehr.

Die Abstimmung ist ein Hilfsmittel, **keine Pflicht**: Die Zahlen im Beschluss pflegt weiter die Sitzungsleitung. Mit *Übernehmen* am Beschluss werden die digitalen Stimmen eingetragen – Stimmen von Anwesenden ohne Handy lassen sich dabei von Hand dazuzählen; das Ergebnis folgt der einfachen Mehrheit (mehr Ja als Nein, Gleichstand = abgelehnt) und lässt sich am Beschluss ändern. Im PDF steht unter dem Beschluss „Digital abgestimmt: Ja 3 (Namen) · …“.

Direkt aus dem Dialog *Neuer Beschluss* geht es per QR-Code je Beschluss, mit Kommentar und Zahlen live im Dialog: [vorstand-beschluss-qr.md](vorstand-beschluss-qr.md).

## Beschlüsse und Aufgaben im Protokoll-PDF

Beschlüsse und Aufgaben stehen wie in der Sitzungsansicht in einem **farbigen Rahmen** mit kräftigem Balken links und **Symbol**: Beschluss blau mit Haken im Kreis (Nummer, Text fett, Abstimmung grün bzw. rot nach Ergebnis), Aufgabe orange mit Kästchen (Verantwortlicher und Frist rechts in der Kopfzeile), erledigte Aufgabe grün mit abgehaktem Kästchen und Datum. Über einen Seitenumbruch läuft der Rahmen auf der nächsten Seite weiter.

## Ablage in Paperless bei der Freigabe

Mit der Freigabe wird das Protokoll-PDF (mit Signaturen) in Paperless abgelegt – Kontext **„Protokoll einer Vorstandssitzung (bei Freigabe)“** (`vorstand.protokoll`) der zentralen Zuordnung (*Administration → Schnittstellen → Paperless*). Standard:

| Feld | Wert |
|---|---|
| Titel | Sitzungsnummer, z. B. `VS 2026/06` (`{nummer}`) |
| Korrespondent | wer den Status *freigegeben* setzt – „Nachname Vorname“ seines Mitglieds, sonst Anzeigename (`{freigeber}`) |
| Datum | Tag der Sitzung, nicht der Freigabe (`{datum}`) |
| Dokumenttyp | Protokoll Vorstandsitzung |
| Custom Field | SAP = true |
| Speicherpfad | Vorstandsprotokolle |
| Tags | keine |

Weitere Platzhalter: `{titel}`, `{art}`, `{signaturen}` (Stand der Signaturen), `{verein}`, `{heute}`, `{benutzer}`, `{dokid}`. Das gilt für alle Sitzungsarten; abweichende Werte (z. B. für Generalversammlungen) über die Zuordnung.

Die Ablage läuft nach der Freigabe: Ist Paperless nicht erreichbar, **bleibt das Protokoll freigegeben**; der Fehler steht im Abschnitt *Signaturen* und **In Paperless ablegen** (Recht `tco.vorstand:approve`, `POST /vorstand/sitzungen/:id/paperless`) holt es nach. Wird eine Freigabe zurückgenommen und erneut erteilt, wird das PDF eine **neue Version desselben Dokuments** (Dokumentnummer an der Sitzung, `vs_sitzungen.paperless_id`).

## Routen

`GET /vorstand/sitzungen/:id/signaturen` (Stand, Stimmen, QR-Code, Paperless; `display`), `POST /vorstand/sitzungen/:id/signatur` (eigene Signatur; nur Anmeldung), `POST /vorstand/eintraege/:id/stimme` (eigene Stimme; nur Anmeldung), `POST /vorstand/eintraege/:id/stimmen/uebernehmen` (`edit`), `GET /vorstand/signieren?s=` (Seite fürs Handy; nur Anmeldung), `POST /vorstand/sitzungen/:id/paperless` (`approve`).
