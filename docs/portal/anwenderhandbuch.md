# Anwenderhandbuch

Seit 13.12.2026. Das Anwenderhandbuch erklärt die **Bedienung** des Portals in der Sprache der Anwender, ein Kapitel je App.
Jeder sieht nur die Kapitel zu den Apps, die er im Menü hat. Es ergänzt die Erklärvideos in **Hilfe und Videos** und ist
getrennt vom **Vereinshandbuch** (Zuständigkeiten, Abläufe im Verein, Notfallplan – `docs/tco/vereinshandbuch.md`):
Das Vereinshandbuch beantwortet „Wie läuft es im Verein?“, das Anwenderhandbuch „Wie bediene ich das Portal?“.

## Für Anwender

- **Hilfe und Videos** (`/hilfe`): oben das Band **Anwenderhandbuch** mit *Handbuch öffnen* und *Als PDF*. Bei einer Suche
  stehen passende Kapitel direkt im Band.
- **Handbuch** (`/hilfe/handbuch`): links das Inhaltsverzeichnis nach Teilen, rechts das Kapitel (Adresse
  `/hilfe/handbuch/<kapitel>`, lässt sich verschicken). Suche über Titel und Zwischenüberschriften. Auf dem Handy entweder
  Inhaltsverzeichnis oder Kapitel, mit *Inhalt* zurück.
- **Knopf „Hilfe“ in jeder App** und das **Fragezeichen** der Kopfzeile öffnen das Kapitel der App im Dialog. Gibt es zur App
  auch ein Erklärvideo, steht *Erklärvideo ansehen* im Fuß; *Ganzes Handbuch* springt ins Handbuch.
- **Portalsuche** (Kopfzeile, Startseite): findet Kapitel als Gruppe *Handbuch*.
- **Als PDF**: das ganze Handbuch, genau mit den Kapiteln, die man selbst sieht – Deckblatt im Vereinslayout, Inhaltsverzeichnis
  mit Seitenzahlen, jedes Kapitel auf einer neuen Seite, Skizzen als Kästen mit Pfeilen. Öffnet im PDF-Dialog des Portals
  (Drucken, Teilen, Herunterladen). Braucht keinen PDF-Dienst (Gotenberg).

## Kapitel schreiben

Die Kapitel sind Textdateien im Repository und werden mit dem Portal ausgeliefert. Damit hat das Handbuch immer den Stand der
laufenden Version, es gibt nichts hochzuladen. **Wer eine App ändert, passt im selben Pull Request ihr Kapitel an.**

Ordner je Modul: `modules/<modul>/anwenderhandbuch/` (TC Oberthal: `modules/tco/anwenderhandbuch/`) mit

- `inhalt.json`: Titel und Teile `{ "titel": "Anwenderhandbuch", "teile": [{ "nr": 1, "titel": "Erste Schritte", "text": "…" }] }`
- je Kapitel eine Datei `<name>.md`; die Kennung des Kapitels ist `<modul>-<name>` (z. B. `tco-meine-arbeitsstunden`).

```markdown
---
titel: Meine Arbeitsstunden
teil: 2
reihenfolge: 40
apps: /tco/meine-arbeitsstunden
fuer: Mitglieder
stand: 2026-12-13
---
Wofür ist das? Zwei Sätze ohne Fachwörter.

## So meldest du Stunden

1. Öffne **Meine Arbeitsstunden**.
2. …

## Was passiert danach?

```ablauf
Mitglied: Stunden melden
Vorstand: Meldung prüfen
```

> Hinweis in einem Kasten.

| Feld | Bedeutung |
| --- | --- |
| Soll | … |
```

| Kopf | Bedeutung |
| --- | --- |
| `titel` | wie die Kachel bzw. der Menüeintrag |
| `teil` | Nummer aus `inhalt.json` |
| `reihenfolge` | Reihenfolge im Teil (kleiner = weiter oben) |
| `apps` | Pfade der Apps, durch Komma getrennt. Leer = Kapitel für alle (z. B. Anmelden). Je App höchstens ein Kapitel |
| `sichtbar` | weitere Pfade, die nur die Sichtbarkeit steuern, nicht den Knopf „Hilfe“: Wer eine davon im Menü hat, sieht das Kapitel. Für Kapitel ohne eigene App, die nicht alle sehen sollen (Anhang Technik: nur Administratoren) |
| `fuer` | für wen, als Text („Mitglieder“, „Vorstand“) |
| `stand` | Datum der letzten inhaltlichen Änderung |

Text: `## ` Abschnitt (erscheint in der Suche), `### ` Unterabschnitt, `1. ` Schritte, `- ` Aufzählung, `> ` Hinweis, Tabellen mit
Kopfzeile, `**fett**` für die Namen von Knöpfen und Feldern, Verweis auf ein Kapitel als `[Text]`, direkt dahinter `(kapitel:tco-meine-zeiten)`,
Verweis auf eine App als `[Text]`, direkt dahinter `(/tco/meine-zeiten)`, und die **Skizze „wer ist wann dran“** als Block `ablauf` mit einer Zeile
`Rolle: Tätigkeit` je Schritt. Anderes (HTML, Adressen nach außen) bleibt Text.

**Bildschirmfotos** (seit 14.12.2026): eine eigene Zeile `![Bildunterschrift](bilder/<name>.png)` – Datei im Ordner `bilder/` neben
den Kapiteln, Name aus Kleinbuchstaben, Ziffern und Bindestrich, nur PNG. Fehlt die Datei oder ist sie kein PNG, fällt das im Test
auf. Anzeige im Handbuch mit Rahmen und Bildunterschrift (Aufnahmen ab 1000 px Breite mit halber Pixelbreite, sonst in
Originalgröße), im PDF in Satzbreite mit grauer Unterschrift. Ausgeliefert über `GET /api/hilfe/handbuch/bild/<modul>/<datei>`
(nur Angemeldete, nur Dateien aus `bilder/`). Ein Übersichtsbild vor dem ersten Abschnitt, dazu je wichtigem Dialog ein Bild im passenden Abschnitt (seit 14.12.2026, Muster: FI-Belege); die Unterschrift sagt, was
zu sehen ist, und „(Beispiel mit erfundenen Namen)“ bzw. „…, Beträge verfremdet“.

**Personen in Bildern – das Repository ist öffentlich:** Bilder werden im echten Portal aufgenommen, nachdem
`scripts/handbuch-anonym.js` in der Seite gelaufen ist (nur Anzeige, nichts wird gespeichert): `anonymisieren()` ersetzt alle
Namen aus Mitgliedern, Adressen, Benutzern und Hallenkunden durch erfundene, dazu E-Mail, Telefon, Anschrift, IBAN, Mitgliedsnummern;
`geburtsdatenVerfremden()` für Listen mit Geburtsdaten; `betraegeVerfremden()` auf Finanzseiten (Kontostände, Zahlungen,
Vergütungen, Kontonummern – nicht bei Preisen und Beiträgen, die das Kapitel erklärt). **Jedes Bild vor dem Einchecken ansehen:**
Freitexte (Spitznamen, Kunden- und Vertragsnummern in Buchungstexten), Sponsoren und Namen, die zugleich normale Wörter sind
(„Klein“, „Alt“), fängt das Skript nicht immer – dann von Hand ersetzen oder den Ausschnitt so wählen, dass die Zeilen fehlen
(z. B. Spielerdaten, Mitglieder-Analyse: nur Kopf und Kennzahlen). Aufnahme: Browserfenster etwa 1400 × 840, Ausschnitt ab
Seitentitel (ohne Kopfzeile und Lichterkette), Maus außerhalb, als PNG mit 256 Farben (bis 120 KB; Dialoge: nur der Dialog).
Seit 15.12.2026 bildet `anonymisieren()` auch Initialen-Kreise neu und ersetzt PLZ und Ort in Eingabefeldern. Eingabefelder mit
Beträgen (Dialoge „Vertrag ändern“, „Getränkerechnung“) verfremdet das Skript nicht – von Hand ändern und den Dialog danach mit
**Abbrechen** schließen. Dialoge im echten Portal nur öffnen und abbrechen, nie sichern, senden oder stornieren. Nicht aufgenommen:
Spielbericht-Einzelheiten (Gegnernamen, nuLiga-IDs, LK).
Apps, die im Portal des Vereins abgeschaltet sind (Stand 15.12.2026: Theke, Mein Verzehr, Meine Arbeitsstunden,
Arbeitsstunden verwalten, Turniere, Mannschaftsmeldung, Prozesslandschaft, Instandhaltung/Inventar, Zählerstände), werden in
einer lokalen Testinstanz mit erfundenen Daten aufgenommen (Unterschrift „Testdaten“): leere Datenbank, `npm run build`,
`node dist/server.js` mit `DATABASE_URL` darauf, `/api/setup`, Navigation des Benutzers auf Kacheln
(`PUT /api/auth/einstellungen/navigation`), erfundene Mitglieder (Namen aus der Liste des Anonymisierers) und Daten je App per
SQL oder API, Aufnahme mit Playwright (1400 × 840, Ausschnitt ab y = 78). Zeitgebundene Apps (Mannschaftsmeldung) dort über
`PUT /api/funktionen/zeitraum` ganzjährig schalten. Ohne Bild: nur die Technik-Anhänge.

**Tiefe (seit 14.12.2026, Muster `modules/tco/anwenderhandbuch/fi-belege.md`):** jedes Kapitel erklärt alle Funktionen der App – jeden Knopf im Kopf, jeden Dialog mit Feldern und Knöpfen, jede Tabellenspalte und was man in den Zellen anklicken kann. Gliederung: Die Seite auf einen Blick · Anzeigen/Filtern · Die Spalten der Tabelle (Spalte | Inhalt | Was du anklicken kannst) · Aktionen · je Knopf/Dialog ein Abschnitt · Gut zu wissen · Wenn etwas nicht klappt.

**Aufbau eines Kapitels** (Vorschlag aus dem Entwurf vom 13.12.2026): Wofür ist das? · So geht es (Schritte mit den Namen der
Knöpfe) · Was passiert danach? (mit Skizze, wenn mehrere Rollen beteiligt sind) · Gut zu wissen · Wenn etwas nicht klappt
(Tabelle Problem/Lösung). Anrede „du“ wie in den Anleitungen der Hilfe.

**Teile** (TC Oberthal): 1 Erste Schritte · 2 Mein Bereich · 3 Mithelfen · 4 Vorstandsarbeit · 5 Finanzen ·
6 Auswerten und Präsentieren · 7 Verwaltung des Portals · 8 Anhang: Technik (Aufbau, wo was eingestellt wird, Schnittstellen
und ihre Wirkung; sichtbar nur mit Administrations-Apps).

**Stand 14.12.2026:** 55 Kapitel, jede App des Menüs (Verein und Administration) hat eines; verwandte Apps teilen sich ein
Kapitel (z. B. Platz buchen und Abo-Bewerbung); die Serienbuchung ist seit 15.12.2026 Teil des Kapitels Platzverwaltung. Das ganze Handbuch als PDF hat rund 80 Seiten.

## Euroflex

Seit 21.12.2026 hat auch Euroflex (Modul `transport`) ein eigenes Handbuch nach denselben Regeln: `modules/transport/anwenderhandbuch/`,
Titel „Anwenderhandbuch Euroflex“, 10 Kapitel in 5 Teilen (Erste Schritte, Aufträge abwickeln, Posteingang, Stammdaten, Einrichtung),
jede Euroflex-App hat genau ein Kapitel, jede Funktion steht unter „Funktionen im Einzelnen“ (So geht es / Wer darf / Danach).
Der Ausdruck trägt den Firmennamen aus Firma und Bank (`transport.firma`, sonst „Euroflex“) in Standardblau; die Marke des
Deckblatts kommt vom Modul des ersten gedruckten Kapitels (`marke(modul)` in `server/src/routes/handbuch.ts`), ein Euroflex-Benutzer
bekommt also nie das Vereinslayout.

**Bilder** (98, alle mit erfundenen Firmen, Adressen und Beträgen, weil das Repository öffentlich ist): aufgenommen in einer
lokalen Testinstanz (`PORTAL_MODULES=transport`, Fenster 1760 px breit). Dazu gehören:

- Firmen und Aufträge über die API angelegt (Muster GmbH, Holzbau Lindner, Baumarkt Nord …), Wertelisten per SQL.
- Posteingang: E-Mails mit selbst erzeugten PDFs über `POST /api/m/transport/eingang/mail` geliefert (wie n8n); für „Auftrag
  daraus anlegen“ braucht der Anhang den Text eines Bestellungs-Layouts (Muster in `server/test/transport_belegerkennung.test.ts`).
- Paperless: ein kleiner Ersatzserver, der `/api/documents/`, `/api/custom_fields/` (Feld „Auftrag“) und `/api/correspondents/`
  mit erfundenen Dokumenten beantwortet, eingetragen als Anbindung „Paperless-ngx Euroflex“.
- Ablageordner: im Browser ein Ordner im Origin Private File System (`navigator.storage.getDirectory()`) mit erfundenen Dateien,
  als Ordner des Benutzers in der IndexedDB `portal-euroflex` gemerkt – so zeigen Auftrag und Druckvorschau „Gespeichert im
  Ablageordner“.
- Bilder als PNG mit 256 Farben, höchstens 1600 px breit.
- Ändert sich der Kopf oder die Leiste der Auftragsliste, auch die Übersichtsbilder neu aufnehmen: `auftraege-liste`, `-spalten`,
  `-auswahl`, `-monat`, `-baum`, `-filter`, `rechnung-liste`, `start-ablauf` (zuletzt 31.12.2026).
- Kapitel „Portal aktualisieren (Portainer)“ (`update-*.png`): eigener Test-Portainer, siehe [portal-aktualisieren.md](portal-aktualisieren.md).

## Prüfung

`server/test/handbuch_regeln.test.ts` (ohne Datenbank) prüft das Format und jedes ausgelieferte Kapitel: lesbar, mit Inhalt und
Zwischenüberschrift, jede App steht im Menü (`modules/tco/web/index.ts`, Verwaltung aus `web/src/shell/core.tsx`), höchstens ein Kapitel je App,
Verweise haben ein Ziel. Für Euroflex prüft derselbe Test die Kapitel gegen das Menü `modules/transport/web/index.ts`
(jede `/transport/`-App genau ein Kapitel, jedes Kapitel mit Bild) und dass Verein und Euroflex zusammen getrennte Teile behalten. Eine **Sperrklinke** zählt die Apps im Menü ohne Kapitel (`OHNE_KAPITEL_HOECHSTENS`, Start 68, seit
14.12.2026 **0**): Eine neue App ohne Kapitel lässt den Test scheitern – dann das Kapitel schreiben, nicht die Zahl erhöhen. Dazu `server/test/handbuch.test.ts` (API, PDF) und
`e2e/tests/handbuch.spec.ts` (Oberfläche).

## Technik

| Teil | Ort |
| --- | --- |
| Format, Lesen der Dateien | `server/src/lib/handbuch.ts` |
| PDF (pdfkit, ohne Gotenberg) | `server/src/lib/handbuch-pdf.ts` |
| API | `server/src/routes/handbuch.ts`: `GET /api/hilfe/handbuch` (Inhalt ohne Text), `GET /api/hilfe/handbuch/kapitel/:id`, `GET /api/hilfe/handbuch/pdf?kapitel=a,b` – für jeden Angemeldeten |
| Ordner und Druckfarbe je Modul | `ServerModule.anwenderhandbuch` (`server/src/module.ts`); TC Oberthal: Vereinsorange und weißes Logo (`modules/tco/server/index.ts`) |
| Wer sieht was, Kapitel zur Seite | `web/src/handbuch.ts`, bereitgestellt in `web/src/hilfeKontext.tsx` |
| Anzeige, Dialog am Knopf „Hilfe“ | `web/src/components/Handbuch.tsx`, `HilfeZurSeite` in `web/src/components/HilfeVideos.tsx` |
| Seite | `web/src/pages/HandbuchPage.tsx`, Band in `web/src/pages/HilfePage.tsx`, Styles `portal-hb__…` in `web/src/components/hilfe.css` |

**Sichtbarkeit:** wie bei den Erklärvideos entscheidet die Oberfläche nach dem Menü. Die Texte erklären nur die Bedienung und
sind nicht vertraulich; die API liefert jedem Angemeldeten alle Kapitel.

## Offen

- Kapitel fachlich gegenlesen lassen (Vorstand, Kassenwart, Sportwart), besonders Abläufe, die die Kapitel aus der Doku
  zusammenfassen.
- Bildschirmfotos in Kapiteln, automatisch aus den Browsertests aufgenommen.
- Euroflex-Kapitel von der Disposition und Buchhaltung gegenlesen lassen.
- Eigener Vereinshinweis je Kapitel, im Portal pflegbar.
- Die bisherigen Anleitungen in `docs/anleitung` (Anmelden für Hallenbucher, Halle buchen) als Kapitel übernehmen.
