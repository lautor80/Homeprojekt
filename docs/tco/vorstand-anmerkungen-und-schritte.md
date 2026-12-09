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

- **Rolle „Helfer (Vorstandsaufgaben)“** (`VS_HELFER`, Recht `tco.vorstand:helfer`, Bereich *Mein Bereich*): Helfer sehen keine Vorstandssitzungen und
  keine Themenbeschreibung, sondern in **Mein Bereich → Meine Aufgaben** (`/tco/meine-aufgaben`) nur ihre Schritte – je Thema Titel und die
  **Kurzinfo für Helfer** (eigenes Feld am Thema), dazu die mit Helfern geteilten Anmerkungen. Sie setzen den Stand, schreiben Anmerkungen und hängen
  Dateien an (Fotos, Belege; erscheinen am Thema als Anlage „zum Schritt“). Vorstandsmitglieder sehen dort ihre eigenen Schritte.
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
