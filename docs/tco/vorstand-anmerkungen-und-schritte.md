# Themenparkplatz: Anmerkungen, Checklistenschritte und Helfer

Ergänzung zu den [Vorstandssitzungen](vorstandssitzungen.md) (Migration `160_vs_anmerkungen_schritte.sql`, Server `modules/tco/server/vorstand/anmerkungen.ts`,
`schritte.ts`, `schritte-regeln.ts`, `schritte-routes.ts`, Oberfläche `modules/tco/web/vorstand/ThemaAufgaben.tsx`, `SchritteTabelle.tsx`, `MeineAufgaben.tsx`,
`AufgabeLink.tsx`; Tests `server/test/tco_vorstand_schritte.test.ts`, `tco_vorstand_schritte_regeln.test.ts`).

## Anmerkungen – unveränderlicher Verlauf je Thema

Die **Beschreibung** eines Themas bleibt änderbar (Änderungsbelege unter `VS_THEMA`). Anmerkungen von Mitgliedern stehen dagegen in einem eigenen
**Verlauf** im Thema-Dialog (`tco.vs_anmerkungen`) – jede Anmerkung eine eigene Zeile:

- **Zeitstempel und Name im Klartext setzt das Portal**: der Zeitpunkt kommt aus der Uhr der Datenbank (Trigger, ein mitgeschickter Wert wird
  überschrieben), der Name aus der Anmeldung bzw. beim persönlichen Link aus dem Schritt. Der Name wird als Text gespeichert und bleibt lesbar,
  auch wenn das Mitglied später umbenannt oder der Benutzer gelöscht wird.
- **Nur anfügen:** Es gibt keine Route zum Ändern oder Löschen, und die Datenbank verweigert `UPDATE` und `DELETE` (Trigger `vs_anmerkungen_sperre`).
  **Korrektur** und **Rücknahme** sind neue Einträge mit Bezug: das Original bleibt sichtbar (bei Rücknahme durchgestrichen, Kennzeichen
  „zurückgenommen“ bzw. „korrigiert“). Zurücknehmen kann nur, wer die Anmerkung geschrieben hat (mit Begründung), korrigieren jeder aus dem Vorstand.
- **Hash-Kette:** Jede Zeile trägt den SHA-256 ihres Inhalts und den Hash ihres Vorgängers im selben Thema (`tco.vs_anmerkung_hash`). Der
  Thema-Dialog prüft die Kette bei jedem Öffnen: „Verlauf unverändert“ (Schloss) bzw. **„Verlauf verändert!“** mit dem ersten betroffenen Eintrag,
  falls jemand an der Anwendung vorbei in der Datenbank geändert hat. Rücksicherungen (Administration → Sicherung) übernehmen die Zeilen unverändert.
- **Sichtbarkeit:** *intern* (Schloss, nur Vorstand – Standard) oder *mit Helfern teilen*. Geteilte Anmerkungen zum Thema allgemein sehen alle
  Helfer mit einem Schritt im Thema, geteilte zu einem Schritt nur dessen Verantwortlicher. Anmerkungen von Helfern sind immer geteilt.
- **Systemeinträge** schreibt das Portal selbst: Schritt angelegt/gelöscht, neuer Verantwortlicher, Termin, Statuswechsel, neuer Link,
  Benachrichtigung und Erinnerung per E-Mail, Anlage eines Helfers, Thema abgeschlossen/wieder geöffnet. Ausblendbar mit *Systemeinträge*.
- Rechte: Anmerkungen schreibt jeder mit `tco.vorstand:display`. Ein Thema mit Anmerkungen oder Schritten lässt sich nicht mehr löschen, nur abschließen.

## Checklistenschritte = Aufgaben

Ein **Schritt** (`tco.vs_schritte`) ist die Aufgabe selbst – mit Verweis auf das Thema, es gibt keine Kopie. Felder: Schritt, Beschreibung,
**Verantwortlich**, **Termin**, **Status** (*offen · in Arbeit · erledigt · entfällt*), dazu Betreuer, Herkunft (Sitzung, Beschluss, Checkliste) und Anlagen.

- **Verantwortlich:** *Vorstand* (Mitglieder der Vorstandsgruppe), *Helfer* (Mitglieder mit Portalzugang und der Rolle „Helfer (Vorstandsaufgaben)“),
  *Mitglied (Link)* (jedes aktive Mitglied, Suche nach Namen – für gelegentliche Helfer ohne Zugang) oder *Extern* (nur Name, kein Zugang; den Stand
  pflegt der Vorstand). Wer zuweist, bleibt als **Betreuer** aus dem Vorstand eingetragen.
- Im Thema-Dialog: Fortschritt „2/5 erledigt“ im Feldtitel und als Spalte *Schritte* in der Themenliste (mit „n überfällig“); je Schritt Status per
  Klick (in Arbeit, erledigt, entfällt, wieder öffnen), ändern, **persönlichen Link kopieren**, **per WhatsApp senden** (Klick-zu-Chat mit Text und
  Link, nur mit Mobilnummer), **per E-Mail benachrichtigen**, **neuer Link**, löschen (nur solange noch nichts am Schritt hängt – sonst „entfällt“).
- **Aus Checkliste übernehmen:** Jeder Schritt ohne Unterschritte einer Checkliste (Vorstand → Checklisten) wird ein Schritt; Termin „x Tage
  vorher“ relativ zu einem Zieldatum (Vorgabe: „spätestens bis“ des Themas) bzw. das feste Datum der Vorlage; ein Name aus der Vorlage wird
  Vorstand oder Helfer zugeordnet, sonst Einreicher bzw. Extern.
- **Einzelner Punkt, Aufgaben nur aus Checklisten, automatisch vor der Fälligkeit** (Issue 713): statt der ganzen Checkliste ein Punkt oder
  Knoten; Aufgaben ohne Thema im Abschnitt *Aus Checklisten* der Aufgabenübersicht; Job und jährliche Wiederholung – siehe
  [checklisten.md](checklisten.md#dokumente-aufgaben-und-jährliche-wiederholung-issue-713-und-688).
- **Als Checkliste speichern** (Gegenrichtung, Knopf neben *Aus Checkliste übernehmen*, sobald es Schritte gibt): die Schritte des Themas
  (ohne „entfällt“, auch bei abgeschlossenen Themen) werden eine neue Checkliste – Titel (Vorgabe: Titel des Themas), Kategorie, Verantwortliche
  wahlweise mit Namen; Termine als „x Tage vorher/danach“ relativ zu „spätestens bis“, ohne Termin ohne Terminbezug. Status und Verlauf kommen
  nicht mit. So lässt sich z. B. die Eventplanung im nächsten Jahr mit *Aus Checkliste übernehmen* wiederverwenden. Recht zusätzlich
  `tco.checklisten:edit`; `POST /vorstand/themen/:id/als-checkliste`, Systemeintrag im Verlauf des Themas, Regel `vorlageTageVor` (schritte-regeln.ts).
- **Im Tagesordnungspunkt:** Gehört der Punkt zu einem Thema, stehen dessen Checklistenschritte direkt im Punkt („Checklistenschritte des
  Themas – 3/7 erledigt“, überfällige rot) und lassen sich dort wie im Thema-Dialog bearbeiten (Status, abhaken, ändern, Link, Benachrichtigen,
  neuer Schritt, aus Checkliste übernehmen); nach *Schritt* am Punkt lädt die Liste neu (`ThemaSchritteImTop` in `ThemaAufgaben.tsx`).
- **Aus der Sitzung:** am Beschluss Knopf *Aufgabe* (Symbol Aufgabe), am Tagesordnungspunkt *Schritt* – gehört der Punkt zu keinem Thema, wird eines
  aus dem Punkt angelegt. Der Schritt zeigt dann „Beschluss Jahr/Nr“. *Thema* am Punkt öffnet das Thema mit Schritten und Anmerkungen.
  Jede nicht freigegebene Sitzung zeigt links **Offene Aufgaben aus Themen** (fällige zuerst) – offene Punkte liegen so automatisch auf dem Tisch.
- **Reiter Aufgaben** der Vorstandssitzungen: oben die Schritte aller Themen (Thema anklickbar, erledigt/öffnen), darunter wie bisher die Aufgaben aus
  Protokollen. Die Kachel *Offene Aufgaben* zählt beides und nennt überfällige Schritte.
- **Abschließen** eines Themas mit offenen Schritten: der Dialog weist darauf hin, die offenen Schritte werden dabei auf „entfällt“ gesetzt
  (`offene_entfallen`); ohne diese Angabe lehnt der Server mit 409 ab.
- Rechte: Schritte verwaltet der Einreicher des Themas oder wer `tco.vorstand:edit` hat; Schritte aus der Sitzung nur mit `tco.vorstand:edit`.
  Den Status setzt zusätzlich der Verantwortliche selbst (offen → in Arbeit → erledigt; „entfällt“ und Wiederöffnen nur die Pflege).

## Helfer, „Meine Aufgaben“ und persönlicher Link

- **Rolle „Helfer (Vorstandsaufgaben)“** (`VS_HELFER`, Recht `tco.vorstand:helfer`, Bereich *Mein Bereich*): Helfer sehen keine Vorstandssitzungen,
  sondern in **Mein Bereich → Meine Aufgaben** (`/tco/meine-aufgaben`) ihre Schritte als kompakte Liste je Thema – mit Termin, Zählern für Antworten
  (davon neu) und Dateien sowie der letzten Antwort. Ein Klick öffnet die **Aufgaben-Ansicht** (siehe unten). Dort setzen sie den Stand, antworten und
  hängen Dateien an (Fotos, Belege; erscheinen am Thema als Anlage „zum Schritt“). Vorstandsmitglieder sehen dort ihre eigenen Schritte.
- **Persönlicher Link** (`/aufgabe?t=…`, öffentliche Seite, Funktion „Persönlicher Link für Aufgaben“): wird für **jeden** Verantwortlichen aus dem
  Mitgliederstamm erzeugt – auch wenn er sich im Portal anmelden kann (Rückfallweg). Über den Link sieht er Aufgabe, Termin, Kurzinfo und die geteilten
  Anmerkungen zu seinem Schritt, meldet *Ich bin dran* / *Erledigt melden* und schreibt eine Anmerkung – im Verlauf mit seinem Namen und „per Link“.
  Gültig bis Termin (bzw. heute) + 60 Tage; ist der Schritt erledigt oder entfällt, nur noch zum Ansehen. Ein neuer Verantwortlicher bekommt einen
  neuen Link, der alte gilt dann nicht mehr. Ist man angemeldet und selbst verantwortlich, verweist die Seite auf „Meine Aufgaben“ (offizieller Weg).
- **E-Mails** über n8n (Texte unter Einstellungen → E-Mail-Texte, Bereich Vorstand): *Aufgabe zugewiesen* (beim Anlegen bzw. neuem Verantwortlichen,
  Häkchen „benachrichtigen“, oder Knopf am Schritt), *Erinnerung* und *Aufgabe erledigt* (an den Betreuer). Platzhalter `{Zugang}`: mit Portalzugang
  der Weg über „Meine Aufgaben“ **plus** der persönliche Link als Rückfallweg, ohne Zugang nur der Link. Mails mit Link werden im Mailprotokoll nicht
  gespeichert (erneut auslösen am Schritt).
- **Job** `tco.vorstand.erinnerung` (täglich 17:10, Recht `tco.vorstand:edit`): erinnert an offene Schritte mit Termin in höchstens sieben Tagen oder
  überschritten, je Schritt höchstens alle sieben Tage; bei überfälligen geht eine Kopie an den Betreuer.
- **Arbeitsvorrat:** überfällige und bald fällige Schritte für die Pflege (`VS_SCHRITT`, Bereich Vorstand, abhaken), die eigenen für den
  Verantwortlichen (`VS_MEINSCHRITT`, Bereich „Meine Aufgaben“, abhaken).
- **Datenauskunft:** übernommene Aufgaben und eigene Anmerkungen erscheinen in der Auskunft des Mitglieds.

## Aufgaben-Ansicht (Issue 643, Dezember 2026)

Eine Ansicht für jede Aufgabe, gleich aus welcher Liste sie geöffnet wird (Komponente `AufgabeDetail`, `modules/tco/web/vorstand/AufgabeDetail.tsx`):

| Liste | Öffnen | Darstellung |
|---|---|---|
| Mein Bereich → Meine Aufgaben | Klick auf die Zeile, Absprung `?schritt=<id>` (E-Mail, Arbeitsvorrat) | Rechner: rechts neben der Liste, Handy/Tablet hochkant: Dialog |
| Vorstandssitzungen → Aufgaben | Klick auf Zeile oder Schritt, Absprung `?tab=aufgaben&schritt=<id>` | Rechner: neben einer schmalen Liste, Handy: Dialog |
| Thema-Dialog und Tagesordnungspunkt (Checklistenschritte) | Klick auf den Schritt | Dialog über dem Thema |
| Sitzung → Offene Aufgaben aus Themen | Klick auf den Schritt (der Thema-Link öffnet das Thema) | Dialog |

Inhalt: Titel, Stand, Termin, Verantwortlicher; **Was ist zu tun** (Beschreibung des Schritts); **Zum Thema** (Kurzinfo, Beschreibung, Zeitraum,
Anmerkungen zum Thema allgemein; Vorstand: „Ganzes Thema öffnen“); **Verlauf** der Antworten zum Schritt mit Eingabe; **Dateien zur Aufgabe**
(hineinziehen, Strg+V, auswählen) und **Dateien zum Thema**; **Schritte im Thema** (eigene bzw. für den Vorstand alle zum Weiterklicken); Blättern
durch die Liste (vorherige/nächste) und Schließen.

- **Was Helfer sehen** (Torsten, 11.12.2026): alles, was dem Thema zugeordnet ist – Beschreibung, alle Schritte (ohne persönliche Links), alle Dateien
  und die geteilten Anmerkungen aller Schritte. **Interne Anmerkungen** (Schloss) bleiben dem Vorstand vorbehalten. Der persönliche Link (ohne
  Anmeldung) zeigt weiterhin nur Kurzinfo und die geteilten Anmerkungen des eigenen Schritts.
- **Vorstand** antwortet wahlweise „für Helfer sichtbar“ (Vorgabe in der Aufgabe) oder „intern“; mit Pflegerecht gibt es Ändern, Wieder öffnen,
  Entfällt, Link kopieren, WhatsApp und E-Mail direkt in der Ansicht.
- **Neu seit dem letzten Öffnen:** Je Benutzer und Schritt merkt sich das Portal, wann er die Aufgabe zuletzt angesehen hat
  (`tco.vs_schritte_gelesen`, Migration 177). Antworten anderer danach zählen als neu (Zähler in den Listen, Markierung im Verlauf). Ohne Eintrag gilt der
  11.12.2026 als gelesen. Systemeinträge zählen nicht; Helfer zählen nur, was sie sehen.
- **Server:** `GET /vorstand/schritte/:id/detail` (Vorstand), `GET /vorstand/meine/schritte/:id/detail` (eigene Aufgabe), jeweils mit `neu_seit`;
  `POST …/gelesen` setzt den Zeitpunkt (eigener Aufruf, damit das Lesen nichts ändert). `POST /vorstand/themen/:id/anlagen` nimmt optional
  `schritt_id`. Helfer laden über `GET /vorstand/meine/schritte/:id/anlagen/:aid` alle Dateien des Themas ihrer Aufgabe.
- Aufgaben „Nur im Protokoll“ (Zeilen aus älteren oder importierten Protokollen ohne Aufgabe am Thema) haben keinen Verlauf und keine Dateien; sie verweisen auf ihre Sitzung und lassen sich als vollwertige Aufgabe übernehmen. Neue Aufgaben aus einer Sitzung sind immer vollwertig – siehe „Eine Art Aufgabe“ in [vorstandssitzungen.md](vorstandssitzungen.md).

## Aufgabe ohne Thema

Nicht jede Aufgabe gehört zu einem Thema des Themenparkplatzes oder zu einem Tagesordnungspunkt („Schlüssel nachmachen
lassen“). Unter **Vorstandssitzungen → Aufgaben → „Neue Aufgabe“** entsteht sie direkt – mit Verantwortlichem, Termin und
Benachrichtigung wie jeder Schritt – und steht im Abschnitt **„Ohne Thema“**.

- **Mit Checkliste:** Im selben Dialog lässt sich eine Checkliste und darin wahlweise ein Punkt oder Knoten wählen. Dann
  werden die Punkte (ohne Unterpunkte) die **Schritte** der Aufgabe – mit Hinweisen, Dokumenten und Links; die Dokumente
  und Links der ganzen Checkliste stehen an der Aufgabe. Der Name wird vorgeschlagen und lässt sich ändern, der Termin ist
  das Zieldatum für „x Tage vorher“, die gewählte Person gilt für Punkte, bei denen die Checkliste niemanden nennt. Es ist
  dieselbe Übernahme wie „Als Aufgabe anlegen“ in der App Checklisten (`aufgabenAusPunkt`); die Aufgabe steht dann unter
  „Aus Checklisten“. Auswahl in der Oberfläche: `ChecklistenWahl` (auch im Dialog „Schritte aus einer Checkliste übernehmen“).
- Technisch liegt sie an einem eigenen Eintrag gleichen Namens, der nicht im Themenparkplatz und nicht in der Suche
  erscheint (dasselbe Kennzeichen wie bei Aufgaben aus Checklisten, `vs_themen.nur_checkliste`, nur ohne Checkliste). Dadurch
  gibt es **keine zweite Art von Aufgabe**: Verlauf, Dateien und Links, „Meine Aufgaben“, der persönliche Link und die
  Erinnerungen funktionieren unverändert.
- Wird aus der Aufgabe doch ein Fall für die Sitzung: Aufgabe öffnen → zum Eintrag → **„In den Themenparkplatz aufnehmen“**.
  Ab dann ist es ein gewöhnliches Thema und kann Tagesordnungspunkt werden; weitere Schritte lassen sich dort ergänzen.
- Anlegen darf, wer die Vorstandssitzungen sehen darf (wie beim Einreichen eines Themas); ändern der Anleger oder wer
  Vorstandssitzungen pflegt. Route: `POST /api/m/tco/vorstand/aufgaben`, Logik `freieAufgabe` in
  `modules/tco/server/vorstand/checklisten-aufgaben.ts`.

