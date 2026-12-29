# Vereinskalender

fertig: Veranstaltungen ankündigen, An- und Abmeldung, (**Online-Teilnahme:** Feld *Online-Teilnahme (Link, z. B. Teams-Meeting)* – nur https; in der Liste „online“ mit Video-Symbol, im Detail die grüne Leiste mit *Teams-Meeting beitreten*; sehen alle, die die Veranstaltung sehen; Massenanlage und nuLiga-Abgleich lassen den Link unverändert; bei Vorstandssitzungen auch über die Kopfdaten der Sitzung gepflegt), (**Familientermine immer dabei:** die ganze Familie – gleicher Zahler oder Familienverknüpfung – sieht die Veranstaltungen aller ohne Umschalten und meldet sich gegenseitig an), (**Einladungslink:** in der Veranstaltung **Einladen** – Link `/tco/kalender?veranstaltung=<id>` kopieren, teilen oder per E-Mail an die Mitglieder senden, für die die Veranstaltung gilt (alle oder nur die ohne Rückmeldung; je E-Mail-Adresse eine Nachricht, Text im Dialog änderbar und unter *Einstellungen → E-Mail-Texte* vorbelegbar). Der Link gewährt nichts: an- und abmelden kann sich nur, wer angemeldet ist – nach der Anmeldung geht es direkt zur Veranstaltung; wer keinen Zugang hat, registriert sich auf der Anmeldeseite auf dem üblichen Weg und landet bei der ersten Anmeldung einmal auf der Veranstaltung (`web/src/anmeldeziel.ts`). Empfänger ohne Zugang erhalten den Hinweis auf die Registrierung; `GET/POST /kalender/:id/einladung`, Verlauf in `tco.kal_einladungen`) (**Familiensicht:** Schalter im Kalender, sobald Personen über das Mitglied zahlen – zeigt die Veranstaltungen aller verknüpften Personen; statt *Dabei / Nicht dabei* eine Mehrfachauswahl der Personen, für die die Veranstaltung gilt, mit **Alle** und **Keiner** – Gewählte sagen zu, die übrigen ab; `GET /kalender?familie=1`, `POST /kalender/:id/rueckmeldung-familie`) (**Löschen** nur, solange niemand angemeldet ist – Zusage oder „vielleicht“ –, und erst nach Bestätigung; die Massenlöschung lässt Veranstaltungen mit Anmeldungen stehen und nennt sie), Gruppen/Mannschaftsplanung, Liste und Monatsansicht (Farbmuster je Art im Monatsraster mit Legende: Mannschaft / Spieltag grau mit weißer Schrift, Veranstaltung gelb mit fetter schwarzer Schrift und schwarzem Rand, Training grün, Turnier blau, Arbeitseinsatz orange, Sitzung violett; ein Punkt zeigt die eigene Rückmeldung), (**Tagesansicht:** dritter Umschalter **Tag** neben Liste und Monat – ganztägige und mehrtägige Termine als Band oben, darunter ein Stundenraster 8–22 Uhr, das sich für frühere oder spätere Termine verlängert; überschneidende Termine nebeneinander in Spalten, rote Linie für die aktuelle Uhrzeit, gleiche Farben und Legende wie im Monat; Blättern tageweise, **Heute** springt auf heute; in der Monatsansicht öffnet die Tageszahl den Tag; lädt `GET /kalender?von=<tag>&bis=<tag>`), Filter, Kopierfunktion.

**Massenanlage** („Mehrere anlegen“): Spielplan als Text einfügen (Tabulator, „|“ oder Tabelle aus der Zwischenablage; Hinweis im Dialog: „Prompt in Claude nach Screenshot bei STB.LIGA.NU => Teile mir diesen Screenshot in Spalten auf“), im Dialog eingebettete, aufklappbare Anleitung in sechs Schritten mit Bildern (`modules/tco/web/kalender/anleitung/`), Aufbereitung als Tabelle mit Filtern (Suche, Liga, nur künftige) und Massenbearbeitung (Titel, Ort, Art, Gruppe, Dauer, Anmeldung), danach Freigabe und Anlegen mit Protokolltabelle. Zuordnung: Titel = Präfix + Liga, Art = Mannschaft / Spieltag, Ort = Halle | Platz, Beginn = Datum und Uhrzeit, Beschreibung = Heim – Gast und Spiel-Nr., Gruppe = passende Mitgliedergruppe zur Liga.

Gleiche Veranstaltungen (Titel und Beginn) werden nicht doppelt angelegt. `POST /kalender/masse/vorschau`, `POST /kalender/masse`, Textlogik in `modules/tco/server/kalender/spielplan.ts`; Berechtigung `tco.kalender:edit`. Veranstaltungen für Gruppen: Rückmeldungen gibt es nur für Mitglieder dieser Gruppen (und ihrer Untergruppen) – Mitglieder melden nur sich selbst, Organisatoren tragen nur für Mitglieder der Gruppen ein; andere Personen sind in der Auswahl ausgeblendet (`GET /kalender/pflege/mitglieder?event=<id>`). **Tabelle** (Reiter „Tabelle“, `tco.kalender:edit`): alle Veranstaltungen flach, Suchfeld über alle Textspalten (jedes Wort muss vorkommen), Filter und Sortierung je Spalte, Mehrfachauswahl, Massenbearbeitung (Titel, Ort, Art, Gruppe, Anmeldung; `POST /kalender/masse/aendern`), Massenlöschung der Auswahl mit Sicherheitsabfrage („Auswahl löschen“; `POST /kalender/masse/loeschen`) und Regelwerk „Text in Spalte => Gruppe“ (Spalte Titel, Beschreibung oder Ort enthält Text → Standardzuordnung zu einer Gruppe; erste passende Regel gilt; `GET/PUT /kalender/regeln`, `POST /kalender/regeln/anwenden` mit `ids`, `ueberschreiben`, `simulation`; Migration `044_kal_event_regeln.sql`).

Das Regelwerk schlägt auch bei „Mehrere anlegen“ die Gruppe vor. Monatsraster: Einträge größer, bis zu zwei Zeilen. **Gruppen / Mannschaften** (Reiter, `tco.kalender:edit`): derselbe Baum im Layout der App „Mitgliedergruppen“ (Komponente `GruppenBaum`, eingebettet) – Suche, „Mitglieder anzeigen“, Auf-/Zuklappen, Spalten Gruppe/Mitglied, Rolle, Mitglieder, Aktionen (Mitglieder aufnehmen mit Filtern, Untergruppe anlegen, ändern/verschieben, löschen, Ziehen und Ablegen). `tco.kalender:edit` darf dafür die Pflege-Endpunkte `/gruppen` nutzen; Regelwerk und Neu berechnen bleiben `tco.gruppen:edit` vorbehalten (`GET /gruppen` liefert `regelwerk`). **Einfache Ansicht** (nur `tco.kalender:anmelden`, ohne Pflegerecht): keine Reiterleiste, Zeitraum-Navigation und Filter eingeklappt, Liste der nächsten 12 Monate ab heute; „Ansicht & Filter“ blendet sie ein, „Einklappen“ kehrt zurück.

**Weitere Personen:** Bei Veranstaltung und Arbeitseinsatz kann jedes Mitglied angeben, wie viele weitere Personen es mitbringt (in der Liste neben „Dabei“ und im Detail; bei den übrigen Arten nur mit Schalter „Weitere Personen anmeldbar“). Sie zählen in der Teilnehmerzahl und gegen die Höchstzahl mit (`begleitung_moeglich` je Veranstaltung) **Links in der Beschreibung** sind anklickbar und öffnen in einem neuen Tab (z. B. „Anfahrt: Google Maps“ bei Auswärtsspielen; `web/src/components/LinkText.tsx`, Logik `linkTeile.ts`, Test `server/test/link_text.test.ts`)

**Warteliste** (Migration `153_kal_warteliste_gebuehr_helfer.sql`, Regeln `modules/tco/server/kalender/regeln.ts`): Ist eine Veranstaltung mit Höchstzahl ausgebucht, führt eine Zusage nicht mehr zur Fehlermeldung, sondern auf die **Warteliste** (Rückmeldung `WARTELISTE`, Knopf *Auf die Warteliste*; die eigene Platznummer steht am Knopf und im Dialog). Wird ein Platz frei – Absage, „vielleicht“, gelöschte Rückmeldung, weniger Begleitpersonen, mehr Plätze oder keine Begrenzung mehr –, rücken Wartende **in der Reihenfolge ihrer Anmeldung** automatisch nach (`nachruecken` in `logik.ts`); wer mit seinen Begleitpersonen nicht mehr hineinpasst, wird übersprungen und bleibt vorn. Nachgerückte bekommen eine Push-Nachricht (*Von der Warteliste nachgerückt*, abwählbar). Wer schon zugesagt hat und mehr Begleitpersonen anmelden will, als frei sind, behält seinen Platz – die Änderung wird abgelehnt. Nach dem Ende oder einer Absage der Veranstaltung rückt niemand mehr nach. Die Pflege kann Mitglieder auch von Hand auf die Warteliste setzen; Veranstaltungen mit Wartenden lassen sich nicht löschen.

**Helferplan:** Im Dialog der Veranstaltung legt die Pflege **Aufgaben bzw. Schichten** an (Titel, Zeit als freier Text, Zahl der gesuchten Helfer; `PUT /kalender/:id/helfer`, Tabellen `tco.kal_helfer_aufgaben`, `tco.kal_helfer`). Mitglieder, für die die Veranstaltung gilt, tragen sich mit *Ich helfe* selbst ein und wieder aus (`POST /kalender/:id/helfer/:aufgabe`); ist eine Aufgabe besetzt, lehnt das Portal weitere Einträge ab. Die Pflege trägt auch andere Mitglieder ein. Namen der Eingetragenen sehen Mitglieder nur, wenn die Veranstaltung „Mitglieder sehen, wer zugesagt hat“ erlaubt, sonst nur die Zahl.

**Teilnahmegebühr:** Je Veranstaltung ein **Betrag je Person** (Begleitpersonen zählen mit) und ein **Erlöskonto** aus dem Kontenstamm; die Gebühr steht in Liste und Dialog. Nach der Veranstaltung **stellt** der Kassenwart (Recht `tco.soll:edit`) die Gebühren im Dialog: je Zusage entsteht eine sonstige Forderung (`tco.soll_forderungen`, Quelle `VERANSTALTUNG`), die der nächste Lauf unter *Finanzen → Sollstellungen* (Haken *Sonstige Forderungen*) als Position „Teilnahme <Titel>“ einzieht – siehe [Sollstellung](sollstellung.md). Solange die Anmeldung läuft, geht das nur mit ausdrücklicher Bestätigung. Sagt jemand nach dem Stellen ab oder ändert die Begleitung, zeigt der Dialog die Abweichung; die Forderung lässt sich **zurücknehmen**, solange sie in keinem Lauf steht. Hier wird nichts gebucht – gebucht wird mit der Verbuchung des Laufs in FI.

Tests: `server/test/tco_kalender_regeln.test.ts` (Nachrücken, Gebührenplan), `server/test/tco_kalender.test.ts` (Warteliste, Helferplan, Teilnahmegebühr).

## Fahrgemeinschaft in der Teilnehmerliste (19.12.2026) → Seitenleiste „Anfahrt“ (20.12.2026)

Seit 20.12.2026 steht die Fahrgemeinschaft nicht mehr in der Teilnehmerliste, sondern als Seitenleiste **Anfahrt** rechts im
Termin (`Anfahrt` in `Fahrgemeinschaft.tsx`, Dialog dann `DIALOG_BREITE.XL`, Raster `.portal-kal__mit-seite`). Unter
Tablet-Breite (`useKlein(BREITE.tablet)`) steht die Fahrgemeinschaft direkt im Termin über der Teilnehmerliste (`.portal-fg-handy`);
die Route ist dort eine Zeile, die Karte und Zeiten in einem eigenen Dialog öffnet. (Bis 20.12. nachmittags war es eine Zeile
„Anfahrt“ mit eigenem Dialog – Torsten fand die Fahrgemeinschaft auf dem Handy nicht mehr, zumal die Zeile seit der Route nur noch
die Fahrzeit nannte.) Autos sind kompakt: je Sitz ein Kreis (Kürzel, „+“ zum Mitfahren, gestrichelt frei). Die Namen der
Teilnehmerliste sind nach `fahrtArt` eingefärbt (Mitglieder: nach Name, Pflege: nach Adressnummer mit Kennzeichen je Zeile).
Ursprünglich (19.12.):

Die Fahrgemeinschaft (Issue #807, Migration 217) stand bisher als Textliste ganz unten im Termin. Jetzt steht sie in der
Teilnehmerliste direkt unter „Meine Rückmeldung“ (`web/kalender/Fahrgemeinschaft.tsx`, eingebunden in `Kalender.tsx`):

- je Auto eine Karte: Fahrer blau mit Auto-Symbol, Mitfahrer grün mit Person, freie Plätze gestrichelt („+ Mitfahren“),
  Abfahrt, Treffpunkt und Notiz; darunter „Noch ohne Fahrt“ (orange) und „Kommt selbst“ (grau). Die Kopfzeile der
  Teilnehmerliste nennt Autos, freie Plätze und wie viele noch ohne Fahrt sind.
- Hinweis „Wie kommst du hin?“ für Zugesagte ohne Fahrt: **Ich fahre**, **Ich fahre mit …**, **Komme selbst**.
- **Komme selbst** (Migration 232, `tco.kal_fahrt_selbst`, Quelle `kalender_selbst` in der Datenauskunft): schließt
  vom Job-Hinweis „noch keine Mitfahrt“ aus; Fahren oder Mitfahren hebt es auf und umgekehrt.
  `POST /kalender/:id/fahrten/selbst { an, adrnr? }` – andere nur Mannschaftsführer/Pflege.
- `GET /kalender/:id/fahrten` liefert `ohne` und `selbst` jetzt allen, die die Teilnehmerliste sehen dürfen
  (`teilnehmer_sichtbar` oder Mannschaftsführer/Pflege), damit alle sehen, wer noch eine Fahrt braucht.
- Mannschaftsführer und Pflege tippen einen orangen Namen an und wählen im Popover ein Auto oder „kommt selbst“.
- Ohne Anmeldung (keine Teilnehmerliste) steht die Fahrgemeinschaft als eigener Abschnitt unter der Rückmeldung.

## Route zum Spielort (20.12.2026)

Oben in der Anfahrt steht bei fremden Spielorten die Route vom Clubhaus (eigener Spielort) zum Spielort (`web/kalender/Route.tsx`,
`server/kalender/route.ts`, Migration 236):

- `GET /kalender/:id/route` → Start/Ziel, km, Minuten, Linie, `beginn`, `da_sein` (Beginn − `kal_fahrt_cfg.vorlauf_minuten`, Standard 30),
  `losfahren` (Da sein − Fahrzeit), Google-Links (ab Clubhaus, ab Standort). `null` bei Heimspiel/ohne Koordinaten.
- Fahrzeit: freier OSRM-Server der FOSSGIS (`https://routing.openstreetmap.de/routed-car/route/v1/driving/…`, ohne Konto/Schlüssel;
  Anbindung `tco.routen`, Reiter „Route“, nur für eine andere OSRM-Adresse), gespeichert in `tco.spielort_route` (180 Tage, also kaum
  Last – Nutzungsregeln: geringe Last, eigener User-Agent, Quellenangabe „Route: OSRM/FOSSGIS“ unter der Karte). Fehlen Koordinaten, sucht
  Nominatim die Adresse (`tco.spielort_geocode`). Bei Fehler: Schätzung Luftlinie × 1,3 bei 60 km/h (`quelle = SCHAETZUNG`, „ca.“,
  gestrichelt), nach einem Tag neuer Versuch.
- Warum nicht OpenRouteService (erste Fassung): `api.openrouteservice.org` wird Ende 2026 abgeschaltet, der Nachfolger (HeiGIT) braucht
  ein Konto mit Tarif; Torsten wollte keine Lösung, die nach einer Probezeit kostet (20.12.2026).
- Karte: SVG mit OSM-Kacheln über `GET /kalender/karte/:z/:x/:y` (Zoom 5–16, `tco.karten_kacheln` 30 Tage) – CSP bleibt `img-src 'self'`.
- Push „Abfahrt“ jetzt standardmäßig 60 Minuten vorher (Migration setzt 120 → 60) mit „Ziel: …, N Min. Fahrt“.
- „Ich fahre“ schlägt „Losfahren“ als Abfahrt vor.

Test: `server/test/tco_kalender_route.test.ts`.

**Anmeldeliste drucken und Papierliste übertragen (seit 22.12.2026):** Für den Papierweg (ältere Mitglieder) in der Veranstaltung (Recht pflegen): **Anmeldeliste drucken** – PDF wie hinter dem Rundschreiben-Aushang mit QR-Code zur Online-Anmeldung, optional mit vorgedruckten Online-Zusagen; **Papierliste übertragen** – Namen von der ausgehängten Liste suchen, Personen und Bemerkung je Zeile, alle auf einmal als Zusage speichern. Technik siehe [Rundschreiben](rundschreiben.md), Abschnitt „Papierweg im Vereinskalender“.

## Bilder zu Veranstaltungen (23.12.2026)

Wer eine Veranstaltung sieht, kann in ihrem Detail unter **Bilder** Fotos ansehen und hochladen (`web/kalender/Bilder.tsx`,
`server/kalender/bilder.ts`, Migration 255). Vorgaben Torsten: vereinseigene Immich-Instanz, einstellbar, je Veranstaltung ein Album,
in Immich lädt immer das Portal hoch, im Bild steht die Person aus dem Portal.

- **Instanz:** Administration → Schnittstellen → Immich (`tco.immich`, Adresse und API-Schlüssel). Hochladender in Immich ist der
  Benutzer des Schlüssels; am besten ein eigener Benutzer „Vereinsportal“. Rechte: `asset.upload`, `asset.read`, `asset.view`,
  `asset.download`, `asset.update`, `album.read`, `album.create`, `albumAsset.create`, `albumAsset.delete`, `user.read`.
- **Album:** entsteht mit dem ersten Bild, Name „JJJJ-MM-TT Titel“; die Kennung steht in `tco.kal_events.immich_album`, gleichnamige
  Termine teilen sich also kein Album. In Immich gelöscht: das nächste Bild legt es neu an. Ändern sich Titel oder Datum, behält das
  Album seinen Namen. Wird die Veranstaltung gelöscht, bleibt es in Immich.
- **Person im Bild:** Mit dem Bild geht eine XMP-Begleitdatei an Immich (`sidecarData`): Beschreibung „Hochgeladen von … über das
  Vereinsportal – Titel, Datum“ und Urheber. Die Bilddatei bleibt unverändert. Gab es das Bild in Immich schon, trägt das Portal die
  Beschreibung nach, sofern noch keine da ist. Zusätzlich `tco.kal_bilder` (`von`, `benutzer_id`, `adrnr`), Quelle `kalender_bilder`
  in der Datenauskunft.
- **Aufnahmedatum:** aus dem Bild; fehlt es (z. B. WhatsApp), der Beginn der Veranstaltung.
- **Anzeige:** Miniatur und Vorschau über das Portal, ohne Kamera- und Ortsdaten; kein Immich-Zugang nötig.
- **Entfernen:** wer hochgeladen hat und die Pflege; nimmt das Bild aus Portal und Album, die Datei bleibt in Immich.
- **Grenzen:** nur Bilder (am Inhalt erkannt), 50 MB je Bild, ein Bild je Aufruf. Ist Immich nicht erreichbar, kommt eine Meldung;
  das Portal hebt nichts auf.
- **App „Bilder hochladen“** (`/tco/bilder`, `web/kalender/BilderHochladen.tsx`): eigener Einstieg, vor allem fürs Handy. Veranstaltung
  wählen (letzte 12 Monate bis in 14 Tagen, vorgewählt die jüngste begonnene; `?veranstaltung=…`), dann derselbe Bereich **Bilder**.
  Gleiche Rechte wie der Kalender, keine eigenen. Liste: `GET /kalender/bilder/termine`.
- **Veröffentlichen:** Ein Beitrag aus dem Termin öffnet unter „Aus Immich“ gleich dieses Album; dort werden einzelne Fotos gewählt.
- Schnittstelle: `GET|POST /kalender/:id/bilder`, `GET /kalender/:id/bilder/:bid/miniatur|vorschau`, `DELETE /kalender/:id/bilder/:bid`.
- Test: `server/test/tco_kalender_bilder.test.ts` (Immich-Attrappe).

## Bilder einer Person (24.12.2026)

Für Austritt und Widerruf der Foto-Einwilligung: `/tco/bilder/person` (Knopf in „Bilder hochladen“, Recht `tco.kalender:edit`),
`web/kalender/BilderPerson.tsx`, `BildUnkenntlich.tsx`, `server/kalender/bilder-person.ts`.

- **Wege:** Bilder von Veranstaltungen mit Zusage der Person, von ihr hochgeladene Bilder, Beiträge mit ihr als markierter Person.
- **Keine Gesichtserkennung** (Entscheidung vom 23.12.2026): Wer auf einem Bild ist und ob er zugestimmt hat, prüfen Menschen.
- **Unkenntlich machen:** Rechtecke im Browser aufziehen, grob verpixelt (6 Kacheln je Stelle) auf voller Auflösung, bei HEIC auf der
  Vorschau. Neues JPEG ohne Kamera- und Ortsdaten, gleiche Alben, gleiches Datum; erst danach kommt das alte Bild in den Papierkorb.
- **Rechte des Schlüssels** zusätzlich: `asset.delete`.

## Häkchen „Nur meine Gruppen“

Seit 29.12.2026 für alle Mitglieder (Vorgabe Torsten), voreingestellt an. Mit `tco.kalender:edit` liefert `GET /kalender` immer
alle Termine, gefiltert wird im Browser. Ohne Pflegerecht filtert der Server; ohne Haken fragt die Oberfläche `fremde=1` an und
bekommt die Termine anderer Gruppen mit `fremd: true` nur zum Ansehen: ohne Anmeldung, Teilnehmernamen und Online-Link. Nie dabei
sind Sitzungen und Termine geschützter Gruppen (`nur_rollen` an der Gruppe oder darüber, geprüft mit `selbstSperre`). Voraussetzung
ist ein zugeordnetes Mitglied. `GET /kalender/:id?fremde=1` gilt entsprechend. Helferplan, Fahrgemeinschaft, Route und Bilder
bleiben für fremde Termine gesperrt. Test: `tco_kalender.test.ts`.
