# Startseite, Navigation und Suche (#646)

Stand 16.12.2026. Ziel: Mitglieder und Vorstand finden alles von der Startseite aus, auf dem Handy ohne Seitenleiste.

## Begrüßung „Hallo Vorname“

Der Vorname kommt vom Server (`/api/auth/me`, `user.vorname`):

1. aus dem zugeordneten Mitglied bzw. Hallenkunden (Modul `vorname`),
2. sonst aus dem Anzeigenamen (`server/src/lib/name.ts`): „Laub, Torsten“ → Torsten, „Torsten Laub“ → Torsten,
   „Dr. Mia Matchball (Jugend)“ → Mia.

## Persönliche Einstellungen je Benutzer

Tabelle `core.benutzer_einstellungen` (Migration 030), gilt auf allen Geräten. Erlaubte Schlüssel stehen mit Schema und
Vorgabe in `server/src/lib/benutzerEinstellungen.ts` – unbekannte Schlüssel oder Werte lehnt der Server ab.

- Lesen: mit `/api/auth/me` (`einstellungen`), in der Oberfläche `einstellung()` / `useEinstellung()` aus `web/src/benutzerEinstellungen.ts`
- Schreiben: `PUT /api/auth/einstellungen/:schluessel` mit `{ wert }`, in der Oberfläche `einstellungSetzen()`

Neue Einstellung: Schlüssel in beiden Dateien ergänzen (Server: Schema und Vorgabe, Oberfläche: Typ und Vorgabe).

| Schlüssel | Werte | Zweck |
|---|---|---|
| `navigation` | `auto` (Vorgabe), `kacheln`, `leiste` | Navigation über Kacheln oder Seitenleiste |
| `arbeitsvorrat.gesehen` | Liste von Schlüsseln oder `null` | bekannte Einträge für den Hinweis „n neu“ am Menüeintrag „Start“ |

## Navigation: Kacheln oder Seitenleiste

Benutzermenü (Avatar) → **Navigation**:

- **Automatisch** (Vorgabe): Handy und Tablet bis 900 px nur Kacheln, am Rechner mit Seitenleiste
- **Immer Kacheln**: auch am Rechner ohne Seitenleiste
- **Immer Seitenleiste**: wie bisher, auf dem Handy eingeklappt

Ohne Seitenleiste steht in der Kopfzeile der Knopf **Start** (Haus, mit der Zahl neuer Einträge im Arbeitsvorrat), das Logo
führt ebenfalls zur Startseite. Das Menüsymbol öffnet die Seitenleiste bei Bedarf kurz, nach der Auswahl ist sie wieder weg.

## Gelesen bleibt gelesen

„gelesen“ im Arbeitsvorrat wird je Benutzer gespeichert (`core.arbeitsvorrat_gelesen`) mit einer Prüfsumme des Inhalts:
Ändert sich der Eintrag, erscheint er wieder. Einträge, deren Text sich jeden Tag von selbst ändert (Hochrechnungen,
`datum: heute`), geben mit `Aufgabe.stand` an, was wirklich als Änderung zählt – z. B. Budget überschritten: Jahr und Plan,
Zähler-Jahresziel: Jahr, Ziel und letzte Ablesung, offene Miete: offener Betrag.

Ein Prüftest (`server/test/startseite_name.test.ts`) verlangt `stand` an jedem Eintrag mit `datum: heute`.

Der Hinweis „n neu“ am Menüeintrag „Start“ merkt sich die bekannten Einträge ebenfalls auf dem Server (Einstellung
`arbeitsvorrat.gesehen`), nicht mehr im Browser – auf dem zweiten Gerät ist also nichts „neu“, was man schon gesehen hat.

## Suche (Kopfzeile bzw. Startseite)

Wo das Suchfeld steht (Issue 671, Stand 11.12.2026):

- **Rechner und Tablet quer (ab 901 px):** in der Kopfzeile links der Glocke, auf jeder Seite. Die Treffer klappen unter
  dem Feld auf; Klick daneben oder Seitenwechsel schließt sie. **Strg+K** (Mac: Cmd+K) oder **/** springt von überall ins Feld.
  Das Feld klappt nie zur Lupe ein. Mindestbreite 25rem, bis 1024 px 12rem (`web/src/styles.css`, Variable
  `--_ui5_shellbar_search_field_width`) – ist sie zu groß, hält die UI5-ShellBar die Zeile für übervoll und legt das Feld
  über die ganze Kopfzeile.
- **Handy und Tablet hochkant (bis 900 px):** wie bisher auf der Startseite unter der Begrüßung (Wunsch Torsten: auf
  Mobilgeräten bleibt die Suche, wo sie ist). Die Kopfzeile ist dort mit Logo, Glocke, Hilfe, Start und Avatar schon voll.
  Die Grenze ist dieselbe wie bei „Navigation: automatisch“ (`BREITE.tablet` aus `web/src/geraet.ts`).

Eine Komponente für beide Orte: `web/src/components/PortalSuche.tsx` (`ort="kopf"` in `shell/Shell.tsx` als `searchField`
der ShellBar, `ort="start"` in `pages/HomePage.tsx`). Ab zwei Zeichen, Enter öffnet den ersten Treffer, Esc leert das Feld
(zweites Esc schließt die Treffer).

| Was | Woher | Wer sieht es |
|---|---|---|
| Apps (Name, Stichwörter, Bereich; z. B. „Berechtigungen“ → Rollen, Rollenmatrix, Benutzer – Feld `stichworte` am Menüeintrag) | Menü des Benutzers, im Browser | wer die App im Menü hat |
| Erklärvideos und Anleitungen, Vereinsdokumente | Hilfe, im Browser | wie in „Hilfe und Videos“ |
| Mitglieder (Name, Nummer, Ort) | Modul tco | `tco.mitglieder:display` |
| Vorstandssitzungen, Beschlüsse, Vorstandsthemen | Modul tco | `tco.vorstand:display` |
| Aufgaben (Titel, Beschreibung, Verantwortlich; öffnet die Aufgabe) | Modul tco | `tco.vorstand:display` alle, `tco.vorstand:helfer` nur die eigenen (Meine Aufgaben) |
| Rechnungen (Nummer JJJJ_nnn, auch „2026/052“ oder „2026-052“; öffnet die Rechnung in der App „Rechnungen verwalten“) | Modul tco | `tco.halle:display` |
| Hallenbenutzer ohne Mitgliedschaft (Namen aus Buchungen und Rechnungen) | Modul tco | `tco.halle:display` |
| Schadensmeldungen | Modul tco | `tco.instandhaltung:display` |
| Inventar | Modul tco | `tco.inventar:display` |
| Sponsoren (öffnet den Sponsor direkt, `?id=`) | Modul tco | `tco.sponsoren:display` |

Fachobjekte liefern die Module über `ServerModule.suche(req, begriff)` (Kern: `server/src/lib/suche.ts`,
`GET /api/suche?q=`); jede Quelle prüft das Leserecht ihrer App und liefert höchstens 8 Treffer. Gesucht wird „enthält“
in Namen, Nummern und Titeln, kein Volltext in Paperless. Eine Quelle, die scheitert, nimmt den anderen nichts weg
(„Nicht durchsucht: …“). Neue Quelle: im Modul `suche` ergänzen, mit `can(req, <Leserecht>)` davor.

**Laufzeit (#693):** Alle Quellen laufen parallel, je höchstens 8 Treffer; die Antwort dauert so lange wie die langsamste
Quelle. „Enthält“ (`ilike '%…%'`) nutzt keinen normalen Index, Buchungen und Rechnungen werden also ganz gelesen. Bei
einigen zehntausend Zeilen sind das wenige Millisekunden; erst ab mehreren hunderttausend Zeilen lohnt ein
Trigramm-Index (`pg_trgm`). Die Oberfläche fragt erst nach einer Tipp-Pause von 250 ms und ab 2 Zeichen.

Tests: `server/test/startseite_suche.test.ts`, `server/test/benutzer_einstellungen.test.ts`, Browser `e2e/tests/startseite.spec.ts`.

## Kacheln selbst anordnen: ziehen, Ordner, ausblenden (16.12.2026)

Wunsch Torsten: Kacheln innerhalb der Bereiche selbst anordnen und gruppieren, **ohne Bearbeiten-Knopf**, alles per Drag &
Drop, zwei Kacheln zusammengelegt ergeben einen benannten Ordner (wie auf dem Handy-Homescreen). Konzept und Mockups:
Projektordner `Konzepte/kacheln-anordnen/` (Variante A, Bilder 11–16).

- **Behälter**: jede Kachelgruppe ordnet man für sich – `Favoriten`, die losen Apps eines Bereichs (`TC Oberthal`) und
  jede Gruppe (`TC Oberthal/Vorstand`). Gleiche Kennungen wie der Rücksprung (`startRuecksprung.ts`). Zwischen Gruppen
  oder Bereichen wird nicht verschoben (dafür gibt es die Favoriten).
- **Einstellung** `startseite.anordnung` (je Benutzer, alle Geräte): `{ [behaelter]: { reihe: (pfad | {ordner, name, apps})[], aus: pfad[] } }`.
  Nur Pfade, keine Rechte: Rechte und Funktionsschalter wirken vorher, weggefallene Apps fallen heraus, neue hängen hinten an.
  Ein Behälter in Standardordnung wird nicht gespeichert. Schema mit Grenzen in `server/src/lib/benutzerEinstellungen.ts`.
- **Regeln** ohne Oberfläche: `web/src/anordnung-regel.ts` (anordnen, zusammenlegen, ausOrdner, ordnerAufloesen,
  ausblenden/einblenden …), Tests `server/test/startseite_anordnung.test.ts`.
- **Oberfläche** `web/src/components/KachelAnordnung.tsx`:
  - Maus: Ziehen ab 8 px, sonst Klick. Handy: 500 ms drücken → Wackelmodus (`.portal-anordnung--wackeln`, `touch-action: none`),
    Wischen rollt weiter. Ende mit „Fertig“ oder Tippen auf freie Fläche.
  - Ziel unter dem Zeiger: mittleres Drittel einer Kachel = Ordner, sonst vor/hinter. Geist-Kachel als Popover (liegt auch über dem Ordner-Dialog).
  - Ordner-Dialog: Name im Kopf, Kachel aus dem Dialog ziehen = herausnehmen.
  - Rechtsklick/Kontextmenü-Taste (Handy: Antippen im Wackelmodus): Nach vorn/hinten, In Ordner legen, Ausblenden, Ordner öffnen/umbenennen/auflösen.
  - Jede Änderung mit „Rückgängig“ (8 s); Fuß der Startseite: ausgeblendete Apps einblenden, „Standardordnung“.
- **Seitenleiste** (`navAnordnen`, `behaelterEintraege` in `web/src/shell/nav.ts`): gleiche Reihenfolge, Ausgeblendete fehlen.
  Ordner werden aufklappbare Einträge, wo die Seitenleiste eine Ebene frei hat (Favoriten, lose Apps eines Bereichs); in
  Gruppen stehen die Apps eines Ordners an seiner Stelle (UI5 SideNavigation kennt nur zwei Ebenen unter der Gruppe).
- Die Suche findet ausgeblendete Apps weiter. Browser-Test: `e2e/tests/startseite.spec.ts` (Kachel auf Kachel ziehen).
