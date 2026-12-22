# Vereinshomepage: Bausteine aus dem Portal (WordPress-Plugin „TCO Portal“)

Stand 13.12.2026 · umgesetzt (Issue #640) · Migration 193.
Gegenstück zu [Veröffentlichen](veroeffentlichen.md): Dort schickt das Portal Beiträge zur Homepage, hier **holt** die
Homepage laufende Inhalte aus dem Portal. Nichts wird doppelt gepflegt. Alle Wege im Überblick: [Datenaustausch](homepage-datenaustausch.md).

## 1. Die vier Bausteine

| Baustein | Kurzbefehl in WordPress | Was erscheint | Gepflegt in |
|---|---|---|---|
| Termine | `[tco_termine anzahl="5"]` | kommende Termine mit Haken „Auf der Vereinshomepage zeigen“: Titel, Zeit, Ort, Art, gekürzte Beschreibung | Vereinskalender |
| Mitmachen | `[tco_mitmachen]` | Knöpfe „Schnuppertraining“ und „Mitglied werden“ zu den öffentlichen Formularen des Portals | fest |
| Mannschaftsergebnisse | `[tco_ergebnisse anzahl="10" mannschaft="Herren 40"]` | entschiedene Spielberichte: Datum, Mannschaft, Begegnung, Ergebnis (`mannschaft` ist freiwillig) | Spielberichte |
| Sponsoren | `[tco_sponsoren hoehe="80"]` | Logos (oder Namen) der Sponsoren mit Haken „Auf der Vereinshomepage zeigen“, mit Link | Sponsorenverwaltung |

Öffentlich ist nur, was **zweimal** freigegeben ist: der Baustein (Schalter) und der einzelne Termin bzw. Sponsor (Haken).
Nach dem Einspielen sind alle Bausteine aus.

## 2. Einrichtung (einmalig, ca. 10 Minuten)

1. Im Portal **Veröffentlichen → Homepage-Bausteine**: Bausteine einschalten, **Plugin herunterladen** (`tco-portal.zip`).
   Dafür braucht es die Berechtigung `tco.veroeffentlichen:freigeben`.
2. In WordPress **Plugins → Installieren → Plugin hochladen**, die ZIP-Datei wählen, aktivieren.
3. In WordPress **Einstellungen → TCO Portal**: Die Adresse des Portals ist vorbelegt; nur ändern, wenn sie nicht stimmt.
4. Auf der gewünschten Seite den Block **Shortcode** einfügen und einen Kurzbefehl aus der Tabelle eintragen.

Voraussetzung: Der Server der Homepage erreicht das Portal über dessen Adresse (*Administration → Einstellungen →
Portal-Adresse*). Laufende Kosten entstehen keine.

## 3. Pflege im Portal

- **Termin:** Haken „Auf der Vereinshomepage zeigen“ im Dialog der Veranstaltung. Bei neuen Veranstaltungen und Turnieren
  ist er vorbelegt, bei Heimspielen aus nuLiga ebenfalls; bei Training, Sitzung und Arbeitseinsatz nicht. Beim Einspielen
  wurde er für kommende Veranstaltungen und Turniere gesetzt, die allen Mitgliedern offenstehen. Abgesagte Termine
  erscheinen mit dem Zusatz „(abgesagt)“.
- **Sponsor:** im Dialog des Sponsors Haken, Internetadresse und **Logo** (PNG, JPG oder WebP, höchstens 1 MB). Ohne Logo
  erscheint der Name. Nicht aktive Sponsoren erscheinen nie.
- **Ergebnisse:** kommen von selbst, sobald ein Spielbericht entschieden ist.

## 4. Datenschutz

- Keine Namen von Mitgliedern: keine Teilnehmerlisten, keine Einzelergebnisse, keine Spielernamen (die stehen in nuLiga).
- Bei Medenspielen wird die Beschreibung nicht übertragen (sie nennt Mannschaftsführer und Plätze).
- Ansprechpartner mit privaten Telefonnummern gehören nicht dazu; dafür eignet sich eine feste WordPress-Seite.

## 5. Technik

- Öffentliche Lese-Schnittstelle ohne Anmeldung: `GET /api/m/tco/homepage/termine|mitmachen|ergebnisse|sponsoren`,
  Logo unter `/api/m/tco/homepage/sponsoren/:id/logo`. Ein ausgeschalteter Baustein antwortet mit `{ "aktiv": false }`.
- Gebremst (Kern `Bremse`, 300 Aufrufe je Verbindung in 10 Minuten), 60 Sekunden im Server gemerkt, `Cache-Control` 5 Minuten.
- Das Plugin holt die Daten **serverseitig** (`wp_remote_get`) und speichert sie 15 Minuten. Gut für Suchmaschinen, kein
  JavaScript nötig. Ist das Portal nicht erreichbar, zeigt die Homepage den letzten bekannten Stand; „Zwischenspeicher
  leeren“ unter *Einstellungen → TCO Portal* holt sofort neu.
- Code: `modules/tco/server/homepage/` (`logik.ts`, `routes.ts`, `plugin.ts` mit dem Quelltext des Plugins),
  Schalter in `tco.pub_cfg` (`hp_*`), `tco.kal_events.homepage`, `tco.spo_sponsoren.homepage/homepage_link/logo`.
  Tests `server/test/tco_homepage.test.ts`.

## 6. Noch nicht enthalten

- Eigene Gestaltung je Baustein im Portal (das Aussehen bestimmt das WordPress-Theme; die Elemente tragen Klassen `tco-…`).
- Anmeldung zu einem Termin direkt auf der Homepage.
