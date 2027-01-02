# Modul `miete` – Vermietung (Entwurf und Stand)

Ziel: Für ein Haus mit zwei Parteien die Mieteinnahmen je Monat in **Kaltmiete** und **Nebenkosten-Abschlag** aufteilen,
mit den **laufenden Kosten** des Hauses vergleichen und einmal im Jahr die **Nebenkosten abrechnen**. Die Parteien teilen sich
den **Heizstrom** und **Teile des Haushaltsstroms**; dafür gibt es Haupt- und Unterzähler. Belege liegen in **Paperless**.

Das Modul folgt der Portalbasis (Vorlage `modules/beispiel`): eigenes Schema `miete`, Rechte „Objekt:Aktivität“ mit Bereich und
App, Schreiben nur über `change()` (Änderungsbelege), Löschen mit Begründung, Fiori-Bausteine (`AppPage`, `Section`, `Filters`,
`ConfirmDialog`, `ChangeHistoryButton`), eigenes Paperless je Bereich (`paperlessDef('miete', 'Vermietung')`), Ablagekontexte in der
zentralen Paperless-Zuordnung, Einträge im Arbeitsvorrat.

## Aktivieren

Das Modul ist privat und erscheint **nicht** von selbst (wie die Vorlage `beispiel` nur aktiv, wenn ausdrücklich genannt):

```
PORTAL_MODULES=miete            # nur die Vermietung
PORTAL_MODULES=tco,miete        # zusätzlich zu einem anderen Bereich
```

danach `./update.sh`. Anschließend in der Rollenpflege (Bereich *Vermietung*) die Rechte vergeben und unter
*Administration → Schnittstellen → Paperless* den Zugang **Paperless-ngx Vermietung** eintragen (eigenes Paperless oder eigener
Zugang – nie dieselbe Adresse wie ein anderer Bereich).

## Haus als Einstieg

Stand 26.12.2026 (Torsten: Der Wechsel zwischen den Häusern in jeder App und acht Kacheln waren zu viel). Startseite und Seitenleiste zeigen
**Alle Häuser** und **je Haus einen Eintrag**. Alles, was zu einem Haus gehört, liegt auf seiner Seite.

![Am Handy: Startseite, Alle Häuser, ein Haus im Überblick und bei den Zählern](miete/bilder/haus-handy.png)

**Alle Häuser** beantwortet: Was ist zu tun, egal in welchem Haus? Oben stehen die Häuser mit Miete, Deckung und Kosten, darunter
*Zu erledigen*, die Ablageflächen für Zählerfotos und Belege und die automatisch gebuchten Mieten.

**Die Seite eines Hauses** hat vier Reiter, beim selbst bewohnten Haus drei (ohne *Mieter*). Die Schalter darunter wechseln zwischen den Teilen.

| Reiter | Teile |
|---|---|
| **Überblick** | *Aktuell*: offene Punkte, Zählerfotos und Belege dieses Hauses. *Jahr in Zahlen*: Einnahmen und Kosten je Monat |
| **Zähler** | *Zähler* mit Ablagefläche für Fotos, Ständen und Diagrammen. *Auswertung* mit Zähler- und Jahresvergleich. *Balkonkraftwerk*, wenn es eingeschaltet ist |
| **Kosten** | *Rechnungen* mit Ablagefläche für Belege, *Wiederkehrend*, *Verträge* (Strom, Wärmepumpe, Gas) |
| **Mieter** | *Mieter* mit Mieterwechsel und [wer abliest](#wer-liest-ab-und-sieht-das-haus), *Mieteingänge*, *Abrechnung* |
| Zahnrad | Einstellungen: *Haus*, *Wohnungen*, *Kostenarten* |

![Überblick eines Hauses](miete/bilder/haus-ueberblick.png)

**Haus wechseln:** Tippe auf den Namen des Hauses. Du bleibst auf derselben Seite, nur im anderen Haus. Gibt es sie dort nicht (zum Beispiel
*Mieter* beim eigenen Haus), öffnet sich der passende erste Teil.

![Haus über den Namen wechseln](miete/bilder/haus-wechsel.png)

- **Rechte** bleiben wie bisher je App in der Rollenpflege. Wer nur einen Teil sehen darf, sieht nur diesen Teil. Wer kein Haus als Ganzes
  sieht (Mieter, reine Ableser), behält seine Einträge *Meine Wohnung* und *Zähler*.
- **Alte Links, QR-Codes und Hinweise** führen weiter ans Ziel. Als Favorit gemerkte Kacheln der alten Apps entfallen; ein Haus lässt sich
  genauso als Favorit merken.
- Technik: Kern `web/src/components/BereichsSeite.tsx` (Seite eines Objekts mit Reitern), `web/src/shell/navDaten.ts` (Menü aus Daten,
  `WebModule.navDaten`). Vermietung `web/bereiche.ts` (Reiter, Rechte, Adressen `/miete/h/<haus>/<teil>`), `HausSeite.tsx`, `HausNeu.tsx`,
  `Ansichten.tsx`; Test `server/test/miete_haus_einstieg.test.ts`.

## Mehrere Häuser – vermietet oder selbst bewohnt

Stand 20.12.2026 (Torsten): Neben dem vermieteten Haus lassen sich weitere Häuser anlegen, z. B. das **eigene Wohnhaus**, in
dem keine Mieter wohnen. Es dient nur der **Dokumentation der aktuellen Verträge und Verbräuche** (und der laufenden Kosten).

- **Haus anlegen**: *Alle Häuser* → **Weiteres Haus** (beim ersten weiteren Haus: Zahnrad → *Haus*): Bezeichnung, **Nutzung**, Anschrift. Das neue Haus
  bekommt die Kostenarten des ersten Hauses als Vorlage (ohne Zähler, Anteile und Wohnungsbezug; Schlüssel *Verbrauch*,
  *Fester Anteil* und *Direkt* werden zu *Wohnfläche*). Paperless-Schlagwort = Bezeichnung, änderbar.
- **Nutzung** *vermietet*: alles wie bisher. *selbst bewohnt* (nur Dokumentation): **Zähler** mit Ablesungen,
  **Versorgungsverträge** (Fristen, Kündbar bis, Hochrechnung, Tarifvergleich, Online-Zugang, Anlagen), **Laufende Kosten**
  mit Belegen in Paperless und ein **Überblick** nur mit den Kosten je Monat. Es gibt keine Mietverhältnisse, keine
  Mieteingänge und keine Nebenkostenabrechnung; der Reiter *Mieter* entfällt. Kostenarten ohne Verteilerschlüssel und Umlage (§ 35a bleibt –
  für die eigene Steuererklärung). Ein Haus mit Mietverhältnissen lässt sich nicht auf *selbst bewohnt* stellen.
- **Haus wechseln**: über den Namen des Hauses, siehe [Haus als Einstieg](#haus-als-einstieg). Reihenfolge der Häuser: Feld *Reihenfolge der Häuser* in den Einstellungen.
- **Getrennt je Haus**: Wohnungen, Zähler, Kostenarten, laufende Kosten, Abrechnungszeiträume; Mietverhältnisse, Mieteingänge,
  Abrechnungen und Versorgungsverträge hängen über Wohnung bzw. Zähler am Haus. Verknüpfungen über Hausgrenzen (z. B. Kosten
  eines Hauses mit der Kostenart eines anderen, Unterzähler hinter dem Zähler eines anderen Hauses) lehnt der Server ab.
- **Arbeitsvorrat**: je Haus; bei mehreren Häusern steht der Name im Titel und der Eintrag öffnet die Seite dieses Hauses.
  Für ein selbst bewohntes Haus nur Versorgungsverträge (Fristen, Preiserhöhung, Lücke, Ablesung zum Wechsel) und
  *Zählerstand zum Jahreswechsel* („für den Jahresverbrauch“), nie *Miete offen* oder *Nebenkostenabrechnung erstellen*.
- **Löschen**: Einstellungen (Zahnrad) → *Haus löschen* (mit Begründung), nur solange das Haus keine Wohnungen, Zähler, Kosten und
  Zugriffe von Benutzern hat; das letzte Haus bleibt.
- **Rechte**: je App über die Rolle; *worauf* sie wirken, regelt der **Zugriff je Haus bzw. Wohnung** (nächster Abschnitt).
- Technik: Die Oberfläche schickt das gewählte Haus im Kopf `x-miete-haus` (Links in einem neuen Tab als `?haus=`); ohne
  Angabe gilt das erste Haus. Ein nicht mehr vorhandenes Haus ist ein Fehler („bitte die Seite neu laden“), damit nichts im
  falschen Haus landet.

## Zugriff je Haus bzw. Wohnung

Stand 20.12.2026 (Torsten): Ein Benutzer kann auf einzelne Häuser oder Wohnungen beschränkt werden – z. B. ein Mieter, der nur
seine Wohnung sieht und dort die Zählerstände erfasst. Die Rolle regelt weiter, *was* er darf (ansehen, erfassen …), der Zugriff,
*worauf*.

- **Pflege**: siehe [Wer liest ab und sieht das Haus](#wer-liest-ab-und-sieht-das-haus). Gilt für dieses Haus; für weitere Häuser dort wechseln. Den eigenen Zugriff kann man nicht beschränken; der letzte Eintrag eines Mieters lässt sich nicht
  entfernen (ohne Eintrag sähe er womöglich alle Häuser – dann die Rolle entziehen). Wohnungen und Häuser mit Zugriffen lassen
  sich nicht löschen.
- **Ohne Eintrag** (Vorgabe, auch API-Schlüssel): alle Häuser wie bisher. Ausnahme: Ein Benutzer mit dem Recht *Meine Wohnung* (Rolle *Mieter*), der
  nicht selbst pflegt, sieht ohne Eintrag nichts. **Mit Eintrag**: nur die eingetragenen Häuser –
  Menü, Arbeitsvorrat und jede Anfrage.
- **Ganzes Haus**: alle Apps im Haus, soweit die Rolle sie erlaubt.
- **Mietverhältnis** (Vorgabe für Mieter, seit 25.12.2026): nur die eigene **Mietzeit**. Sichtbar sind die Zähler der Wohnung und die
  Hauszähler ohne Wohnung mit den Ständen vom Einzug bis zum Auszug, die Versorgungsverträge der eigenen Zähler, die in dieser Zeit begonnen haben, die laufenden Verträge der Hauszähler (nur
  ansehen, ohne Zugangsdaten), das eigene *Mietverhältnis*
  (ohne die Notiz des Vermieters) mit seinen *Mieteingängen* und die eigene *Nebenkostenabrechnung*, **sobald sie verschickt ist** – genau
  wie festgeschrieben, ohne nicht umlagefähige Kosten. Vom Vormieter und Nachmieter ist nichts zu sehen. Stände erfassen geht für Tage der
  Mietzeit und bis zwei Wochen nach dem Auszug, löschen nur, was der Mieter selbst erfasst hat. Passt ein neuer Stand nicht zu einem Stand des
  Vormieters, meldet das Portal das ohne dessen Zahl. *Zugang beenden ab*: Ab diesem Tag sieht der Benutzer nichts mehr; der Eintrag bleibt
  stehen (ohne Eintrag sähe er alle Häuser).
- **Wohnung, alle Jahre**: wie oben, aber ohne Zeitgrenze, z. B. für Angehörige in einer selbst genutzten Wohnung. Nicht zusammen mit einem
  Mietverhältnis derselben Wohnung. Bestehende Einträge von Benutzern mit der Rolle *Mieter* hat Migration 021 an das Mietverhältnis der
  Wohnung gebunden, wenn es dort nur eines gab. Sonst bittet der Arbeitsvorrat mit *Zugriff prüfen* um die Zuordnung.
- **Änderungshistorie**: Belege zeigen auch, was die Listen ausblenden. Wer auf Mietverhältnisse oder Wohnungen beschränkt ist, sieht deshalb
  keine; wer auf ganze Häuser beschränkt ist, nur die einzelner Objekte dieser Häuser (`auditErlaubt` im Modul).
- *Übersicht*, *Laufende Kosten*, Kostenaufteilung, Import und die Pflege von Haus, Wohnungen, Kostenarten und Zählern melden in beiden
  Fällen „Dafür ist der Zugriff auf das ganze Haus nötig“.
- Technik: Tabelle `miete.zugriff` (Benutzer, Haus, Wohnung oder leer = ganzes Haus, `vertrag_id` = nur dieses Mietverhältnis, `gesperrt_ab`; Änderungsbeleg `MIETZUGRIFF`);
  `modules/miete/server/zugriff.ts` prüft zentral in einem preHandler aller Routen `/api/m/miete`: Objekte mit `:id` über
  ihren Ort (Haus, Wohnung), alle übrigen über das gewählte Haus; Routen, die auch mit Wohnungszugriff gehen, stehen in
  `NUR_WOHNUNG`, die Listen filtern selbst. Oberfläche: `useZugriff()` in `web/haus.tsx`.

### Wer liest ab und sieht das Haus

*Haus → Mieter → Mieter*, unter den Mietverhältnissen (26.12.2026, Torsten); beim selbst bewohnten Haus in den Einstellungen. Recht: *Haus und
Mieter pflegen*, ohne eigene Beschränkung.

![Wer liest ab: ein Mieter und ein Hausmeister](miete/bilder/haus-ableser.png)

1. **Person hinzufügen** und den Benutzer wählen. Zur Auswahl stehen Benutzer mit der Rolle *Mieter* und alle, die Zählerstände erfassen
   dürfen, zum Beispiel ein Hausmeister mit dem Recht *Nur Zählerstände erfassen*.
2. Festlegen, was er sieht: sein **Mietverhältnis**, das **ganze Haus** oder einzelne **Wohnungen**.

- *Liest Zähler ab* zeigt, ob die Rolle das Erfassen erlaubt. Ändern kannst du das in der Rollenpflege.
- Wer Zählerstände erfassen darf und nirgends eingetragen ist, sieht alle Häuser. Die Seite nennt diese Personen.
- Einen Hausmeister gibst du mit **Wieder alle Häuser erlauben** (im Eintrag) erneut für alle Häuser frei. Bei Mietern gibt es das nicht.
- Wer die Vermietung selbst pflegt, steht nicht zur Auswahl: Mit einem Eintrag sähe er die anderen Häuser nicht mehr. Schon eingetragene
  Benutzer bleiben änderbar.

### Erinnerung an die Zählerstände (Push)

Am **1. jedes Monats** eine Push-Nachricht „Zählerstände erfassen“ an jeden, der Zählerstände erfassen darf
(`miete.zaehler:edit`) – je Benutzer nur für die aktiven Zähler **seiner** Häuser bzw. Wohnungen und nur, wenn für einen davon
seit dem **25. des Vormonats** kein Stand erfasst ist. Ein Zähler mit [Ableseintervall](#ableseintervall-und-fälligkeit) zählt
erst mit, wenn er fällig ist. Die Nachricht nennt die Zähler und öffnet die App *Zähler*. Abwählbar je
Benutzer (Benutzermenü → Benachrichtigungen → *Vermietung*). Job **Zählerstände: Erinnerung am Monatsersten**
(`miete.ablesung.erinnerung`, Administration → System → Jobs): läuft täglich um 08:47, sendet nur am 1.; *Jetzt ausführen*
sendet sofort.

## Zählernummer und Stand aus dem Foto

Stand 25.12.2026 (Torsten). Wer einen Stand erfasst (App *Zähler*, *Am Handy erfassen*, *Meine Wohnung*, *Mieterwechsel*), macht zuerst
das Foto. Das Portal liest Zählernummer und Stand, wählt den passenden Zähler aus und trägt den Stand ein. Bitte vergleichen, dann
sichern. Gehört das Foto zu einem anderen Zähler des Hauses, erscheint eine Warnung mit Knopf zum Wechseln.
Zeigt ein digitaler Zähler gerade die Einspeisung (Kennzahl 2.8.0), trägt das Portal den Stand nur bei einem Zähler ein, der
„Einspeisung“ in der Bezeichnung hat; sonst bittet es um ein neues Foto bei 1.8.0.

![Zählernummer im Dialog „Zähler ändern“ vom Foto gelesen (Testdaten)](miete/bilder/zaehler-nummer-foto.png)

Damit das Portal den Zähler erkennt, muss seine **Zählernummer** hinterlegt sein: *Zähler ändern* → Kamera-Symbol neben *Zählernummer*.
Gelesen wird lokal auf dem Portal-Server (kein fremder Dienst, keine Kosten). Technik und Grenzen: [Zählerstände](tco/zaehlerstaende.md).

### Mehrere Fotos auf einmal

*Alle Häuser*, Überblick eines Hauses und oben im Reiter *Zähler* (25.12.2026, Torsten). Du musst keinen Zähler und kein Haus
auswählen:

1. Zieh alle Fotos in das Feld oder klick darauf (am Handy: aus der Fotomediathek, bis zu 40 Stück).
2. Das Portal liest sie nacheinander, je Foto etwa 3 bis 9 Sekunden, und ordnet jedes über die Zählernummer zu, auch über mehrere Häuser.
3. Vergleiche die Stände mit den Fotos; ein Klick auf das Foto zeigt es groß. Dann **Stände sichern**.

![Zählerfotos: vier zugeordnet, eins braucht noch den Zähler (Testdaten)](miete/bilder/zaehlerfotos-sammeln.png)

| Anzeige | Bedeutung |
|---|---|
| **bereit** | Zähler und Stand sind klar, wird mit **Stände sichern** übernommen |
| **bitte prüfen** | unsicher gelesen, andere Zählernummer oder ungewöhnlicher Verbrauch; nach dem Vergleich **Stimmt so** anhaken oder korrigieren |
| **Angabe fehlt** | Zähler wählen oder Stand eintippen; die Wahl gilt auch für andere Fotos mit derselben Nummer |
| **so nicht möglich** | z. B. Stand kleiner als der vorige oder an dem Tag schon erfasst |

- **Datum** ist das Aufnahmedatum des Fotos. Fehlt es (weitergeleitete Fotos), gilt heute; das Feld oben ändert es für alle diese Fotos.
  Ältere Fotos werden mit dem Stand von damals verglichen.
- Hat ein Zähler noch keine Nummer, hinterlegt das Portal beim Sichern die gelesene (abwählbar). Beim nächsten Mal klappt die Zuordnung von allein.
- Bezug und Einspeisung mit derselben Zählernummer trennt die Kennzahl der Anzeige (1.8.0 oder 2.8.0). Der Zähler für die Einspeisung
  braucht dafür „Einspeisung“ in der Bezeichnung.
- Bis zum Sichern liegen die Fotos nur im Browser: Ein Wechsel im Portal ist möglich, beim Neuladen der Seite sind sie weg.
- Recht: *Zähler pflegen* oder *Nur Zählerstände erfassen*; Nummern hinterlegen nur mit *Zähler pflegen*. Beschränkte Benutzer sehen nur ihre Häuser und Wohnungen.
- Technik: Baustein `web/src/components/zaehler/FotoSammlung.tsx`, Regeln `sammelRegeln.ts`, `GET /zaehler/foto-ziele`, `POST /zaehler/:id/nummer`;
  Tests `server/test/zaehlerfoto_sammlung.test.ts`, `miete_zugriff_db.test.ts`. Seit 02.01.2027 auch beim Verein ([Zählerstände](tco/zaehlerstaende.md)).

## Ableseintervall und Fälligkeit

Stand 02.01.2027 (Torsten: „Beide sollen die gleichen Funktionen erhalten“). Wie oft ein Zähler abgelesen werden soll, steht am Zähler:
*Zähler ändern* → **Ableseintervall (Tage)**, zum Beispiel 30 oder 365. Leer heißt: keine Fälligkeit, alles wie bisher.

![Zähler im Haus: „überfällig seit …“ im Kartenkopf, darunter Diagramm und Stände je Jahr (Testdaten)](miete/bilder/zaehler-faelligkeit.png)

- **Fällig** ist der Zähler am Tag der letzten Ablesung plus Intervall. Die Karte zeigt es als Ampel: grün, gelb ab 7 Tagen vorher, rot *überfällig seit …*.
- **Startseite**: Überfällige Zähler stehen bei allen, die Stände erfassen dürfen, im Block *Vermietung*; mehrere eines Hauses als ein Punkt.
  Zum Jahreswechsel steht ein Zähler nur einmal dort (*Zählerstand zum Jahreswechsel*).
- **Erinnerung am Monatsersten**: Ein Zähler mit Intervall meldet sich erst, wenn er fällig ist. Ein jährlich abgelesener Zähler stört also nicht jeden Monat.
- **Recht**: eintragen mit *Zähler pflegen*, sehen mit *Zähler ansehen*.
- Technik: Migration `miete/025_ableseintervall.sql`, Regel `faelligkeit()` in `server/src/zaehlerstand.ts` (gemeinsam mit dem Verein), Test `miete_zaehler_auswertung.test.ts`.

![Dialog „Zähler ändern“ mit dem Feld Ableseintervall (Testdaten)](miete/bilder/zaehler-intervall.png)

## Zähler auswerten und Jahre vergleichen

Stand 02.01.2027. *Haus → Zähler → Auswertung*, dieselbe Auswertung wie beim Verein:

![Auswertung: drei Zähler je Monat als Säulen und Tabelle mit Summe, darunter der Jahresvergleich (Testdaten)](miete/bilder/zaehler-auswertung.png)

1. Oben **Zähler** wählen (mehrere möglich), **Von** und **Bis**, **Monat** oder **Jahr**, **Verbrauch** oder **Kosten**.
2. Darunter stehen Säulen je Zähler und eine Tabelle mit Summen. Zähler mit verschiedenen Einheiten (kWh, m³) bekommen je ein Diagramm.
3. **Jahresvergleich**: einen Zähler wählen; je Jahr eine Linie von Januar bis Dezember und die Jahressummen (bis zu fünf Jahre).

- **Verbrauch je Monat** wird wie im Trend-Diagramm nach der Jahreszeit auf die Tage zwischen zwei Ablesungen verteilt; mit monatlichen Ablesungen sind es echte
  Monatswerte. Gas mit Brennwert und Zustandszahl rechnet in kWh. Shelly-Werte zählen hier nicht mit, nur Ablesungen.
- **Angebrochene Monate** (Ablesung am 1.: ein einziger Tag) stehen in der Auswertung mit ihrem Teilverbrauch. Im Jahresvergleich bekommen sie keinen Punkt, zählen aber in der Summe.
- **Kosten** kommen aus dem Versorgungsvertrag des Zählers (Arbeits- und Grundpreis je Tag). Ohne Vertrag gibt es keine Kosten.
- **Nicht addieren, was hintereinander liegt**: Ein Unterzähler steckt schon im Hauptzähler. Wähle für eine Summe nur die Hauptzähler oder nur die Unterzähler.
- **Rechte**: *Zähler ansehen*; Kosten nur mit *Versorgungsverträge ansehen*. Wer auf Wohnungen beschränkt ist, sieht nur deren Zähler und die des Hauses.
- Technik: `GET /zaehler/auswertung`, `GET /zaehler/:id/jahresvergleich` (`versorgung-routes.ts`), Oberfläche `web/src/components/zaehler/Auswertung.tsx` und
  `Diagramme.tsx`, Kosten `server/src/versorgung/monatskosten.ts`, Zeitraum `perioden.ts` (alle gemeinsam mit dem Verein); Test `miete_zaehler_auswertung.test.ts`.

## Zählerstände importieren

Stand 20.12.2026 (Torsten): *Haus → Zähler* → **Zählerstände importieren** (Pflegerecht `miete.zaehler:edit`). Ziel ist dieses Haus.

- **Dateien**: CSV einzeln oder in **ZIP-Archiven**, mehrere auf einmal, z. B. der Export der **Energy-Tracker-App**
  (je Zähler eine Datei „<Zähler> - Zählerstände.csv“ mit `Datum;Zählerstand;Beschreibung`, Datum `JJJJ-MM-TT hh:mm:ss`,
  Dezimalkomma). Auch `TT.MM.JJJJ`, Trennzeichen `;`, Tab oder `,`. Ordner und Mac-Reste (`__MACOSX`) im ZIP werden übergangen.
- **Je Datei ein Zähler**, Name aus dem Dateinamen (ohne „ - Zählerstände“). Gleichnamige Dateien aus mehreren ZIPs (z. B. ein
  Export je Jahr) werden **zu einem Zähler zusammengeführt**.
- **Vorschau je Zähler**: Anzahl, Zeitraum, letzter Stand; Zuordnung zu einem **vorhandenen Zähler** (vorgeschlagen bei gleichem
  Namen oder gleicher Zählernummer) oder **neuen Zähler anlegen** (Bezeichnung, Art und Einheit vorgeschlagen: „gas“ → Gas m³,
  „strom“/„Einspeisung“ → Strom kWh, „wasser“ → m³); je Zähler abwählbar.
- **Regeln**: Das Portal hat eine Ablesung je Zähler und Tag – bei **mehreren Werten am selben Tag zählt der spätere** (die
  Vorschau nennt die Tage). Identische Zeilen werden übersprungen. **Vorhandene Ablesungen werden nie überschrieben** (Vorschau:
  „schon vorhanden“, „mit anderem Stand – bleibt“). **Fallende Stände** werden gemeldet (Zählerwechsel? Dann neuen Zähler).
  Importierte Ablesungen tragen die Notiz der CSV, sonst „Import“; alles steht in den Änderungsbelegen.
- Danach rechnen Verbrauch je Monat, letzte 12 Monate, Hochrechnung und Versorgungsverträge sofort mit den Ständen.
- Hinweis Gas: Gaszähler zählen m³; Versorgungsverträge rechnen mit ct/kWh (Umrechnung über Brennwert × Zustandszahl ist
  noch offen).
- Technik: `modules/miete/server/zaehler-import.ts` (ZIP lesen ohne Zusatzpaket, CSV, Zusammenführen),
  `POST /api/m/miete/zaehler/import/vorschau` und `POST /api/m/miete/zaehler/import`, Oberfläche `ZaehlerImport.tsx`,
  Tests `server/test/miete_zaehler_import.test.ts` und `miete_haeuser.test.ts`.

## Zähler ausblenden und löschen, Zählerstände je Jahr

Stand 20.12.2026 (Torsten). Recht `miete.zaehler:edit`, auf beiden Seiten *Zähler* und *Versorgungsverträge*
(Kartenkopf rechts neben *Angebot* bzw. *Ablesung*; im Dialog *Zähler ändern* unten links).
- **Ausblenden** (früher Haken *Aktiv*, heute *Eingeblendet*): Der Zähler verschwindet aus beiden Listen, Ablesungen und Verträge
  bleiben und zählen in Abrechnung und Verbrauch weiter. Oben erscheint **Ausgeblendete anzeigen (n)**; dort zeigt die Karte
  *ausgeblendet* und den Knopf **Einblenden**. Ausgeblendete Zähler erzeugen keine Erinnerungen *Ablesung zum Vertragswechsel* oder
  *Versorgungsvertrag fehlt* mehr; Kündigungsfristen laufender Verträge erscheinen weiter. Richtig z. B. nach einem Zählertausch.
- **Löschen** (mit Begründung, im Änderungsprotokoll): löscht den Zähler **mit allen Ablesungen und Versorgungsverträgen**
  (samt Preisen; Dokumente bleiben in Paperless). Die Abfrage nennt die Anzahl. **Gesperrt**, solange Zähler dahinter liegen
  (Unterzähler zuerst löschen oder umhängen) oder eine Kostenart ihn als Hauptzähler nutzt. Festgeschriebene Abrechnungen bleiben
  unverändert. Einzelne **Verträge** löscht *Löschen* im Vertragsdetail oder im Dialog *Vertrag ändern*.
- **Zählerstände je Jahr**: Im Reiter *Zähler* stehen die Ablesungen jedes Zählers nach Jahren getrennt. Alle Jahre sind zugeklappt, auch das
  neueste (26.12.2026, Torsten); ein Klick öffnet sie. Die Jahreszeile zeigt Anzahl, **Verbrauch** (Summe *seit Vorablesung*, also ab der letzten Ablesung des
  Vorjahres) und den Zeitraum dazu. In der Tabelle steht neben dem Verbrauch seit Vorablesung der **Ø je Tag**: Verbrauch geteilt durch die
  Tage seit der Vorablesung (02.01.2027, Torsten); leer bei der ersten Ablesung und bei zwei Ablesungen am selben Tag.

![Reiter Zähler: Fotofeld, Diagramm und eingeklappte Jahre](miete/bilder/zaehler-jahre.png)

## Gaszähler: m³ in kWh umrechnen

Stand 20.12.2026 (Torsten). Gaszähler zählen m³, Gaspreise gelten je kWh. Im Dialog *Zähler ändern* erscheinen bei Art *Gas*
(oder Einheit m³) die Felder **Brennwert** (kWh/m³) und **Zustandszahl** – beide von der Gasrechnung, typisch etwa 11,2 und 0,95.
- **kWh = m³ × Brennwert × Zustandszahl.** Damit rechnen Versorgungsvertrag (Kosten, Hochrechnung, Monatskosten), Tarifvergleich und
  die Übernahme in Übersicht/Nebenkosten. Die Versorgungskarte zeigt den Verbrauch in kWh und nennt den Faktor.
- Die **Ablesungen** bleiben in m³; auf der Seite *Zähler* zeigt die Jahreszeile zusätzlich „≈ … kWh“.
- Fehlen die Werte bei einem Gaszähler mit Vertrag oder Angebot, warnt die Versorgungskarte.
- Die Werte gelten je Zähler für alle Jahre (sie schwanken jährlich nur leicht); für die Dokumentation und den Tarifvergleich reicht das.

## Apps und Funktionen

Die Apps sind die Grundlage für Rechte, Funktionsschalter, Hilfe und Suche. In der Oberfläche stehen sie als Teile auf der
[Seite des Hauses](#haus-als-einstieg); wo, sagt die Spalte *Zu finden unter*.

| App | Zu finden unter | Recht | Funktionen |
|---|---|---|---|
| **Übersicht** | *Alle Häuser*, *Überblick* | `miete.uebersicht:display` | **Zu erledigen**: alle Häuser auf einmal, siehe [Alle Häuser und automatische Mieten](#alle-häuser-und-automatische-mieten). **Jahr in Zahlen** (je Haus): je Monat Kaltmiete Soll/Ist, NK-Abschlag Soll/Ist, umlagefähige Kosten, davon Anteil der Mieter, **NK-Deckung** (Abschläge − Kostenanteil der Mieter), nicht umlagefähige Kosten, Ergebnis. Mietkonto je Mietverhältnis (Soll bis heute, gezahlt, davon angenommen, offen). |
| **Mieteinnahmen** | *Mieter → Mieteingänge* | `miete.zahlungen:display` / `:edit` | Eingang erfassen mit Leistungsmonat; Aufteilung wird aus dem Soll vorgeschlagen (Teilzahlung im Verhältnis, Überzahlung zur Miete) und lässt sich ändern. **Monat buchen**: für alle Mietverhältnisse den Eingang in Höhe des Solls erfassen (Dauerauftrag). **In den Folgemonat kopieren** (Kopiersymbol je Zeile): Leistungsmonat und Eingangsdatum +1 Monat, Betrag, Aufteilung und Notiz vorbelegt; ändert sich der Betrag, bleibt die Kaltmiete gleich und die Abweichung geht in den Nebenkosten-Abschlag. |
| **Laufende Kosten** | *Kosten → Rechnungen*, *Wiederkehrend* | `miete.kosten:display` / `:edit` | **Rechnungen** mit den Belegen, darunter die Kosten der Versorgungsverträge (monatlich berechnet, nur wenn vorhanden); **Wiederkehrend** siehe [dort](#wiederkehrende-kosten-verträge-ohne-zähler-bescheide). Rechnungen, Bescheide, Abschläge an Versorger mit Kostenart, Leistungszeitraum (tageweise auf Monate/Jahre verteilt), Lieferant. **Betrag aus Jahreswert**: auf den Leistungszeitraum (je Monat 1/12, angebrochene Monate tageweise) oder auf einen Monat (1/12, Leistungszeitraum = Kalendermonat); gespeichert wird der Betrag. **Paperless**: Dokument suchen und verknüpfen, Beleg per **Drag&Drop** in die Ablagefläche des Dialogs ziehen, klicken zum Auswählen oder Screenshot mit Strg+V (PDF oder Bild, eine Datei; Upload beim *Sichern* mit Regel *Kostenbeleg*, die Position wird mit dem neuen Dokument verknüpft; `belegDatei.ts`), Beleg öffnen, **Aus Paperless übernehmen** (Dokumente mit dem Schlagwort des Hauses, die noch keiner Position zugeordnet sind). |
| **Zähler** | *Zähler* | `miete.zaehler:display` / `:edit` | **Zählerstände importieren** (CSV/ZIP, siehe oben); Hauptzähler (Versorger), Unterzähler je Wohnung und **Gemeinschaftszähler** (ohne Wohnung, z. B. Waschküche, Keller, Heizungsstrom) – auch hintereinander (*Liegt hinter Zähler*), als Baum angezeigt; Ablesungen mit Verbrauch seit Vorablesung, Warnung bei fallendem Stand; **Verbrauchsdiagramm** je Zähler (siehe [Diagramm in der App Zähler](#diagramm-in-der-app-zähler)). |
| **Versorgungsverträge** | *Kosten → Verträge* | `miete.versorgung:display` / `:edit` | Je Zähler **ein** Liefervertrag (Strom, Wärmepumpe) – siehe [Versorgungsverträge](#versorgungsverträge). Je Zähler eine Karte: Verbrauch der letzten 12 Monate, aktueller Preis, **Hochrechnung** des Jahres (Nachzahlung/Guthaben gegen die Abschläge), *Kündbar bis*, Hinweise (Frist naht, Preiserhöhung mit Sonderkündigung, Lücke, fehlende Ablesung zum Wechsel), **Zeitstrahl** (Vorjahre bis Folgejahr, Preiswechsel gestrichelt), Vertragsliste mit Verbrauch, Kosten, Effektivpreis und Vorjahr, **Tarifvergleich** mit Angeboten (Vorkasse ausgeblendet, zuschaltbar), **Verbrauch je Monat** gegen das Vorjahr. Detail: Fristen, **Online-Zugang** (Kundenportal, Benutzer, Passwort auf Abruf), Kosten und Hochrechnung, **Preise ab Stichtag**, Anlagen. |
| **Balkonkraftwerk** | *Zähler → Balkonkraftwerk* | `miete.pv:display` / `:edit` | Leistung der Anlage über mehrere Jahre – siehe [Balkonkraftwerk](#balkonkraftwerk). Kennzahlen des gewählten Jahres, Ansichten *Erzeugung / Netzbezug / Zusammen / Jahre / Monate / Trend / Tage*, **Anker-Export importieren**. |
| **Nebenkostenabrechnung** | *Mieter → Abrechnung* | `miete.abrechnung:display` / `:edit` | Verteilung aller Kosten eines Abrechnungsjahres auf die Wohnungen. **Zeitraum** (Knopf oben rechts): Start- und Enddatum je Jahr, Voreinstellung 01.01.–31.12.; z. B. erstes Jahr ab Einzug 01.02.–31.12. Kosten (zeitanteilig), Zählerverbrauch und Vorauszahlungen zählen nur im Zeitraum; das Ende liegt im Abrechnungsjahr, höchstens zwölf Monate, keine Überschneidung mit dem Vor- oder Folgejahr; nicht änderbar, solange eine Abrechnung des Jahres festgeschrieben ist. Zählerstand zu Beginn = Ablesung am Vortag oder am ersten Tag (Einzugsablesung), sonst linear geschätzt – **Kostenaufteilung drucken** (PDF quer: je Kostenart Gesamtbetrag, Verteilerschlüssel, je Wohnung Betrag, Prozent und Rechenweg; Summen pro Jahr/Monat, nicht umgelegte Kosten getrennt, Ergebnis je Mietverhältnis, Erläuterung der Schlüssel; auch als Vorschau im laufenden Jahr); je Mietverhältnis Kosten, Vorauszahlungen (Ist), Nachzahlung/Guthaben, Ausweis § 35a EStG. Der Ablauf vom Prüfen bis zum Versand: siehe [Jahresabrechnung in fünf Schritten](#jahresabrechnung-in-fünf-schritten). |
| **Haus und Mieter** | *Mieter → Mieter*, Einstellungen | `miete.stammdaten:display` / `:edit` | *Mietverhältnisse* (Mieter, Wohnung, Zeitraum, Personen; **Miete/Abschlag ab Stichtag** für Mieterhöhung und neuen Abschlag), *Wohnungen* (Fläche, Eigennutzung), *Kostenarten* (umlagefähig, Verteilerschlüssel, § 35a), *Haus* (Bezeichnung, **Nutzung** vermietet/selbst bewohnt, **Balkonkraftwerk vorhanden**, Anschrift, Vermieter, IBAN für Nachzahlungen, Paperless-Schlagwort; **Weiteres Haus**, **Haus löschen**). |

## Alle Häuser und automatische Mieten

Stufe 1 von „Alles an einem Ort“ (25.12.2026). Der Regelfall läuft von selbst, gemeldet wird nur die Ausnahme.

![Alle Häuser: Hauskarten, Zu erledigen und Ablageflächen](miete/bilder/uebersicht-zu-erledigen.png)

- **Zu erledigen** zeigt die offenen Punkte aller Häuser, auf die du Zugriff hast. Der Knopf rechts springt zur Erledigung und wählt das Haus gleich mit. Es sind dieselben Einträge wie auf der Startseite; fehlende Zählerstände sind je Haus zusammengefasst.
- **Zählerfotos**: mehrere Fotos auf einmal ablegen, siehe [Mehrere Fotos auf einmal](#mehrere-fotos-auf-einmal).
- **Häuser**: Miete des laufenden Monats (eingegangen, angenommen, offen), Deckung der Nebenkosten im Jahr, Kosten je Monat. Ein Klick öffnet die Seite des Hauses.
- **Automatisch gebucht**: die angenommenen Mieten des laufenden und des letzten Monats, mit **Zahlung fehlt** und Bestätigen.

### Mieten automatisch buchen

- Der Job *Mieten: Eingänge automatisch buchen* (täglich 06:12, Administration → Jobs) bucht ab dem **3. des Monats** je Mietverhältnis die vereinbarte Miete, wenn für den Monat noch nichts erfasst ist. Schalter je Mietverhältnis: *Mieter → Mietverhältnis → Miete automatisch buchen*. Bestehende Mietverhältnisse starten im Folgemonat der Einführung, neue im laufenden Monat. Monate davor werden nie angenommen; fällt der Job aus, holt er die Monate seit dem Start nach.
- Eine solche Buchung ist eine **Annahme**, kein Zahlungseingang. Sie ist überall als „angenommen“ gekennzeichnet und im Mietkonto getrennt ausgewiesen.
- **Zahlung fehlt**: nimmt die Annahme zurück; ein Teilbetrag bleibt als Eingang stehen, der Rest ist offen. Der Job bucht diesen Monat nicht noch einmal (auch nicht nach dem Löschen eines Eingangs), und *Monat buchen* wählt ihn nicht vor.
- Wer einen **tatsächlichen Eingang** erfasst (auch über *In den Folgemonat kopieren* oder *Monat buchen*), ersetzt oder bestätigt damit die Annahme. Ein Monat zählt nie doppelt.
- Ändert sich Miete, Abschlag oder Mietende rückwirkend, folgen die Annahmen. Bestätigte Eingänge und festgeschriebene Abrechnungen bleiben unberührt.
- **Angenommene bestätigen** (*Mieter → Mieteingänge*) bestätigt alle Annahmen des Jahres auf einmal. Ab Januar erinnert *Zu erledigen* daran. Die Vorschau der Abrechnung weist angenommene Vorauszahlungen aus. **Festschreiben** der Nebenkostenabrechnung geht erst danach, denn sie darf nur tatsächliche Vorauszahlungen anrechnen.
- Ist eine Miete gebucht worden, kommt ein Push an alle mit dem Recht *Mieteinnahmen erfassen* (abschaltbar unter *Benachrichtigungen*).

![Zahlung fehlt: ganz oder teilweise](miete/bilder/zahlung-fehlt.png)

## Wiederkehrende Kosten (Verträge ohne Zähler, Bescheide)

*Haus → Kosten → Wiederkehrend* (25.12.2026). Für alles, was regelmäßig anfällt und keinen Zähler hat: Versicherung,
Grundsteuer, Müllabfuhr, Internet, Wartungsvertrag. Einmal anlegen, das Portal rechnet den Betrag tageweise in Übersicht und
Nebenkostenabrechnung ein. Es legt dafür **keine** Buchungen an.

![Wiederkehrende Kosten mit drei Beispielen](miete/bilder/wiederkehrende-kosten.png)

- **Betrag und Zahlung**: Betrag je Zahlung (monatlich bis jährlich). Ändert er sich, trägst du im Eintrag einen neuen Betrag mit
  Stichtag ein. Der alte bleibt für die Zeit davor gültig.
- **„Steht fest“ oder „geschätzt, Rechnung folgt“**: Feste Beträge brauchen keinen weiteren Beleg. Bei geschätzten erinnert der
  Arbeitsvorrat ab Januar an die Rechnung des Vorjahres. Fehlt sie bei einer umlagefähigen Kostenart für einen Teil des Abrechnungszeitraums, lässt sich die
  Nebenkostenabrechnung nicht festschreiben.
- **Rechnung** (Knopf in der Zeile): Der Beleg gehört dann zum Eintrag und ersetzt den berechneten Betrag für die Tage seines
  Leistungszeitraums. Trage den Gesamtbetrag des Zeitraums ein, nicht nur eine Nachzahlung. Die übrigen Tage rechnet das Portal weiter.
- **„Doppelt?“**: Es gibt Belege derselben Kostenart ohne Zuordnung. Hake an, welche den
  berechneten Betrag ersetzen. Die übrigen merkt sich das Portal als zusätzliche Kosten. Zwei Belege desselben Eintrags dürfen sich
  zeitlich nicht überschneiden.
- **Kündigungsfrist**: Mit *Vertrag mit Kündigungsfrist* gelten dieselben Regeln wie bei den Versorgungsverträgen (Mindestlaufzeit,
  Verlängerung, *Kündbar bis*). Nahe Fristen und Erhöhungen dieser
  Verträge stehen in der Übersicht unter *Zu erledigen*. Bei Bescheiden steht eine Erhöhung nur im Eintrag.
- **Dokumente**: Vertrag oder Bescheid per Drag & Drop oder Link am Eintrag ablegen, Ablage in Paperless wie bei den Versorgungsverträgen.
- **Eine Kostenart, eine Quelle**: Hat eine Kostenart schon einen Versorgungsvertrag, lehnt das Portal wiederkehrende Kosten dazu ab
  und umgekehrt.

![Rechnung zu wiederkehrenden Kosten erfassen](miete/bilder/wiederkehrend-rechnung.png)

Technik: Tabellen `miete.dauerkosten`, `dauerkosten_betraege`, `dauerkosten_anlagen`, Zuordnung `kosten.dauerkosten_id` (Migration
018). Rechenlogik ohne Datenbank in `server/dauerkosten.ts`, Routen in `dauerkosten-routes.ts`, gemeinsame Anlagen-Routen in
`anlagen.ts`. Rechte: `miete.kosten:display` / `:edit`.

## Belege ablegen und bestätigen

*Alle Häuser*, Überblick eines Hauses und *Kosten → Rechnungen* (25.12.2026). Rechnung oder Bescheid hineinziehen, anklicken, mit Strg+V einfügen oder am Handy
scannen, egal für welches Haus. Das Portal liest die Datei und schlägt die Kostenposition vor. Du bestätigst.

![Belege unter Kosten → Rechnungen](miete/bilder/belege-bestaetigen.png)

- **Erkannt werden** Betrag, Datum, Leistungszeitraum, Lieferant, Belegnummer, Kostenart, Haus und die passenden wiederkehrenden
  Kosten. E-Rechnungen (ZUGFeRD, XRechnung) liest das Portal aus ihren Daten, alles andere aus dem Text. Das geschieht auf dem eigenen
  Server, ohne KI und ohne fremden Dienst.
- **Es lernt mit**: Hast du einen Lieferanten schon einmal gebucht, schlägt das Portal beim nächsten Beleg dieselbe Kostenart vor.
- **„Buchen“** steht nur bei eindeutigen Vorschlägen. Sonst steht dabei, was zu prüfen ist (zum Beispiel *Haus prüfen* oder
  *Mehrere Kostenarten im Beleg: Betrag aufteilen*). **„Prüfen“** öffnet den Kostendialog mit den erkannten Werten.
- **Haus ändern**: Die Kostenarten sind je Haus verschieden, der Vorschlag entsteht nach dem Wechsel neu.
- **Nicht doppelt**: Dieselbe Datei nimmt das Portal kein zweites Mal an. Gleicher Betrag mit gleicher Belegnummer oder gleichem Datum
  und Lieferanten gibt einen Hinweis.
- **Ablage in Paperless** beim Buchen. Bis dahin liegt die Datei im Portal. Klappt die Ablage nicht, bleibt die Datei erhalten und du
  kannst sie *Erneut ablegen*. Löschst du die Position vorher, kommt der Beleg zurück in den Eingang. Ohne eingerichtetes Paperless gibt es die Ablagefläche nicht.
- **Verträge** (Police, Auftragsbestätigung) legst du weiter direkt am Vertrag oder an den wiederkehrenden Kosten ab.

![Unklaren Beleg prüfen](miete/bilder/beleg-pruefen.png)

Technik: Tabelle `miete.eingang` (Migration 019, Datei höchstens 20 MB, Prüfsumme SHA-256), Erkennung ohne Datenbank in
`server/kosten-erkennung.ts`, Routen in `server/eingang.ts`. Recht: `miete.kosten:edit` und Zugriff auf das ganze Haus.

## Jahresabrechnung in fünf Schritten

*Haus → Mieter → Abrechnung* (25.12.2026). Die Leiste oben zeigt, was erledigt ist. Die Seite öffnet beim ersten offenen Schritt; du kannst
jederzeit in jeden Schritt springen.

1. **Vollständig?** Rot sperrt das Festschreiben: Der Zeitraum läuft noch, angenommene Mieteingänge sind nicht bestätigt oder eine
   Rechnung fehlt. Gelb solltest du ansehen: zu wenig gezahlte Abschläge, ungebuchte Belege, fehlende oder geschätzte Zählerstände,
   Vermieter oder IBAN fehlen. Der Knopf rechts führt zur passenden Stelle.
2. **Vergleich.** Kosten je Kostenart gegen das Vorjahr. Sind die Zeiträume verschieden lang (zum Beispiel erstes Jahr ab Februar),
   rechnet das Portal das Vorjahr auf die Tage dieses Jahres um. Auffällig ist eine Abweichung ab 20 % und 20 €, eine neue oder eine
   fehlende Kostenart.
3. **Festschreiben.** Alle Mietverhältnisse zusammen, damit für alle derselbe Stand gilt. Darunter stehen die Verteilung und jede
   einzelne Abrechnung. **Wieder öffnen** geht mit Begründung.
4. **Neuer Abschlag.** Vorschlag sind die Kosten des Zeitraums je Monat, aufgerundet. Du übernimmst ihn, änderst ihn oder lässt den
   Abschlag, wie er ist. Er gilt ab einem künftigen Monatsersten, voreingestellt mit mindestens zwei Wochen Vorlauf. Eingetragen
   wird er beim Mietverhältnis erst mit dem Versand, denn vorher kennt ihn der Mieter nicht. Dafür brauchst du auch das Recht, Mietverhältnisse zu pflegen.
5. **Versenden.** Als E-Mail mit PDF oder auf Papier (*Übergeben* mit Datum). In der Abrechnung und in der E-Mail steht der neue
   Abschlag. *Probe an mich* schickt dir dieselbe E-Mail vorab.

![Vergleich mit dem Vorjahr](miete/bilder/abrechnung-vergleich.png)

![Neuer Abschlag](miete/bilder/abrechnung-abschlag.png)

![Abrechnung per E-Mail senden](miete/bilder/abrechnung-versenden.png)

- **Absender:** Die E-Mail geht über den E-Mail-Versand des Portals. Darf deine Adresse dort nicht senden, nimmt er einen
  Ersatzabsender, im Vereinsportal also eine Vereinsadresse, und Antworten gehen an dich. Eine eigene Adresse für die Vermietung trägst
  du unter *Administration → Schnittstellen → E-Mail-Versand* als Ersatzabsender der Anwendung `Nebenkostenabrechnung` ein. Sie braucht
  ein Konto im n8n-Workflow. Prüfe es vor dem ersten Versand mit *Probe an mich*.
- **Keine Antwort vom E-Mail-Versand:** Dann ist das Ergebnis unklar, die E-Mail kann trotzdem angekommen sein. Kläre das, bevor du noch
  einmal sendest.
- **Nachweis:** Datum, Empfänger, Absender und genau das verschickte PDF bleiben im Portal, auch wenn du die Abrechnung wieder öffnest.
  Mit eingerichtetem Paperless legt das Portal das PDF nach dem Versand dort ab. Im E-Mail-Protokoll steht keine Kopie der Abrechnung.
- **Später geändert:** Beim Erfassen von Kosten und Mieteingängen warnt der Dialog, wenn der Zeitraum schon festgeschrieben ist. Weicht
  eine Neuberechnung danach um mindestens 1 € ab, auch durch geänderte Fläche oder Personenzahl, steht die Abrechnung unter *Zu
  erledigen*, bis die Frist vorbei ist. Dort steht auch eine festgeschriebene, die noch nicht verschickt ist. Eine korrigierte Fassung
  übernimmt den schon mitgeteilten Abschlag.
- **Frist:** Die Abrechnung muss zwölf Monate nach Ende des Zeitraums beim Mieter sein, sonst entfällt eine Nachzahlung (§ 556 Abs. 3 BGB).
- Wer nur auf seine Wohnung Zugriff hat, sieht die Abrechnung ohne die Schritte.

Technik: `server/abrechnung-routes.ts` (Prüfpunkte, Festschreiben, Abschlag, Versand), `server/jahresvergleich.ts` (Vergleich, Text der
E-Mail; ohne Datenbank), Tabelle `miete.abrechnung_versand` und `abrechnungen.abschlag_*` (Migration 020),
`web/AbrechnungSchritte.tsx`, Schrittleiste `web/src/components/Schritte.tsx` (auch für Importe). Test
`server/test/miete_jahresabrechnung.test.ts`.

## Mieterwechsel

*Haus → Mieter → **Mieterwechsel*** führt durch alles, was zu einem Auszug gehört. Die Schritte gehen in beliebiger
Reihenfolge; ob einer erledigt ist, liest das Portal aus den Daten.

![Mieterwechsel: Zählerstände zum Auszug](miete/bilder/mieterwechsel-zaehler.png)

1. **Auszug**: letzter Miettag, neue Anschrift, E-Mail. Danach bucht das Portal keine Miete mehr, der letzte Monat zählt tageweise.
2. **Zählerstände**: die Zähler der Wohnung und die direkt dahinter (bei Differenzmessung auch der Hauptzähler mit allen dahinter), *Ablesen* mit dem Auszugstag
   vorbelegt. Es zählt eine Ablesung am letzten Miettag oder am Tag danach. Darunter stehen Versorgungsverträge der Wohnung,
   die nach dem Auszug weiterlaufen.
3. **Nachmieter**: anlegen mit Wohnung, Beginn und bisheriger Miete als Vorschlag, oder Leerstand. Nach einem Leerstand fragt der Schritt die Stände
   zum Einzug ab, damit der Nachmieter den Verbrauch der leeren Zeit nicht mitzahlt. Zwei Mietverhältnisse derselben Wohnung
   dürfen sich nicht überschneiden, auch beim Anlegen und Ändern unter *Mietverhältnisse*.
4. **Abrechnung**: Stand der letzten Nebenkostenabrechnung und ihre Frist.
5. **Kaution**: vereinbarter Betrag, Anlageort und jede Bewegung (Eingang, Zinsen, Abzug mit Grund, Rückzahlung). Mehr als vorhanden geht
   nicht zurück. Hinweis, wenn mehr als drei Kaltmieten vereinbart sind (§ 551 BGB). Auch während der Mietzeit über die Spalte *Kaution*.
6. **Zugang**: Tag, ab dem der Mieter im Portal nichts mehr sieht. Vorschlag: der Tag nach der Frist der letzten Abrechnung.
   Benutzer mit Zugriff auf die ganze Wohnung stehen gesondert da und lassen sich auf das Mietverhältnis begrenzen.

![Kaution eines Mietverhältnisses](miete/bilder/mieterwechsel-kaution.png)

**Verbrauch bei einem Wechsel im Jahr:** Beim Schlüssel *Verbrauch* zahlt jeder Mieter, was in seiner Mietzeit gemessen wurde. Gemeinsamer
Verbrauch geht nach Tagen (Teilung *nach Personen*: nach Personentagen), Grundkosten nach Tagen. Fehlt der Zwischenstand, schätzt das Portal
gleichmäßig nach Tagen und schreibt einen Hinweis in die Prüfung vor dem Festschreiben. Leerstand trägt der Vermieter. Vor dem 25.12.2026
teilte das Portal auch gemessenen Verbrauch nach Tagen.

**Zu erledigen:** *Zählerstände zum Auszug* (ab sieben Tage vorher, bis die Abrechnung festgeschrieben ist) und *Kaution abrechnen* (nach dem
Auszug, nach sechs Monaten orange – ein Richtwert, das Gesetz nennt keine feste Frist).

Technik: `server/mieterwechsel.ts`, Migration `021_mieterwechsel.sql` (`kautionen`, `vertraege.kaution`, `zugriff.vertrag_id`), Aufteilung in
`verteilen()` (`logik.ts`), Oberfläche `web/Mieterwechsel.tsx`, Test `server/test/miete_mieterwechsel.test.ts`.

## Meine Wohnung (Seite für Mieter)

Ein Mieter meldet sich selbst am Portal an und findet unter **Meine Wohnung** alles zu seiner Wohnung, nur aus seiner Mietzeit (25.12.2026,
Torsten):

![Meine Wohnung](miete/bilder/meine-wohnung.png)

- **Zählerstände zum Jahreswechsel**: vom 20.12. bis Ende Februar, solange ein Stand um den 31.12. fehlt, mit Knopf zum Ablesen.
- **Mein Verbrauch**: je Zähler der Wohnung und Monat mit Vorjahr und Schätzung für das Jahr (das Diagramm der Versorgungsverträge ohne errechnete Kurve), dazu der
  Vergleich mit derselben Zeit des Vorjahres (nur, wenn um die Grenzen beider Zeiträume wirklich abgelesen wurde). Stände des Vormieters fließen nicht ein. Zwischen zwei Ablesungen sind die Monate geschätzt.
- **Meine Zähler**: letzter Stand, *Ablesen* für die eigenen Zähler (mit Foto). Den letzten selbst erfassten Stand kann der Mieter löschen, etwa nach einem
  Tippfehler. Gemeinsame Zähler des Hauses nur zur Ansicht.
- **Nebenkosten**: bisher vorausgezahlt (automatisch gebuchte, noch nicht bestätigte Mieten sind ausgewiesen) und bis zum Ende des Zeitraums
  vereinbart. Der vorige Zeitraum bleibt stehen, bis seine Abrechnung verschickt ist, höchstens bis zum Ende der Abrechnungsfrist. **Voraussichtliche Kosten** erst, wenn du es je Haus
  freigibst (Einstellungen des Hauses → *Mieter sehen voraussichtliche Nebenkosten*) und eine frühere Abrechnung des Mieters verschickt ist: Je
  Kostenart zählt, was schon bekannt ist, mindestens aber so viel je Tag wie in der letzten Abrechnung. Ausgeblendete Kostenarten zählen nicht
  weiter; ein einmaliger Posten des Vorjahres kann die Schätzung zu hoch machen.
- **Meine Abrechnungen**: verschickte Abrechnungen mit Ergebnis und PDF.

**Einrichten:** Benutzer mit der Rolle *Mieter* anlegen, unter *Haus → Mieter → Person hinzufügen* seinem Mietverhältnis zuordnen. Die Rolle braucht nur
*Meine Wohnung* und *Nur Zählerstände erfassen*; weitere Rechte der Vermietung zeigen ihm zusätzlich die einzelnen Apps. Migration 022 gibt der
Rolle *Mieter* das neue Recht. Wer nur der ganzen Wohnung oder dem ganzen Haus zugeordnet ist, sieht die Seite nicht, sondern einen Hinweis: Sie
zeigt ausschließlich das eigene Mietverhältnis. **Vorschau:** Mietverhältnis öffnen → *Ansicht Mieter* zeigt dieselbe Seite mit denselben Zahlen.

Technik: `server/meine-wohnung.ts` (`GET /meine`), Oberfläche `web/MeineWohnung.tsx`, Test `server/test/miete_meine_wohnung.test.ts`.

## Balkonkraftwerk

*Haus → Zähler → Balkonkraftwerk*, sobald es eingeschaltet ist.

![Balkonkraftwerk mit Kennzahlen und Erzeugung je Monat](miete/bilder/balkonkraftwerk.png)

### Ein- und ausschalten

Einstellungen des Hauses (Zahnrad) → **Balkonkraftwerk vorhanden** (26.12.2026, Torsten). Der Schalter gilt überall:

| | Eingeschaltet | Ausgeschaltet |
|---|---|---|
| Reiter *Zähler* | Teil *Balkonkraftwerk* erscheint | nur Zähler |
| Diagramm und Hochrechnung des Stromzählers | Solaranteil sichtbar; verglichen wird nur mit Jahren, die ganz mit Anlage liefen | rechnet wie ohne Anlage, alle Jahre zählen |
| Import und Anker-Abruf | möglich, nächtlicher Abruf läuft | abgelehnt, kein Abruf |

![Schalter in den Einstellungen des Hauses](miete/bilder/haus-balkonkraftwerk.png)

- **In Betrieb seit**: Ohne Datum trägt der CSV-Import den ersten Tag ein. **Abgebaut am**: Spätere Tage werden weder
  abgerufen noch übernommen oder gezählt, und die Prognose endet dort. Die Werte bis dahin bleiben in der Statistik.
- Das Jahr des Einbaus und des Abbaus ist gemischt. Es dient der Hochrechnung des Stromzählers nicht als Erfahrung; nach dem Abbau zählen
  wieder die Jahre vor dem Einbau.
- Ausschalten löscht nichts. Nach dem Einschalten sind alle Tageswerte wieder da.
- Häuser, die schon Tageswerte oder einen Anker-Zugang hatten, sind bei der Einführung eingeschaltet worden (Migration 024).

### Daten und Kennzahlen

Stand 20.12.2026 (Torsten, Mockup `Konzepte/balkonkraftwerk/` abgenommen). Für das Haus Saarlouis (Anker Solarbank 2 E1600 Pro,
4 Module); funktioniert je Haus. Rechte `miete.pv:display` (ansehen) und `miete.pv:edit` (importieren), bei der Einführung vorbelegt
für alle Rollen mit dem entsprechenden Zählerrecht.

- **Daten**: Tageswerte aus der Anker-App, *Energie → Exportieren → Energiedetails* (CSV, Komma, Datum TT/MM/JJJJ). Spalten werden über
  den Kopf erkannt (Reihenfolge egal; Anker schreibt „‑“ als U+2011): Gesamte Solarstromerzeugung, Genutzte Solarenergie, Eigenverbrauch
  (= Hausverbrauch über die Solarbank), Netzimport, Einspeisung, Smart Plug, Solarstrom zu Haushalt/Speicher, Speicherladung/-entladung,
  PV1–PV4, CO₂. Auch Semikolon-Export mit Dezimalkomma. Gespeichert in `miete.pv_tage` (ein Tag je Haus).
- **Import** (Knopf *Anker-Export importieren*): mehrere CSV oder ZIPs auf einmal, Überschneidungen werden zusammengeführt (bei
  abweichenden Werten zählt die spätere Datei), Vorschau mit neu / schon vorhanden / Lücken. **Vorhandene Tage werden nie
  überschrieben** (wie bei den Zählerständen). Die Anlage wurde in der App einmal umbenannt („LUX“ → „Home“) – es ist dieselbe.
- **Kennzahlen** (Kopf, gewähltes Jahr): Erzeugung, selbst genutzt (Anteil an der Erzeugung), **Deckung Hausverbrauch** = selbst genutzt /
  Eigenverbrauch, **Ersparnis** = selbst genutzt × Arbeitspreis des Stromvertrags am Tag (Versorgungsverträge des Hauses, Strom, ohne
  Einspeisezähler, Haushaltsstrom vor Heizstrom; vor dem ersten bzw. zwischen Verträgen der nächstgelegene Preis, im Hinweis gezählt),
  **Vergleich mit dem Vorjahr** nur über Tage, die in beiden Jahren Daten haben (eine Datenlücke sieht sonst wie ein Einbruch aus),
  CO₂ gesamt.
- **Diagramm** *Erzeugung je Monat*: eine Säule je Jahr (die letzten fünf Jahre), gewähltes Jahr kräftig; Klick auf die Legende blendet
  ein Jahr aus. Einklappbar, damit die Reiter mehr Platz haben.
- **Reiter** *Jahre* (Klick → Tage des Jahres), *Monate*, *Tage <Jahr>*; unvollständige Zeiträume mit „n von m Tagen“. Nur der Reiter
  rollt, die Seite nicht (Regel in `web/src/styles.css`).
- Zugriff je Wohnung (Mieter) sieht das Balkonkraftwerk nicht – es gehört dem ganzen Haus.
- Stand der Daten von Torsten: 19.08.2024–31.03.2026 (541 Tage), Lücken 14.11.–26.12.2024, 05.–09.01.2026, 09.02.2026. Neuere Werte
  einfach wieder exportieren und importieren.

### Netzbezug, Eigenbedarf der Anlage und Einspeisung

Stand 20.12.2026 (Torsten). Reiter **Netzbezug <Jahr>** im Teil *Balkonkraftwerk*, Kennzahl *Netzbezug <Jahr>* im Kopf,
Spalte *Eigenbedarf* (der Anlage) in den Tabellen Jahre, Monate und Tage.

- **Je Monat** zwei Säulen: links der **Hausverbrauch** = Netzbezug (rot) + selbst genutzter Solarstrom (grün); rechts der
  **Rest der Erzeugung** = Eigenbedarf und Verluste der Anlage (orange) + Einspeisung (blau). **Je Tag**: Netzbezug mit
  gleitendem Mittel über sieben Tage.
- **Eigenbedarf und Verluste der Anlage** = Erzeugung − selbst genutzt − Einspeisung (`eigenbedarf` in `pvAuswertung.ts`). Das
  ist der Solarstrom, der weder im Haus ankam noch eingespeist wurde (Speicher- und Wandlungsverluste, Standby), zuzüglich des
  Netzstroms, den der Speicher selbst gezogen hat – „selbst genutzt“ ist im Anker-Export bereits um diesen Netzstrom gekürzt.
  An einzelnen Tagen kann der Wert negativ sein (der Speicher gibt mehr ab, als er lädt); über Monate gleicht sich das aus.
- **Netzstrom zu Speicher** (Spalte des Exports der Solarbank 3, `pv_tage.netz_speicher`, Migration 015) zeigt der Tooltip der
  orangen Säule als „davon aus dem Netz“. Ältere Exporte und der Abruf aus der Anker-Cloud liefern die Spalte nicht (0).
- Der Netzbezug wird erst gemessen, seit ein Zähler (Smart Meter) an der Anlage hängt; davor steht im Export 0. Beginnt die
  Messung mitten im Jahr, nennt die App das Datum unter dem Diagramm.
- **Handy:** Die Diagramme (Erzeugung, Netzbezug, Trend – auch auf den Zählerkarten der Versorgungsverträge) zeichnen sich in der
  Breite des Bildschirms: Monate als Anfangsbuchstaben, Legende untereinander, Summen über den Säulen entfallen. Der Rahmen
  `DIAGRAMM_RAHMEN` (`web/src/components/diagramm.ts`) verhindert, dass ein Diagramm in einem Reiter die Seite verbreitert.
- **Rollen:** Auch die Diagramme stehen in Reitern. So rollt nur der Reiter und nie die Seite; die Tabellen zeigen die Einheit
  kWh in der Überschrift statt in jeder Zelle und passen damit ohne Querrollen auf übliche Bildschirme.

### Erzeugung und Netzbezug zusammen

Stand 25.12.2026 (Torsten). Reiter **Zusammen <Jahr>** im Teil *Balkonkraftwerk* (`PvKombiDiagramm.tsx`, Rechnung `kombiJahr`).

- **Je Monat**: Erzeugung nach oben, Netzbezug nach unten, gleiche Skala. Die Linie ist die **Bilanz** = Erzeugung − Netzbezug, unter dem
  Monat steht die **Deckung** = selbst genutzt / (selbst genutzt + Netzbezug). **Je Tag**: dasselbe mit gleitendem Mittel über sieben Tage.
- Darunter: Tage mit mehr Erzeugung als Netzbezug und die Bilanz des Jahres. Sie ist ein Vergleich, keine Abrechnung – ein Überschuss im
  Sommer senkt den Netzbezug im Winter nicht.
- Bilanz und Deckung zählen erst ab dem ersten Tag mit gemessenem Netzbezug.

### Abruf aus der Anker-Cloud

Stand 20.12.2026 (Torsten: „Bau alternativ auch den Weg über die APIs“). Zusätzlich zum CSV-Import holt das Portal die Tageswerte
selbst – Knopf **Anker-Abruf** im Teil *Balkonkraftwerk* (Recht `miete.pv:edit`).

- **Einrichten**: E-Mail und Passwort eines Anker-Kontos, Region (Europa), Land. Empfohlen ist ein **zweites Anker-Konto**, dem die
  Anlage in der Anker-App freigegeben ist – eine Anmeldung mit dem Hauptkonto meldet es in der App ab. Das Passwort liegt wie die
  übrigen Server-Zugänge in der Datenbank (`miete.pv_anker`) und wird nie an die Oberfläche ausgeliefert.
- **Verbindung testen**: meldet an, zeigt die Anlage(n) und die Werte von gestern – bitte einmal mit der Anker-App vergleichen.
- **Anlage dem Haus zuordnen** (25.12.2026): Nach dem Test die Anlage wählen, die zu diesem Haus gehört – das Portal ordnet nie
  selbst zu, auch nicht bei nur einer Anlage im Konto. Ohne Zuordnung wird nichts abgerufen; eine Anlage gehört zu genau einem Haus.
- **Anderem Haus zuordnen**: Zugang und abgerufene Tage (`quelle = 'anker'`) ziehen ins andere Haus um. Dort vorhandene Tage bleiben
  unverändert, importierte CSV-Tage bleiben im bisherigen Haus (`POST /pv/anker/umziehen`).
- **Jetzt abrufen**: die letzten 14 Tage bis gestern (der laufende Tag ist unvollständig).
- **Job** *Balkonkraftwerk: Tageswerte aus der Anker-Cloud* (täglich 04:37, Administration → Jobs): ab dem Tag nach dem letzten
  gespeicherten bis gestern, füllt Lücken bis 400 Tage zurück (in Wochenabschnitten mit Pausen, Anker begrenzt die Anfragen).
- **Vorrang**: Jeder Tag trägt seine Herkunft (`pv_tage.quelle`: `csv` oder `anker`). Der CSV-Export ist maßgeblich: Ein Import
  ersetzt abgerufene Tage, ein Abruf überschreibt nie importierte Tage.
- **Zuordnung** (`anker.ts`, Endpunkt `energy_analysis`, je Abschnitt vier Anfragen): `solar_production` → Erzeugung, `home_usage` →
  Hausverbrauch, `grid` → Einspeisung (`power`) und Netzbezug (`charge_trend`), `solarbank` → Speicher entladen/geladen. Selbst
  genutzt = Hausverbrauch − Netzbezug (ohne Hausverbrauch Erzeugung − Einspeisung), CO₂ = Erzeugung × 0,363. PV1–PV4 und Smart
  Plug liefert der Abruf nicht (nur der CSV-Export).
- **Grenzen**: Anker bietet keine offizielle Schnittstelle; genutzt wird die der Anker-App, wie in den freien Projekten
  anker-solix-api, ioBroker.ankersolix2 und node-red-contrib-anker-solix. Ändert Anker sie, schlägt der Abruf fehl – die App zeigt den
  Fehler, der CSV-Import bleibt. Aus der Entwicklungsumgebung ist die Anker-Cloud nicht erreichbar: getestet gegen eine
  nachgestellte Cloud (`server/test/miete_pv_anker.test.ts`), **der erste echte Abruf ist im Live-Portal zu prüfen**.

## Shelly-Stromzähler auslesen

Stand 25.12.2026 (Torsten, für das Haus Saarlouis, Luxemburger Ring 1; geht bei jedem Stromzähler jedes Hauses). Das Portal liest einen
Shelly mit Stromzähler alle 15 Minuten und zeigt im Reiter *Zähler* Leistung und Verbrauch des Tages auf der Karte des Zählers.

![Zählerkarte mit Shelly-Zeile](miete/bilder/shelly-karte.png)

### Einrichten

Im Haus den Reiter *Zähler* öffnen und beim Stromzähler auf das Stecker-Symbol tippen (Recht `miete.zaehler:edit`), Weg wählen,
**Verbindung testen**, Werte mit der Shelly-App vergleichen, **Sichern**.

![Shelly einrichten](miete/bilder/shelly-einrichten.png)

| Weg | Wann | Angaben |
|---|---|---|
| **Direkt im Heimnetz** | Shelly und Portal-Server sind im selben Netz (oder per VPN verbunden) | Adresse, z. B. `192.168.178.50`. Nur private Adressen und Heimnetz-Namen. Der Kennwortschutz am Gerät muss aus sein. |
| **Über die Shelly-Cloud** | Shelly hängt in einem anderen Netz | Server und Autorisierungsschlüssel aus der Shelly-App (Benutzereinstellungen → Autorisierungs-Cloud-Schlüssel) und Geräte-ID. Ein Passwortwechsel in der Shelly-App macht den Schlüssel ungültig. |

- **Geräte**: 3EM und EM (erste Generation), Pro 3EM, 3EM Gen3, Pro EM, dazu Steckdosen und Relais mit Messung. *Messung*: alle Phasen
  zusammen oder nur ein Kanal.
- **Schlüssel** der Cloud: verschlüsselt mit `PORTAL_SCHLUESSEL` (`geheimnis.ts`), im Änderungsbeleg maskiert, nie an die Oberfläche.

### Verlauf und Abgleich

Der Knopf **Verlauf** in der Shelly-Zeile zeigt den Verbrauch als Diagramm mit Tabelle (26.12.2026, Torsten): **Tag** (Stunden), **Woche**,
**Monat**, **Jahr** und alle **Jahre**. Mit den Pfeilen blätterst du, ein Klick auf eine Säule öffnet den kleineren Zeitraum. Die Tabelle steht in
derselben Reihenfolge wie das Diagramm, also aufsteigend nach Uhrzeit bzw. Datum.

![Ein Tag nach Stunden](miete/bilder/shelly-tag.png)

![Ein Jahr nach Monaten](miete/bilder/shelly-jahr.png)

- **Stunden** entstehen aus jedem gelesenen Stand (`miete.shelly_messwerte`, `shellyStunden`): Der Verbrauch zwischen zwei Ständen verteilt
  sich nach der Zeit auf die berührten Stunden. Es gibt sie erst seit dem ersten Abruf mit dieser Version. Lücken über 90 Minuten sind
  gemittelt und mit Ø gekennzeichnet, ebenso mehrere Tage ohne Abruf. Die Stunden eines Tages können um den Verbrauch zwischen dem letzten
  Abruf vor und dem ersten nach Mitternacht vom Tageswert abweichen.
- **Abruf alle 15 Minuten** (Job `miete.shelly`; vorher stündlich). Ein selbst geänderter Plan unter *Jobs* bleibt.

- Gespeichert wird je Tag der letzte Stand des Zählwerks (`miete.shelly_tage`). Verbrauch = Differenz zum vorigen Tag. Fällt ein Abruf
  aus, holt der nächste ihn nach; nach mehreren Tagen Lücke verteilt der Verlauf die Summe gleichmäßig.
- Der erste Tag und der Tag nach einem Gerätetausch sind **Anfangsstand** ohne Verbrauch. Ein zurückgesetztes Zählwerk zählt ab 0.
- **Keine doppelte Zählung**: Der Shelly misst denselben Strom wie der Zähler des Versorgers (und der Netzbezug der Anker-App). Seine Werte
  stehen deshalb getrennt; Kosten, Nebenkosten und Balkonkraftwerk rechnen nicht damit.
- **Trend und Hochrechnung** (Versorgungsverträge, Entscheidung Torsten 25.12.2026) schreiben die letzte echte Ablesung mit den
  Tageswerten fort (`shellyFortschreiben`): je Tag Bezug − Einspeisung, nie unter 0, ohne den laufenden Tag. Jede neue Ablesung ist der
  neue Startwert. Tage ohne Messung (zwischen Ablesung und erstem Shelly-Tag, Gerätetausch) werden nach Saison geschätzt. Die Stände
  werden nur gerechnet, nicht als Ablesung gespeichert. Zähler ohne Shelly (Oberthal): Saisonprofil und erfasste Zählerstände wie bisher.
- **Zählerstand jetzt** (26.12.2026, Torsten): Den eigenen Stand über *+ Ablesung* am Zähler eingeben. Die Shelly-Zeile der Karte rechnet ihn
  mit dem Shelly bis zum letzten Abruf weiter (`saison.ts`, `shellyStandJetzt`), auf ganze kWh gerundet und als **Schätzung** mit dem Datum
  der Ablesung gekennzeichnet. Tage ohne Messung werden nach Saison geschätzt und genannt. Der Stand wird nur angezeigt, nie gespeichert:
  Kosten, Nebenkosten und die Erinnerung zur Ablesung bleiben davon unberührt.
- **Abgleich**: Ab zwei echten Ablesungen mit mindestens sieben Tagen Abstand vergleicht der Verlauf den Zähler mit dem Shelly.
- **Balkonkraftwerk**: Der Shelly zählt je Phase. Speist eine Phase ein, während eine andere Strom bezieht, zählt er Bezug und
  Einspeisung, der saldierende Zähler nur den Unterschied. Der Shelly kann dann mehr Bezug zeigen als der Zähler.
- **Job** *Zähler: Shelly-Stromzähler auslesen* (`miete.shelly`, alle 60 Minuten). Fehler stehen auf der Karte und im Protokoll des Jobs.
- **Grenze**: Getestet gegen einen nachgestellten Shelly und eine nachgestellte Cloud (`server/test/miete_shelly.test.ts`); der erste
  Abruf vom echten Gerät ist im Live-Portal zu prüfen.

## Trend (Prognose mit Saisonprofil)

Stand 25.12.2026 (Torsten, Mockup `Konzepte/trend/`). Zeigt je Zähler (Apps *Zähler* und *Versorgungsverträge*) und für das Balkonkraftwerk, wie sich
das Jahr voraussichtlich entwickelt. Rechenkern `server/src/versorgung/trend.ts`, Diagramm `web/src/components/zaehler/TrendDiagramm.tsx` (gemeinsam mit den Zählerständen des Vereins).

- **Eigene Erfahrung zuerst**: Saisonprofil (Anteil je Monat) aus den vollständigen eigenen Jahren, gemischt mit einem
  **Standardprofil** (eigene Jahre × n/(n+1) + Standard × 1/(n+1)); ohne eigenes Jahr gilt nur der Standard:
  Gas = Gradtagszahlen (Januar 17 %, Juli 1,33 %), Wärme/Heizstrom/Wärmepumpe = Gradtagszahlen mit 20 % Warmwasser, Strom = angelehnt an
  das BDEW-Standardlastprofil Haushalt, Balkonkraftwerk = typischer PV-Jahresgang, sonst gleichmäßig (`profilArt`).
- **Aktuelle Entwicklung**: bisher im Jahr ÷ Anteil, der laut Profil bis zur letzten Ablesung üblich ist.
- **Prognose** = Anteil × aktuelle Entwicklung + (1 − Anteil) × Vorjahr – früh im Jahr zählt das Vorjahr, später das Jahr selbst.
  **Spanne**: dieselbe Prognose mit dem Profil jedes einzelnen Erfahrungsjahres (ab zwei Jahren); die Prognose liegt immer darin.
- Zwischen zwei Ablesungen wird der Verbrauch für den Trend nach dem Standardprofil auf die Tage verteilt (nicht gleichmäßig).
- **Balkonkraftwerk im Haus** (Saarlouis): Der Stromzähler misst den Netzbezug, der Ertrag ist darin schon abgezogen. Als Erfahrung
  zählen deshalb nur Jahre nach dem Einbau (erstes volles Jahr nach dem ersten PV-Tag); im Diagramm steht der selbst genutzte
  Solarstrom grün auf dem Netzbezug (Monate mit Anker-Daten). Einspeisezähler und Häuser ohne Anlage (Oberthal) rechnen normal.
- **Diagramm** (25.12.2026, Torsten): **Balken** = Verbrauch laut Ablesungen (mit Shelly fortgeschriebene Tage schraffiert), dagegen die
  **errechnete Kurve** = Vorjahr (ohne volles Vorjahr der Plan des Vertrags) nach dem Saisonprofil verteilt. Sie kennt die Werte des
  laufenden Jahres nicht und bleibt deshalb stehen; über dem Diagramm steht die Abweichung bis zur letzten Ablesung in Prozent.
  Zuschaltbar (Vorgabe aus): Linie **aktualisierte Schätzung** = Prognose des Jahres nach demselben Saisonprofil; sie zeigt,
  wie weit die Ablesungen die errechnete Kurve verschieben (aufgelaufen mit Spanne).
  Gibt es weder ein volles Vorjahr noch einen Plan, wird ein nur teilweise abgelesenes Vorjahr nach dem Saisonprofil auf das ganze Jahr
  hochgerechnet, sofern die Ablesungen mindestens ein Viertel des üblichen Jahresverbrauchs abdecken. Das gilt nur für die Kurve;
  Prognose, Hochrechnung und Kosten bleiben davon unberührt.
- **Hochgerechnete Balken** (02.01.2027, Torsten): Der Rest des laufenden Monats und die kommenden Monate stehen als **schraffierte Balken** im
  Diagramm, aufgelaufen auf den letzten Stand gesetzt. Grundlage ist die Prognose des Jahres. Am Jahresanfang ohne volles Vorjahr folgen sie
  der errechneten Kurve, bei einem neuen Zähler ohne Vorjahr dem bisher abgelesenen Anteil. Prognose und Kosten ändern sich dadurch nicht.
- **Wirkung**: Diagramm *Trend <Jahr>* je Zählerkarte (je Monat / aufgelaufen, Vorjahr, Plan nach Saison verteilt); die
  **Hochrechnung** der Kosten schätzt den Rest des Jahres nach dem Trend statt gleichmäßig; **Verbrauch gegen Plan** vergleicht die
  Prognose des Jahres mit dem geplanten Jahresverbrauch (Warnung ab 10 %, von Torsten bestätigt). Balkonkraftwerk: Kennzahl
  *Prognose* und Reiter *Trend*.
- Tests: `server/test/miete_trend.test.ts`.

### Diagramm in der App Zähler

Jede Zählerkarte (auch Unter- und Gemeinschaftszähler) zeigt über den Ablesungen dasselbe Diagramm wie die Versorgungsverträge:

![Zählerkarte mit errechneter Kurve, Verbrauch laut Ablesungen und aktualisierter Schätzung](miete/bilder/zaehler-diagramm.png)

- **Errechnete Kurve** (durchgezogen): was zu erwarten war. **Balken**: Verbrauch laut deinen Ablesungen. **Aktualisierte Schätzung**
  (gestrichelt): die Kurve, angepasst um die bisherige Abweichung. Sie ist hier gleich eingeschaltet und lässt sich abwählen.
- **Plan getroffen?** Die Ampel neben der Überschrift vergleicht die Schätzung des Jahres mit dem geplanten Jahresverbrauch im
  Versorgungsvertrag: grün = Plan wird eingehalten, orange = bis 10 % darüber, rot = mehr als 10 % darüber oder schon verbraucht. Ohne Plan im
  Vertrag vergleicht sie den bisherigen Verbrauch mit der errechneten Kurve. Einspeisezähler haben keine Ampel.
- Über dem Diagramm steht die **Abweichung** bis zur letzten Ablesung in Prozent, im Hinweis zum Balken die des Monats (nur für
  vollständige Monate). *Aufgelaufen* summiert die Monate.
- Das **Jahr** wählst du oben auf der Seite; es gilt für alle Zähler. Gaszähler mit Brennwert und Zustandszahl rechnen in kWh.
- **Fehlt etwas**, sagt die Karte, was: Balken brauchen zwei Ablesungen; die Kurve braucht Ablesungen über einige Monate des Vorjahres oder
  einen geplanten Jahresverbrauch im Versorgungsvertrag.
- **Rechte**: `miete.zaehler:display` genügt. Wer auf Wohnungen beschränkt ist, sieht nur deren Zähler und die des Hauses, ohne Balkonkraftwerk;
  wer nur Zählerstände erfassen darf, sieht keine Diagramme.
- Technik: `GET /zaehler/trends?jahr=` (`versorgung-routes.ts`), Tests `miete_versorgung_db.test.ts` und `miete_zugriff_db.test.ts`.

## Verteilerschlüssel

| Schlüssel | Rechnung |
|---|---|
| Wohnfläche | Anteil = Fläche der Wohnung / Fläche aller Wohnungen |
| Personen | nach Personentagen (Personen × Tage je Nutzungsabschnitt); Leerstand zählt 0 Personen |
| Wohneinheiten | gleiche Teile |
| Fester Anteil | Prozent je Wohnung (z. B. 50/50 – frei vereinbar) |
| **Verbrauch** | Hauptzähler der Kostenart; jede Wohnung trägt den Verbrauch ihrer Unterzähler. **Gemeinsamer Verbrauch** – Gemeinschaftszähler (Waschküche, Keller, Heizungsstrom) und was der Hauptzähler mehr zeigt als alle Unterzähler zusammen (Treppenhaus, Außenlicht) – wird je Kostenart *nach Wohnfläche* (Standard), *nach Personen* (Personentage) oder *zu gleichen Teilen* geteilt (*Gemeinsamen Verbrauch teilen*). Liegt ein Gemeinschaftszähler hinter dem Zähler einer Wohnung (die Waschküche hängt am Stromkreis einer Partei), wird sein Verbrauch dort abgezogen. Zeigen die Zähler hinter einem Zähler mehr als dieser, meldet die Verteilung das. Fehlen Hauptzähler oder Ablesungen, wird der ganze Betrag so geteilt wie der gemeinsame Verbrauch (mit Hinweis). Hat nur eine Wohnung einen Unterzähler (**Differenzmessung**), lässt sich der Rest stattdessen der anderen Wohnung zuordnen (*Hauptzähler minus Unterzähler gehört …*). Optional **Grundkosten** in Prozent vorab nach Wohnfläche (z. B. 30 % bei Heizkosten). |
| Direkt | Beleg ist einer Wohnung zugeordnet |

Typische Einrichtung für das Haus:

- **Heizstrom** (Wärmepumpe/Nachtspeicher): Hauptzähler „Heizstrom“; je Wohnung ein Wärmemengenzähler als Unterzähler → Schlüssel *Verbrauch*, Grundkosten 30 %.
  Nur ein Zwischenzähler (z. B. OG): Rest „gehört EG“ (Differenzmessung).
  Ohne Unterzähler: *Fester Anteil* oder *Wohnfläche*.
- **Haushaltsstrom (gemeinsam)**: voreingestellt *nach Personen* je Wohnung (Personentage, Migration 003) – ohne Zähler der ganze Betrag, mit Hauptzähler „Hausstrom“
  und Zwischenzählern der gemeinsame Rest.
- **Waschküche/Keller oder Heizungsstrom im Zähler einer Partei**: Hausanschluss als Hauptzähler, je Partei ein Unterzähler, hinter dem Unterzähler der Partei
  der Gemeinschaftszähler „Waschküche“ (ohne Wohnung). Beispiel: Mama 2.250 kWh, Nils & Sophia 3.000 kWh inkl. Waschküche 600 kWh, nach Fläche (gleich groß)
  → Mama 2.250 + 300 = 2.550, Nils & Sophia 2.400 + 300 = 2.700 kWh; nach Personen (1 : 2) → 2.450 / 2.800 kWh.
- **Telefon/Internet** (gemeinsamer Anschluss): *Wohneinheiten (gleiche Teile)*, umlagefähig – keine Betriebskosten nach BetrKV, nur bei vertraglicher Vereinbarung umlegen.
- Eigener Haushaltsstrom einer Partei mit eigenem Vertrag beim Versorger gehört nicht in die Abrechnung.

**Zeitanteile:** Nutzungsabschnitte je Wohnung (Mietverhältnis, Eigennutzung, Leerstand) werden lückenlos gebildet; jeder Mieter
trägt seine Tage. Der Anteil der selbst bewohnten Wohnung und des Leerstands bleibt beim Vermieter. Verbrauch im Zeitraum = Stand am
Ende − Stand am Vortag des Beginns; fehlt eine Ablesung genau am Stichtag, wird zwischen zwei Ablesungen linear geschätzt. Ohne
eingrenzende Ablesungen verteilt die Abrechnung nach Wohnfläche und zeigt einen Hinweis.

**Heizkostenverordnung:** In einem Zweifamilienhaus, in dem der Vermieter eine Wohnung selbst bewohnt, gilt sie nicht zwingend
(§ 2 HeizkostenV) – Schlüssel frei vereinbar. Bei anderen Häusern: 50–70 % nach Verbrauch (Grundkosten 30–50 %).

## Versorgungsverträge

Stand 19.12.2026 (Torsten): ein Vertrag je Zähler, Kosten gehen direkt in die Nebenkosten, Strom und Wärmepumpe reichen.
Seit 02.01.2027 hat der Verein dieselben Verträge ([Zählerstände](tco/zaehlerstaende.md)): gemeinsamer Kern `server/src/versorgung/`, gemeinsame Seite
`web/src/components/zaehler/Versorgung.tsx`. Änderungen dort wirken in beiden Apps; Wasserzähler rechnen mit €/m³.

- **Vertrag**: Zähler, Status (*aktiv*, *gekündigt*, *beendet*, *Angebot*), Anbieter, Tarif, Vertrags-/Kundennummer, Marktlokation,
  Lieferbeginn/Ende, Mindestlaufzeit, Kündigungsfrist (Tage/Wochen/Monate), Verlängerung danach (0 = jederzeit kündbar),
  Preisgarantie bis, Bonus gesamt, Vorkasse, Kostenart (leer = nur Auswertung).
- **Online-Zugang** (19.12.2026): je Vertrag Adresse des Kundenportals (ohne `https://` eingegeben wird es ergänzt),
  Benutzername und Passwort – im Dialog *Ändern* unten. Im Detail Abschnitt *Online-Zugang*: Adresse öffnet in neuem Tab,
  Benutzername mit *Kopieren*, Passwort verdeckt mit *Anzeigen* (Auge) und *Kopieren*. Schutz: das Passwort steht **nie in der
  Vertragsliste**, es wird nur auf Abruf geladen (`GET /api/m/miete/versorgung/:id/zugang`) und nur mit Pflegerecht
  (`miete.versorgung:edit`) – wer nur ansehen darf, sieht „hinterlegt“. In den Änderungsbelegen ist es maskiert, in der
  Datenbank verschlüsselt, sobald `PORTAL_SCHLUESSEL` gesetzt ist ([Sitzungen und Geheimnisse](portal/sicherheit-anmeldung-sitzungen.md)).
  Passwort leeren und sichern = löschen.
- **Preise ab Stichtag** (brutto): Arbeitspreis ct/kWh, Grundpreis €/Monat, Abschlag €/Monat. Preisänderung = neue Zeile.
  Jede Zeile lässt sich ändern (Stift), auch *Gültig ab*. Wird der Lieferbeginn im Vertrag verschoben, wandert der erste
  Preis mit, wenn er ab dem alten Beginn galt oder erst nach dem neuen beginnt (z. B. Grundversorgung rückwirkend ab Wechsel).
- **Monatlicher Abschlag** (20.12.2026, Torsten): auch im Dialog *Vertrag ändern* (vorbelegt mit dem heute gültigen Abschlag).
  Geändert fragt das Portal *Neuer Abschlag gilt ab* (Standard 1. des Monats) und legt einen neuen Stand unter *Preise ab
  Stichtag* an – Arbeits- und Grundpreis bleiben, die Abschlagshistorie für Hochrechnung und Nachzahlung bleibt erhalten.
- **Ein Vertrag je Zähler**: Überschneidungen liefernder Verträge werden abgelehnt. Beim Anlegen des Nachfolgers kann der
  laufende Vertrag zum Vortag beendet werden (*gekündigt* bzw. *beendet*). Angebote dürfen sich überschneiden.
- **Kosten** = Verbrauch aus den Ablesungen (Grenzen wie in der Abrechnung, sonst linear) × Arbeitspreis je Preisperiode +
  Grundpreis (monatsgenau anteilig) − Bonus (auf die ersten 12 Monate verteilt). Ohne eingrenzende Ablesung geschätzt (s. u.);
  gibt es nicht einmal zwei Ablesungen, zählt nur der Grundpreis (Hinweis in der Abrechnung).
- **In die Nebenkosten**: Mit Kostenart (vorgeschlagen: die Kostenart, deren Hauptzähler der Zähler ist) wird der Vertrag in
  Übersicht und Nebenkostenabrechnung zur Kostenposition dieser Kostenart. **Belege derselben Kostenart werden im
  Vertragszeitraum ersetzt** (mit Leistungszeitraum anteilig für die nicht abgedeckten Tage, ohne ganz) – Abschläge und
  Jahresrechnung des Versorgers zählen also nicht doppelt. Verteilt wird wie bisher nach dem Schlüssel der Kostenart.
- **Verbrauch der letzten 12 Monate**: bis zur letzten Ablesung; mit kürzerer Historie aus der Rate zwischen erster und letzter
  Ablesung hochgerechnet (gekennzeichnet). Grundlage für Tarifvergleich und Hochrechnung.
- **Hochrechnung je Vertrag und Jahr**: bis zur letzten Ablesung gemessen (mit Shelly bis gestern fortgeschrieben), danach nach dem
  Saisonprofil, ohne Trend mit dem Tagesdurchschnitt der letzten 12 Monate – Kosten, Abschläge laut Vertrag, Nachzahlung/Guthaben, kostendeckender Abschlag.
- **Fristen**: nächstes mögliches Ende (Mindestlaufzeit, danach Verlängerung bzw. jederzeit mit Frist), *kündbar bis*
  (Eingang beim Anbieter), Ampel gelb ab acht Wochen vor Frist bzw. Ende der Preisgarantie, rot bei angekündigter
  **Preiserhöhung** (Sonderkündigung bis zum Vortag des Wirksamwerdens) oder abgelaufenem Ende bei Status *aktiv*.
- **Tarifvergleich**: aktueller Tarif mit dem jüngsten (auch angekündigten) Preis gegen Angebote, je 1. Jahr (mit Bonus) und
  Folgejahre, Differenz zum aktuellen Tarif. Angebote mit **Vorkasse** sind ausgeblendet und lassen sich zuschalten.
- **Vorbelegung aus Dokument**: PDF (Auftrags-/Vertragsbestätigung, Preisblatt, z. B. CHECK24/EnBW) in *Vertrag anlegen*
  ziehen → Text lokal mit pdftotext (gescannt: tesseract), **keine KI**; erkannt werden Anbieter, Tarif, Vertrags-/Auftrags-/
  Kundennummer, Marktlokation, Zählernummer (→ Zähler und Kostenart), Lieferbeginn, Arbeitspreis (ct oder €/kWh), Grundpreis
  (€/Jahr → €/Monat), Abschlag, Boni (Sofort-, Neukunden-, Wechselbonus … je Art einmal), Preisgarantie (Monate oder Datum),
  Mindestlaufzeit, Kündigungsfrist, Verlängerung, Vorkasse. Die Datei geht mit dem Sichern nach Paperless. Im Detail eines
  bestehenden Vertrags: abgelegtes PDF wird ebenfalls ausgelesen → *Erkannte Werte übernehmen* bzw. *als neuen Preis vormerken*.
- **Anlagen**: Anlagen-Rahmen (`AnlagenRahmen`), Ablagekontext *Versorgungsvertrag* (`versorgung.vertrag`: Titel
  „Versorgungsvertrag {zaehler} – {anbieter} {tarif}“, Korrespondent = Anbieter, Tags „Versorgungsvertrag, {objekt}“); das Portal
  speichert nur die Verknüpfung (`miete.versorgung_anlagen`), Links möglich – auch schon beim neuen Vertrag
  (*Link verknüpfen* bzw. **Paperless-Dokument verknüpfen**; vorgemerkt, mit dem Sichern verknüpft). Die Suche des Rahmens läuft
  im **Paperless der Vermietung**, nie im TCO-Paperless (20.12.2026, Torsten: „Suche im Kontext“; `PaperlessSuche.tsx`); der
  gewählte Treffer hängt als Paperless-Dokument am Vertrag (`paperless_id`, Symbol „in Paperless abgelegt“), nicht als Link.
- **Seit Vertragsbeginn** (20.12.2026, Torsten): Die Vertragsliste zeigt je Vertrag Verbrauch und Kosten ab Vertragsbeginn bis zur
  letzten Ablesung im Vertrag (bzw. Vertragsende), ohne Schätzung darüber hinaus; „*“ = Teil geschätzt (Ablesung zum Beginn fehlt).
- **Folgevertrag** (20.12.2026, Torsten): abgeschlossener Vertrag mit Lieferbeginn in der Zukunft. Kein eigener gespeicherter
  Status – solange der Beginn in der Zukunft liegt, zeigt das Portal „Folgevertrag ab …“, am Startdatum wird er von selbst der
  laufende Vertrag (kein Job nötig). Anlegen über **Folgevertrag** auf der Zählerkarte (Beginn vorbelegt: Tag nach dem Ende bzw.
  nächstmöglichen Ende des laufenden Vertrags, der laufende Vertrag endet am Vortag) oder im Angebot **Als Folgevertrag
  abschließen**. Die Karte zeigt den Wechseltag; meist kündigt der neue Anbieter, sonst gilt *kündbar bis* am alten Vertrag.
- **Geplanter Jahresverbrauch** (kWh/Jahr, Angabe beim Abschluss, Grundlage des Abschlags): Feld je Vertrag, aus der
  Auftragsbestätigung erkannt („Jahresverbrauch“, „voraussichtlicher Verbrauch“ …). Spalte *Plan / Jahr*, Kachel **Verbrauch
  gegen Plan** (Ist der letzten 12 Monate und Hochrechnung gegen Plan); mehr als 10 % darüber → Warnung mit kostendeckendem Abschlag.
- **Zähler**: Die Zählerkarte zeigt den laufenden Vertrag mit *kündbar bis* und Ampel, Knopf *Verträge*.
- **Dokumente per Drag & Drop** (auch Strg+V) auf die ganze Seite oder auf die Karte eines Zählers: Ablage im Paperless der
  Vermietung (dieselbe Anbindung wie Kostenbelege und Nebenkostenabrechnungen). PDFs werden ausgelesen; passt der Anbieter zum
  laufenden Vertrag des Zählers (z. B. Preisänderung), landet das Dokument dort und das Detail zeigt *Erkannte Werte übernehmen*,
  sonst öffnet *Vertrag anlegen* vorbelegt mit vorgemerkten Dateien.
- **Laufende Kosten**: eigener Abschnitt *Versorgungsverträge (monatlich berechnet)* je Vertrag und Monat (Verbrauch, Arbeit,
  Grundpreis, Bonus, Betrag, Abschlag; *abgelesen* oder *geschätzt*), in den Kennzahlen enthalten. Belege derselben Kostenart
  sind durchgestrichen bzw. mit dem Anteil markiert, der außerhalb des Vertrags weiter zählt (`GET /api/m/miete/kosten/versorgung`).
- **Schätzung**: Bis zur letzten Ablesung zählen immer die Zählerstände. Nur die Tage danach (laufender Monat, Jahresende vor der
  Ablesung) bzw. vor der ersten Ablesung rechnet das Portal mit dem Tagesdurchschnitt der letzten 12 Monate – in der Vertragsliste
  („*“), Übersicht, laufenden Kosten und Abrechnung (dort mit Hinweis).

## Arbeitsvorrat (Startseite, Block „Vermietung“)

- **Miete offen** je Mietverhältnis (Soll seit Jahresbeginn − Eingänge; der laufende Monat zählt ab dem 6.).
- **Mieten <Vorjahr> bestätigen** – solange automatisch gebuchte Mieten des Vorjahres nicht bestätigt sind.
- **Nebenkostenabrechnung <Vorjahr> erstellen** – solange ein Mietverhältnis des Vorjahres nicht festgeschrieben ist; ab Oktober rot (Frist § 556 Abs. 3 BGB: 12 Monate nach Ende des Abrechnungszeitraums).
- **Nebenkostenabrechnung <Jahr> versenden** bzw. **weicht ab** – festgeschrieben, aber noch nicht verschickt, oder Daten danach geändert (bis zur Frist).
- **Zählerstände zum Auszug**, **Zählerstände zum Einzug** (nach Leerstand), **Kaution abrechnen**, **Mietzeiten überschneiden sich** und
  **Zugriff prüfen** (Mieter sieht die ganze Wohnung) – siehe [Mieterwechsel](#mieterwechsel).
- **Zählerstand zum Jahreswechsel** – im Januar/Februar je Zähler ohne Ablesung um den 31.12.
- **Zähler ablesen** – Ableseintervall des Zählers überschritten ([Fälligkeit](#ableseintervall-und-fälligkeit)).
- **Versorgungsvertrag** – Kündigungsfrist in den nächsten acht Wochen, Ende der Preisgarantie, Preiserhöhung (Sonderkündigung),
  Lücke ohne Vertrag und **Ablesung zum Vertragswechsel** (ab 14 Tage vor dem Stichtag, solange am Vortag/Stichtag keine Ablesung vorliegt).
- Störungen des Paperless-Zugangs meldet der Kern (Administration).

## Paperless

- Zugang **Paperless-ngx Vermietung** (`miete.paperless`), Prüfung auf eindeutige Adresse wie bei allen Bereichen.
- Ablagekontexte (Administration → Schnittstellen → Paperless → Vermietung): *Kostenbeleg* (`kosten.beleg`: Titel „{kostenart} {zeitraum} – {lieferant}“, Korrespondent = Lieferant, Tags „Nebenkosten, {objekt}“) und *Nebenkostenabrechnung an den Mieter* (`abrechnung`).
- Verknüpfung wird im Portal gespeichert (`miete.kosten.paperless_id`, `miete.abrechnungen.paperless_id`, `miete.versorgung_anlagen.paperless_id`); Belege öffnet das Portal über `GET /api/m/miete/paperless/:id/datei` (Ablage intern, nichts verlässt das Haus).
- **Suche im Kontext** (20.12.2026): `GET /api/m/miete/paperless/suche?q=` – Livesuche (Volltext, Fundstelle, Nummer ab einer Ziffer, ohne Begriff die neuesten Dokumente) nur im Paperless der Vermietung, Antwort `{ treffer, hinweis }` wie die TCO-Dokumentensuche (gemeinsamer Kern `server/src/lib/paperless-volltext.ts`). Genutzt in *Laufende Kosten → Suchen* und im Anlagen-Rahmen der Versorgungsverträge. Recht: Laufende Kosten, Nebenkostenabrechnung oder Versorgungsverträge ansehen, und **kein Eintrag unter Zugriff** (`paperlessFreiPruefen` in `zugriff.ts`): Das private Paperless hält die Dokumente aller Häuser, deshalb suchen, öffnen nicht verknüpfter Dokumente und Verknüpfen per Nummer nur ohne Beschränkung auf Häuser oder Wohnungen.
- Das Ablagefeld unten in der Seitenleiste gehört zum TCO (legt im Vereins-Paperless ab) und ist auf Seiten der Vermietung ausgeblendet; hier legen die Ablageflächen der Seiten im Paperless der Vermietung ab.
- Test: `server/test/miete_paperless_suche.test.ts` (zwei Paperless-Attrappen: das des Vereins wird nie gefragt).

## Technik

| Datei | Inhalt |
|---|---|
| `modules/miete/server/migrations/001_miete.sql` | Schema `miete`: objekt, einheiten, vertraege, konditionen, zahlungen, zaehler, ablesungen, kostenarten (mit Vorbelegung nach BetrKV), kosten, abrechnungen; Änderungsbelege |
| `modules/miete/server/logik.ts` | Reine Rechenlogik: Aufteilung, Soll je Monat, Zeitanteile, Zählerstände, Verteilung, Abrechnung – Test `server/test/miete_logik.test.ts` |
| `modules/miete/server/daten.ts` | Lesen, Monatsübersicht, Abrechnung eines Jahres |
| `modules/miete/server/index.ts` | Modul, Rechte, Routen (`/api/m/miete/...`), Arbeitsvorrat |
| `modules/miete/server/paperless.ts`, `pdf.ts` | Anbindung, Ablagekontexte, PDF der Abrechnung (Gotenberg) |
| `modules/miete/web/*` | Apps der Oberfläche |
| `server/test/miete.test.ts` | Durchlauf mit Datenbank: zwei Parteien, Heizstrom mit Unterzähler, Einnahmen, Übersicht, Abrechnung, Rechte |
| `server/test/miete_gemeinschaftszaehler.test.ts` | Gemeinschaftszähler hinter einem Unterzähler, Teilung nach Fläche/Personen/gleichen Teilen, Kreisprüfung |
| `modules/miete/server/migrations/002_gemeinschaftszaehler.sql` | Kostenart: `gemeinsam_schluessel` (flaeche, personen, einheiten) |
| `modules/miete/server/migrations/003_hausstrom_personen.sql` | Haushaltsstrom (gemeinsam) auf *nach Personen* |
| `modules/miete/server/migrations/004_kostenart_telefon.sql` | Kostenart *Telefon/Internet* (zu gleichen Teilen, umlagefähig) |
| `modules/miete/server/migrations/005_abrechnungszeitraum.sql` | Tabelle `abrechnungszeitraeume` (Jahr, von, bis; ohne Eintrag Kalenderjahr); 2026 ab 01.02., wenn ein Mietverhältnis an diesem Tag beginnt |
| `modules/miete/server/migrations/006_versorgungsvertraege.sql` | Tabellen `versorgung`, `versorgung_preise`, `versorgung_anlagen`; Rechte aus dem Zählerrecht vorbelegt |
| `modules/miete/server/migrations/007_versorgung_zugang.sql` | Online-Zugang je Vertrag (`zugang_url`, `zugang_benutzer`, `zugang_passwort` – im Änderungsbeleg maskiert) |
| `server/src/versorgung/*.ts` | Gemeinsam mit dem Verein: Kosten, Fristen, letzte 12 Monate, Hochrechnung, Tarifvergleich (`vertrag.ts`, `auswertung.ts`), Trend (`trend.ts`), Preiseinheit (`preis.ts`), Erkennung aus PDF ohne KI (`erkennung.ts`), Anlagen, Routen (`routes.ts`) |
| `modules/miete/server/versorgung.ts` | Nur Vermietung: Gas-Umrechnung, Übernahme in die Nebenkosten |
| `modules/miete/server/versorgung-routes.ts` | Routen `/api/m/miete/versorgung…`, Arbeitsvorrat |
| `web/src/components/zaehler/Versorgung.tsx`, `TrendDiagramm.tsx`, `web/src/components/AblageZiel.tsx` | Gemeinsame Seite der Verträge, Diagramm, Zählerkarte als Ablageziel; `modules/miete/web/Versorgung.tsx` stellt sie für *Kosten → Verträge* ein |
| `modules/miete/server/migrations/009_gas_umrechnung.sql` | `zaehler.brennwert`, `zaehler.zustandszahl`; Umrechnung `kwhFaktor`/`preisStaende` in `versorgung.ts` |
| `modules/miete/web/ZaehlerAktionen.tsx` | Zähler ausblenden/einblenden, löschen und Schalter *Ausgeblendete anzeigen* – gemeinsam für *Zähler* und *Versorgungsverträge*; Routen `POST /zaehler/:id/aktiv`, `DELETE /zaehler/:id` |
| `server/test/miete_versorgung.test.ts`, `miete_versorgung_db.test.ts` | Logik und Erkennung; Durchlauf mit Datenbank (Wechsel, Übernahme in die Abrechnung) |
| `modules/miete/server/migrations/008_mehrere_haeuser.sql` | Mehrere Häuser: `objekt.nutzung` (vermietet/eigen), `objekt.sort`; `objekt_id` an Wohnungen, Zählern, Kostenarten, Kosten, Abrechnungszeiträumen; Bestand = Haus 1 |
| `modules/miete/server/haus.ts`, `modules/miete/web/haus.tsx` | Gewähltes Haus je Anfrage (`x-miete-haus`), Prüfung „gleiches Haus“; Haus der Hausseite, `mitHaus()` je App |
| `modules/miete/web/bereiche.ts`, `HausSeite.tsx`, `HausNeu.tsx`, `Ansichten.tsx` | Seite eines Hauses: Reiter, Rechte, Adressen, Weiterleitung alter Links, Menü |
| `modules/miete/server/migrations/024_balkonkraftwerk_schalter.sql` | `objekt.pv`, `pv_seit`, `pv_bis` |
| `server/test/miete_haeuser.test.ts` | Wohnhaus neben dem Mietshaus: getrennte Daten, Versorgungsvertrag und Kosten, keine Mieter/Abrechnung, Hausgrenzen, Löschen |
| `modules/miete/server/migrations/013_balkonkraftwerk.sql` | Tabelle `pv_tage` (Tageswerte der Anker-App je Haus) |
| `modules/miete/server/pv.ts`, `pv-routes.ts` | Anker-CSV lesen und zusammenführen, Strompreis am Tag; Routen `GET /pv`, `POST /pv/import/vorschau`, `POST /pv/import`, `GET /pv/kpi` |
| `modules/miete/web/Balkonkraftwerk.tsx`, `PvNetzDiagramm.tsx`, `pvAuswertung.ts` | App *Balkonkraftwerk* (Kennzahlen, Reiter mit Monatsdiagramm, Netzbezug, Tabellen, Import); Summen je Jahr/Monat, Eigenbedarf der Anlage, Vorjahresvergleich |
| `server/test/miete_pv.test.ts`, `miete_pv_db.test.ts` | Parser, Zusammenführen, Preis am Tag, Auswertung; Import je Haus ohne Überschreiben, Ersparnis, Kachel |
| `modules/miete/server/migrations/011_zugriff.sql`, `zugriff.ts` | Zugriff je Haus bzw. Wohnung (`miete.zugriff`), zentrale Prüfung aller Routen |
| `modules/miete/server/ablese-erinnerung.ts` | Job und Push-Art der monatlichen Erinnerung an die Zählerstände |
| `server/test/miete_zugriff_db.test.ts` | Mieter auf seine Wohnung beschränkt: Sichtbarkeit, Ablesungen, Abrechnungsanteil, ganzes Haus, Pflege, Erinnerung |
| `server/test/miete_abrechnungszeitraum.test.ts` | Abrechnungszeitraum: Prüfregeln, Verbrauch ab Einzugsablesung, erstes Jahr ab Einzug mit Wärmepumpe zu gleichen Teilen |
| `modules/miete/server/migrations/017_mieten_automatik.sql`, `mieten-automatik.ts`, `modules/miete/web/ZahlungFehlt.tsx` | Automatische Mieten: `zahlungen.angenommen`, `vertraege.auto_ab`, `zahlung_fehlt`; Job, Abgleich mit der Miethöhe; Dialog |
| `modules/miete/server/cockpit.ts` | `GET /cockpit`: offene Punkte, Zahlen je Haus und Annahmen über alle Häuser |
| `server/test/miete_automatik.test.ts` | Annahme, Ersetzen, fehlende Zahlung, geänderte Miete, Sperre beim Festschreiben, Zugriff |
| `modules/miete/server/migrations/016_shelly.sql`, `023_shelly_messwerte.sql`, `shelly.ts`, `shelly-routes.ts`, `saison.ts`, `modules/miete/web/Shelly.tsx` | Shelly-Stromzähler: Tabellen `shelly`, `shelly_tage`; Lesen (Heimnetz, Cloud), Tageswerte, Abgleich; Routen `/zaehler/:id/shelly…`, Job; Karte, Verlauf, Einrichtung |

## Nächste Ausbaustufen (nicht umgesetzt)

1. **Bankimport** (CSV/CAMT) mit Zuordnung der Mieteingänge über Verwendungszweck/IBAN – Baustein wie *Bankimport* im Verein.
2. ~~Seite „Meine Wohnung“ für Mieter~~ – umgesetzt 25.12.2026, siehe oben.
3. **Wiederkehrende Kosten** (Abschläge an Versorger automatisch je Monat anlegen) und Abgleich mit der Jahresendabrechnung des Versorgers – für Strom/Wärmepumpe mit Versorgungsvertrag erledigt (Kosten aus Vertrag), Abgleich mit der Versorgerrechnung offen.
4. **Anlage V / Steuer**: Einnahmen-/Werbungskostenübersicht je Jahr (Kaltmiete, umgelegte Nebenkosten, Abschreibung, Zinsen).
5. ~~Mehrere Häuser~~ – umgesetzt 20.12.2026 (vermietet oder selbst bewohnt). Offen: Rechte je Haus, Versorgungsverträge für Gas/Wasser/Internet.
6. Abgeschaltete Funktionen über den Funktionsschalter (z. B. „Monat buchen“).

## Zählerstände erfassen wie beim TC Oberthal

Stand 20.12.2026 (Torsten: „Übernimm die Zählerfunktionalitäten aus dem TCO-Instandhaltungskapitel“). Die Vermietung nutzt
denselben Baustein wie *TC Oberthal → Instandhaltung → Zählerstände* – Dialog, Handy-Seite, QR-Code und Prüfregeln gibt es nur
einmal im Kern (Wiederverwendung statt Kopie):

| Teil | Datei |
| --- | --- |
| Prüfregeln (Verbrauch, Überlauf, Ø je Tag, Plausibilität) | `server/src/zaehlerstand.ts` |
| Eingabe, Foto lesen, Warnung durchsetzen (409) | `server/src/lib/zaehlerstand.ts` |
| Dialog, Handy-Rundgang, QR-Dialog | `web/src/components/zaehler/StandErfassung.tsx` |
| Foto im Browser verkleinern | `web/src/foto.ts` |

**Was neu ist** (Recht `miete.zaehler:edit`, Seite *Zähler*):
- **Ablesung** öffnet den gemeinsamen Dialog *Zählerstand erfassen*: Datum (nicht in der Zukunft), Stand mit Komma,
  **Art** *Ablesung* oder *Schätzung*, Notiz und **Foto vom Zählwerk** (Kamera am Handy, vor dem Hochladen verkleinert).
- **Prüfung schon beim Tippen**: „Verbrauch seit … (Ø … je Tag)“. **Gesperrt** sind ein Stand kleiner als der vorige („Wurde der
  Zähler getauscht? Dann einen neuen Zähler anlegen und den alten ausblenden.“), größer als der folgende, ein Datum in der
  Zukunft und ein zweiter Stand am selben Tag (bisher wurde der alte still überschrieben). **Warnung** mit *Trotzdem sichern* bei
  mehr als dreimal so hohem Verbrauch wie üblich (ab drei bisherigen Abschnitten) oder über 60 Tagen ohne Verbrauch.
- Tabelle je Jahr: Schätzungen gelb markiert, neue Spalten **Erfasst von** und **Foto** (Kamera-Symbol zeigt das Foto im Portal, mit **Schließen**), je Zeile
  **Ändern** (Stift, gleicher Dialog, Foto ersetzen oder entfernen) und **Löschen** (mit Begründung im Änderungsprotokoll).
- **QR-Code** im Kartenkopf (neben *Ablesung*): zum Ausdrucken und Aufkleben; er öffnet am Handy
  `/miete/zaehler/erfassen?haus=<Haus>&zaehler=<Zähler>` – das Haus steckt im Code, auch bei mehreren Häusern.
- **Am Handy erfassen** (Kopfzeile, am Handy im Menü „…“): Rundgang durch alle eingeblendeten Zähler des Hauses in der Reihenfolge
  der Seite (Hauptzähler, dahinter seine Unterzähler). Nach *Zählerstand sichern* steht oben die Bestätigung mit
  **Weiter: <nächster Zähler>**. Ausgeblendete Zähler fallen aus dem Rundgang.
- Seit 02.01.2027 auch hier: [Ableseintervall und Fälligkeit](#ableseintervall-und-fälligkeit) und [Auswertung](#zähler-auswerten-und-jahre-vergleichen).
- Bewusst **nicht** übernommen (Vorschlag 20.12.): Zählerwechsel *Ausbau/Einbau* (hier: neuer
  Zähler, alter ausblenden; die Tabelle erlaubt ohnehin nur einen Stand je Tag), Überlauf (keine Stellenzahl hinterlegt).
  Den **Ablesebogen als PDF** braucht Torsten nicht (20.12.2026).
- Datenbank: Migration `miete/011_ablesung_foto.sql` (Spalten `art`, `foto`, `foto_typ`, `erfasst_von`; Foto wird im
  Änderungsprotokoll maskiert). Schnittstellen: `POST …/zaehler/:id/ablesungen/pruefen`, `POST …/zaehler/:id/ablesungen`,
  `PUT …/ablesungen/:id`, `DELETE …/ablesungen/:id` (Begründung), `GET …/ablesungen/:id/foto`, `GET …/zaehler/:id/qr`
  (braucht die Portal-Adresse unter Administration → Einstellungen). Alle prüfen, dass der Zähler zum gewählten Haus gehört.
- Am Handy geprüft (360 px und iPhone 13): kein seitliches Überlaufen, Zahlentastatur mit Komma im Feld *Zählerstand*
  (gilt auch für den TC Oberthal), Aktionen der Ablesetabelle bleiben rechts fest stehen.
- **Recht „Nur Zählerstände erfassen“** (`miete.ablesung:edit`, Torsten 20.12.2026: „eigenes Recht bauen“), z. B. für einen
  Hausmeister: Administration → Rollen → Vermietung → Zähler. Damit darf man Stände **erfassen** (Handy-Seite per QR-Code oder über die
  vorhandene Kachel **Zähler**, die ihn direkt zur Erfassung führt – bewusst keine zweite Kachel, Torsten 20.12.2026; mit Foto und Prüfung) und sieht je Zähler nur den **letzten Stand** – kein Ändern, Löschen, Import, keine
  Zählerpflege, keine Wohnungen, Verträge oder Kosten. *Erfasst von* zeigt den angemeldeten Benutzer; einen festen
  Erfassungsbenutzer gibt es nicht. *Zähler pflegen* (`miete.zaehler:edit`) setzt das neue Recht voraus; Migration
  `miete/012_recht_ablesung.sql` gibt es allen Rollen, die bisher Zähler pflegen durften. Wer zusätzlich *Zähler anzeigen* hat, sieht
  auf der Seite *Zähler* die Knöpfe *Ablesung* und *Am Handy erfassen*, aber nicht *Ändern*/*Löschen*.
- Test: `server/test/miete_ablesungen.test.ts`.
