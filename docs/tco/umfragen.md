# Umfragen (Mitglieder → Umfragen, Mein Bereich → Meine Umfragen)

Issue #686, Stufe U1 (16.12.2026). Der Vorstand fragt Mitglieder, Gruppen oder Benutzerrollen nach ihrer Meinung – **namentlich** oder
**anonym**. Konzept und Mockup: Projektdateien `Konzepte/umfragen-686/`.

## Ablauf

1. **Entwurf** (`/tco/umfragen`, Recht `tco.umfragen:edit`): Titel, Einleitung, letzter Tag zum Antworten, Empfänger wie im Rundschreiben
   (gemeinsame Komponente `modules/tco/web/rundschreiben/EmpfaengerAuswahl.tsx`, Ermittlung `rundschreiben/empfaenger.ts`), Einstellungen,
   Fragen (Einfach-/Mehrfachauswahl, Skala 1–5, Ja/Nein, Freitext; höchstens 40 Fragen, 20 Antwortmöglichkeiten).
2. **Starten**: Fragen werden festgeschrieben (`fragenSaeubern`), je Person eine Zeile in `tco.umfrage_teilnahme` (Mitglied bzw. Benutzer ohne
   Mitgliedschaft, Adresse aus der Empfängerermittlung – bei Minderjährigen die der Eltern). Danach im Hintergrund je E-Mail-Adresse eine
   Einladung (Mailtext `umfrage.einladung`) mit einem persönlichen Link je Person (`/umfrage?k=…`, gespeichert nur der SHA-256 in
   `tco.umfrage_zugang`; jede E-Mail bringt einen neuen Schlüssel, ältere bleiben gültig). Mit Portalzugang zusätzlich Glocke
   (`benachrichtigen`, Schlüssel `umfrage:<id>`) und Push `tco:UMFRAGE` – auch an die Benutzer der Eltern (`adrnrkih`).
3. **Antworten** über den Link (öffentliche Seite, Funktion `tco.umfragen.link`) oder unter *Meine Umfragen* (Recht `tco.umfragemein:edit`,
   Schlüssel `m-<Teilnahme-Nr.>`, eigene Teilnahmen und die der Kinder, für die man zahlt). Prüfung in `antwortPruefen` (Pflichtfragen,
   Optionsnummern, Freitext ≤ 2.000 Zeichen).
4. **Job** `tco.umfragen.lauf` (stündlich): Einladungen nachholen (höchstens 3 Versuche je Person), Erinnerung 3 Tage vor dem Ende
   (`umfrage.erinnerung`, nur an Personen ohne Antwort, je Umfrage einmal), Umfragen nach der Frist auf `BEENDET` setzen.
   Von Hand: *Erinnern*, *Vorzeitig beenden* (setzt die Frist auf gestern).

## Anonymität

- Teilnahme (wer) und Antwort (was) liegen getrennt: `tco.umfrage_antworten.teilnahme_id` und `eingegangen_am` bleiben leer, die Id ist eine
  Zufalls-UUID. `umfrage_teilnahme.beantwortet_am` bleibt leer.
- Kein Änderungsbeleg (`core.audit_trigger`) auf den Umfragetabellen; die Antwort wird ohne `withChange` gespeichert.
- Ergebnis anonymer Umfragen **erst nach dem Ende** und erst ab der Mindestzahl (Vorgabe 5) – auch für den Vorstand (`ergebnisSicht`). Grund:
  Da die Teilnahme bekannt ist, würde der Unterschied zweier Zwischenstände verraten, was die zuletzt Antwortenden gewählt haben.
- Die Teilnehmerliste zeigt bei anonymen Umfragen nicht, wer schon geantwortet hat (nur die Zahl). Freitexte sieht nur der Vorstand,
  anonym in zufälliger Reihenfolge; der Export (CSV) ist anonym ohne Namen und gemischt.
- Grenze: Wer direkten Zugriff auf die Datenbank hat, kann Teilnahme und Antwort über die Transaktion (`xmin`) bzw. die Reihenfolge der
  Zeilen zusammenführen. Das Portal selbst zeigt die Verbindung nirgends. Der Hinweis an die Teilnehmer lautet deshalb „Der Vorstand sieht
  nicht, was du antwortest“.

## Sichtbarkeit des Ergebnisses

| | Vorstand (`tco.umfragen:display`) | Teilnehmer |
| --- | --- | --- |
| namentlich | laufend, mit Namen und Freitexten | nach dem Ende, ohne Freitexte, wenn „Teilnehmer sehen das Ergebnis“ |
| anonym | nach dem Ende ab der Mindestzahl, mit Freitexten | wie Vorstand, ohne Freitexte, wenn eingestellt |

## Technik

- Migration `modules/tco/server/migrations/210_umfragen.sql` (Tabellen `tco.umfragen`, `umfrage_teilnahme`, `umfrage_zugang`, `umfrage_antworten`;
  Rechte vorbelegt: `tco.umfragemein:edit` für Rollen mit `tco.meinedaten:edit`, `tco.umfragen:display/edit` für Rollen mit `tco.rundschreiben:edit`).
- Server `modules/tco/server/umfragen/` – `logik.ts` (Rechenteil ohne Datenbank), `daten.ts`, `versand.ts`, `routes.ts`.
- Oberfläche `modules/tco/web/umfragen/` – `Umfragen.tsx` (Vorstand), `MeineUmfragen.tsx`, `UmfrageLink.tsx` (öffentlich), `Ausfuellen.tsx` (gemeinsam).
- Test `server/test/tco_umfragen.test.ts`. Handbuch: Kapitel `umfragen.md` und `meine-umfragen.md`.

## Nicht in U1 (Vorschlag für die nächsten Stufen)

- **U2:** Terminumfrage mit „Termin festlegen → Vereinskalender“, Vorlagen, Ergebnis als Folie für die Vorstandssitzung.
- **U3:** Live-Umfrage per QR-Code in der Mitgliederversammlung (Technik wie die QR-Abstimmung der Vorstandssitzungen).
- Aufteilung des Ergebnisses nach Gruppen: bewusst nicht gespeichert, weil sie anonyme Antworten in kleinen Gruppen erkennbar machen würde.
