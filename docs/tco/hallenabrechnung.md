# Rechnungen verwalten

**Umbenannt am 26.12.2026 (früher „Hallenabrechnung“):** Die App rechnet längst auch Winterhallenrunde, Sponsoring, Gutscheine und Schlüsselpfand ab. Geändert sind Menü, Kachel (Unterzeile „Halle, Winterrunde, Sponsoren, Gutscheine: abrechnen, versenden, Zahlung verfolgen“), Seitentitel, Rechte- und Funktionsverzeichnis, Jobs-Bereich und alle Verweise in anderen Apps. Unverändert: Pfad `/tco/halle`, Rechte `tco.halle:*`, Tabellen, Ansichtsvarianten (`tco.halle`), Datei `Hallenabrechnung.tsx`. Die Portalsuche findet die App weiter unter „Hallenabrechnung“ (Stichworte am Menüeintrag). Migration 272 zieht einen gesetzten Funktionsschalter (`a:tco:Hallenabrechnung`) auf den neuen Namen um. Die bisherige Ansicht bleibt sonst unverändert (Torsten 26.12.2026: „alte Logik und Optik bleibt bestehen“); Vereinfachungen kommen als neue Ansicht zum Umschalten. Vorschläge für weitere Vereinfachungen: Projektdateien `Konzepte/rechnungen-verwalten/`.

**Neue Ansicht zum Umschalten (26.12.2026):** persönliche Einstellung `halle.ansicht` (`bisher` | `neu`, Vorgabe `bisher`; wie `fi.ansicht` und `clubhaus.ansicht`), Knopf „Neue Ansicht“ / „Bisherige Ansicht“ im Kopf. Die bisherige Ansicht ist unverändert; die neue nutzt dieselben Routen, Rechte und Dialoge, es gibt keine neue Server-Logik. **Suche über alle Status (Torsten, 27.12.2026):** Sobald im Feld „Name oder Rechnungsnummer“ etwas steht, lädt die neue Ansicht alle Status (`vorratAbfrage(v, suche)` → `1,2,3,4,5,6,7`) und `vorratListe` zeigt alle Treffer unabhängig von der Kachel, nach Name; die Kacheln zählen weiter nur die offene Arbeit (`hatOffenes`), keine ist markiert, ein Tipp auf eine Kachel leert die Suche. Die Abfrage hängt nur davon ab, ob gesucht wird, nicht vom Suchtext.

**Beträge nur bis heute (Torsten, 31.12.2026):** `GET /halle/personen` liefert je Person zusätzlich `gespielteBuchungen` und `betragGespielt` (Termin vorbei, `Buchung.vergangen`; ein Abo zählt mit vollem Preis ab dem ersten offenen Termin, wie beim Zuordnen) und insgesamt `gesamtOffenHeute`. Die Kachel der Startseite zeigt diesen Wert mit „offen bis heute“ (offene Rechnungen + gespielte Stunden). In der neuen Ansicht rechnen die Kacheln und Zeilen des Arbeitsvorrats damit; „Abzurechnen“ enthält nur Personen mit gespielten Buchungen, die Unterzeile nennt künftige getrennt. `offeneBuchungen`, `betragBuchungen` und `gesamtOffen` enthalten Künftiges weiterhin, die bisherige Ansicht ist unverändert.

- `modules/tco/web/Hallenabrechnung.tsx`: `Hallenabrechnung` wählt die Ansicht, `HallenSeite` trägt beide (`neu`); `PersonPanel` zeigt mit `neu` den Hinweis „Nächster Schritt“ und je Rechnung einen Knopf plus Menü „…“.
- `modules/tco/web/halle/neu/regeln.ts`: Regeln ohne Oberfläche – Arbeitsvorrat (Abzurechnen = gespielte Buchungen ohne Rechnung, Zu versenden = Status 1/2, Wartet auf Zahlung = 3/5, Mit Problem, Erledigt = 4/6/7 erst beim Öffnen geladen), Kennzahlen, Liste, nächster Schritt je Status und Recht. Test `server/test/tco_halle_neue_ansicht_regeln.test.ts`.
- `modules/tco/web/halle/neu/RechnungenNeu.tsx`: Reiter über `?reiter=` – „Lastschrift“ bettet die App Hallen-Lastschrift ein (`Eingebettet`, Recht `tco.halle:lastschrift`), „Winterhallenrunde“ zeigt die Kontrolle als Seite (`WinterKontrolleDialog alsSeite`, Schalter `tco.halle.winterkontrolle`).
- „Abrechnen und senden“: `POST /halle/zuordnen` mit allen vergangenen Buchungen der Person auf die änderbare Rechnung (sonst neu), danach der vorhandene Versanddialog auf dem bevorzugten Weg (E-Mail, WhatsApp, sonst Druckvoransicht). Gesendet wird erst nach Bestätigung im Dialog.
- Nicht zusammengelegt (bewusst): Mahnwesen (mahnt auch Verzehr), Gutscheine, Sponsoren, FI-Belege. Der Menüeintrag „Hallen-Lastschrift“ bleibt, weil die bisherige Ansicht ihn braucht.

fertig: EP3-Import (n8n-Workflow `docs/n8n/tco-ep3-import.json` oder CSV), **EP3-Abgleich** (#20, `GET /halle/import/abgleich`): beim Öffnen simuliert das Portal den Import über n8n (Buchungen ab heute − 5 Tagen angefordert, es wird nichts geschrieben) und sucht Buchungen, die in den letzten 5 Tagen in EP3 angelegt wurden (Spalte `ERSTELLT`, sonst Buchungsdatum) und im Portal fehlen (BID + Datum; Stornos zählen nicht) – ohne Abweichung sind „EP3 importieren“ und „CSV-Datei“ ausgeblendet („EP3 abgeglichen“, Abgleich per Knopf wiederholbar), mit Abweichung erscheinen sie mit Hinweis und Liste der fehlenden Buchungen; ist n8n nicht eingerichtet oder nicht erreichbar, bleiben die Knöpfe sichtbar, Preisfindung je Buchungsminute, Zuordnen einzeln/gesammelt/automatisch, manuelle Positionen inkl.

Schlüsselliste (Text, Menge, Einzelpreis und Konto nachträglich änderbar, solange die Rechnung änderbar ist – auch bei Gutschriften; `PUT /halle/rechnungen/:rgnr/positionen/:pos`),

**Sonstige Produkte (Schlüssel 400–999, Einstellungen → Produkte) in der manuellen Erfassung:** *Neue Position* und *Rechnungen ohne Hallenbuchung* (Belegerfassung mit Namensliste/DOKID) bieten sie zusätzlich zu den Hallenprodukten an (`GET /halle/preise` → Liste `sonstige`, die Hallenpreispflege bleibt unberührt); Text und Preis werden aus dem Produkt vorbelegt, Einzelpreis und Konto sind änderbar (Produkt ohne Preis verlangt einen Einzelpreis), bei *Gesamtbetrag aufteilen* wird der Produktpreis als Gesamtbetrag vorbelegt und auf die Personen verteilt (Recht wie bisher `tco.halle:edit`), Kontierung je Position als eigene Spalte (Erlöskonto der Position, sonst des Produkts, sonst Hallenmiete), Rechnungs-PDF mit GiroCode, Ablage in Paperless (Neudruck = neue Version, Freigabelink, Metadaten; alle Fassungen im Portal abrufbar – Fassungen eines Neudrucks über `GET /halle/paperless/:id/pdf?root=<Stammdokument>`, geprüft gegen das Dokument der Rechnung), Versand per E-Mail (n8n-Workflow „TCO Mailversand“, Absender = Bearbeiter), **Sammelversand** (alle Rechnungen „In Bearbeitung“ als Vorschlag, Auswahl über Wertgrenze, Anzeige der gepflegten E-Mail-Adresse je Empfänger, nach Freigabe Druck und Versand ausschließlich per E-Mail – je Empfänger eine E-Mail, Betreff und Text der E-Mail bei der Freigabe sichtbar und änderbar mit den Platzhaltern `{Vorname}` und `{Rechnungsnummer}` und Vorschau, Ergebnis als Protokolltabelle; `GET/POST /halle/sammelversand`, `GET /halle/sammelversand/mailtext`, Berechtigung `tco.halle:versand`), Zahlung mit **Splitbuchung nach Erlöskonten** der Produkte, WhatsApp (am Rechner die installierte App, sonst der Browser – [whatsapp.md](../portal/whatsapp.md)) und Mailentwurf, Wiedereröffnen versendeter Rechnungen mit Begründung, Hallenpreise mit Prüfung – Pflege als **Wochenplan** (sieben Wochentage nebeneinander je Preisgruppe Einzel Winter/Sommer bzw. Abo und Zeitraum: Preis wählen und als Block in den Plan ziehen, Blöcke verlängern/verschieben/auf andere Tage übernehmen, neuer Zeitraum kopiert den Vorgänger) oder in Tabellen

**Gutscheine und Zehnerkarten:** Hat die Person Guthaben, setzt die Zuordnung von Buchungen automatisch je Gutschein eine eigene Position mit negativem Betrag dazu und bildet sie bei jeder Änderung der Buchungen neu; die Einlösung lässt sich nicht von Hand entfernen oder ändern. Einzelheiten: [Gutscheine und Zehnerkarten](gutscheine.md).

**Unzustellbare Adressen:** Rechnungen gehen auch an Adressen, die beim Mitglied als unzustellbar vermerkt sind (docs/n8n/MAILVERSAND.md).

## Sammelversand als Job (Issue 680)

Der Job **„Hallenrechnungen: Sammelversand per E-Mail“** (`tco.halle.sammelversand`, *Administration → System → Jobs*, Bereich *Finanzen → Rechnungen verwalten*) verschickt
die Rechnungen „In Bearbeitung“ ohne Dialog. Er verwendet dieselben Funktionen wie der Dialog *Sammelversand* (`versandVorschlag`, `sammelversand` in
`modules/tco/server/halle/sammelversand.ts`): gleiche Prüfungen, Neudruck nach Paperless mit Notiz, Status „Versendet“, je Empfänger **eine** E-Mail mit allen seinen Rechnungen.

**Mindestbetrag je Empfänger.** Maßgeblich ist die Summe aller Rechnungen „In Bearbeitung“ eines Empfängers (nicht die einzelne Rechnung). Erst ab der Grenze geht die
E-Mail hinaus; darunter bleibt alles liegen und wächst bis zum nächsten Lauf weiter. Die Auswahl steht als reine Logik in `halle/versandauswahl.ts` (`versandAuswahl`).

**Was sich nicht versenden lässt** (keine E-Mail-Adresse, keine Kundendaten, keine Positionen): unter der Grenze erscheint es nur in der Summenzeile, **ab der Grenze als
Warnung** im Protokoll (der Lauf endet mit „Warnung“). So gibt es keine Dauerwarnung für Kleinbeträge; die Rechnung bleibt „In Bearbeitung“ und kann in der
Rechnungen verwalten gedruckt oder nach Pflege der Adresse versendet werden.

**Einstellungen** (*Administration → Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand*, Recht `tco.stammdaten:edit`, gespeichert in `tco.verein`,
Migration `196_halle_rechnungsversand.sql`):

| Einstellung | Vorgabe | Wirkung |
|---|---|---|
| Mindestbetrag je Empfänger | 20,00 € | Grenze für die Summe der offenen Rechnungen; 0 = alles versenden |
| Nur prüfen, nichts versenden | **an** | Probelauf: nichts wird gedruckt oder versendet, das Protokoll zeigt je Empfänger, wer eine E-Mail bekäme |
| Altersgrenze in Wochen | 0 (aus) | Ist die älteste Rechnung eines Empfängers so viele Wochen alt, wird auch unter dem Mindestbetrag versendet – sonst blieben Kleinbeträge liegen, wenn jemand nicht mehr bucht. Leere Rechnungen (0 €) löst das Alter nicht aus |
| Absender | keiner | Auswahl aus den Absendern der Anbindung „E-Mail-Versand“ (*Schnittstellen → E-Mail*). Ohne Absender versendet der Job nichts (Warnung) |
| Text der E-Mail | Standardtext | derselbe Text wie *E-Mail-Texte → Hallenrechnung* – eine Stelle, zwei Zugänge |

Der Zeitplan steht nicht in den Einstellungen, sondern am Job: Vorgabe **montags 09:00, nicht eingeplant**. „Jetzt ausführen“ verlangt zusätzlich das Recht
`tco.halle:versand` (wie der Dialog).

**In Betrieb nehmen:** 1. Absender in *Schnittstellen → E-Mail* pflegen und im Abschnitt *Rechnungsversand* wählen. 2. Job von Hand starten („Jetzt ausführen“) und im
Protokoll des Probelaufs prüfen, wer eine E-Mail bekäme. 3. Haken „Nur prüfen“ entfernen. 4. Job einplanen.

**Verhalten im Lauf:** Abbruch in der Jobs-App wirkt zwischen zwei Empfängern; der Fehler eines Empfängers hält die übrigen nicht auf (Warnzeile). Ist nichts fällig,
wird ein Planlauf nicht aufbewahrt. Die E-Mails gehen mit dem gewählten Absender hinaus (nicht mit der Adresse dessen, der den Job startet) und stehen im Mailprotokoll
unter der Anwendung `HALLENRECHNUNG`. Ist die App *Rechnungen verwalten* oder die Funktion *Sammelversand* abgeschaltet (Einstellungen → Funktionen), ruht der Job.

**Sperre je Kunde („nie automatisch versenden“).** Im Dialog *Sammelversand* der App „Rechnungen verwalten“ nimmt das Schloss am Empfänger ihn vom Job aus (Recht
`tco.halle:versand`, Tabelle `tco.halle_versand_sperre`, `GET /halle/sammelversand/sperren`, `PUT /halle/sammelversand/sperren/:adrnr`). Der Job lässt gesperrte
Empfänger unabhängig von Betrag und Alter aus und nennt sie im Protokoll als Info, nicht als Warnung. Im Dialog und im Einzelversand bleiben ihre Rechnungen
versendbar. Die Liste der Sperren mit „Sperre aufheben“ steht im Abschnitt *Rechnungsversand* der Einstellungen. Sperren lassen sich nur für Empfänger mit
Kundendaten setzen (Mitglied oder Kunde).

Tests: `server/test/tco_jobs.test.ts` (Auswahl, Jobdefinition), `server/test/tco_halle.test.ts` (Probelauf, Absender, Versand, Mindestbetrag).

## Kontrolle Winterhallenrunde

Welche eingesetzten Spieler (auch Nichtmitglieder) je Spieltag abgerechnet, offen oder ausgelassen sind – mit Rechnung, Hauptzahler und Status, zum Drucken und als Excel: siehe [winterhallenrunde-kontrolle.md](winterhallenrunde-kontrolle.md).

## Hauptzahler bei „Rechnungen ohne Hallenbuchung“

Im Dialog *Rechnungen ohne Hallenbuchung* (Namensliste, Beleg, *Aus Spielbericht*) wird der Hauptzahler in derselben Auswahl gewählt wie die Zuordnung der Person
(Mitglied/Kunde, *Neuen Kunden anlegen*, *Auslassen*) – es gibt kein eigenes Feld. Ist ein Hauptzahler gewählt, kommt die Position nicht auf eine Rechnung der Person,
sondern auf die Rechnung des Hauptzahlers – mit dem Zusatz **„für <Name> – …“** vor dem Positionstext (höchstens 80 Zeichen, der Text wird hinten gekürzt). Beispiel:
Der Vater übernimmt die Einsätze seiner beiden Söhne aus dem Spielbericht; alle drei Positionen stehen auf seiner Rechnung. Wird der Dialog ohne Sichern geschlossen, bleibt ein neu abgelegter, nicht verknüpfter Beleg in Paperless erhalten: Er bekommt den Tag „verworfen“ und eine Notiz und wird in Paperless von Hand gelöscht.

- **Eintrag „<Person> – Rechnung an <Zahler> (Hauptzahler)“:** erscheint, wenn die Person einen *abweichenden Zahler* im Mitgliederstamm hat
  (`tco.mitglieder.adrnrkih` – derselbe, über den der Beitrag läuft und an den schon die Rechnung einer Platzbuchung geht, `zahlerVon` in `platz/logik.ts`), und ist
  dann vorbelegt. Es gibt keine zweite Zahlerpflege. Der Eintrag „<Person> – Mitglied …“ darüber stellt die Rechnung an die Person selbst.
- **Eintrag „<Person> – Rechnung an anderen Zahler …“:** öffnet in derselben Zeile die Suche nach einem Mitglied oder Kunden. Das gilt nur für diese Abrechnung;
  dauerhaft wird der Zahler am Mitglied gepflegt. Solange kein Zahler gewählt ist, lässt sich nicht sichern.
- **Eine Rechnung je Hauptzahler:** Mehrere Personen mit demselben Hauptzahler – und seine eigene Position – kommen in einem Lauf auf dieselbe Rechnung (neu oder die
  gewählte offene Rechnung des Hauptzahlers). Eine gewählte Rechnung muss dem Hauptzahler gehören.
- **Folgen:** Versand, Mahnung, Lastschrift und Sammelversand richten sich nach der Rechnung, also nach dem Hauptzahler. Die Person selbst erhält keine Rechnung.
  Der Anteil je Person (z. B. nach Einsätzen) bleibt je Position sichtbar.

Technik: `kandidaten()` liefert `zahler`/`zahlerName`, `sammelRechnungen()` nimmt je Empfänger `zahler` (`modules/tco/server/halle/sammel.ts`), `POST /halle/sammel`.
Test in `server/test/tco_halle.test.ts` („Hauptzahler“).

## Rechnungen zusammenfassen und Hauptzahler in der Zuordnung (20.12.2026)

Anlass: Familienmitglieder (Beispiel zwei Brüder) hatten je eine eigene Rechnung „In Bearbeitung“; Torsten wollte sie zusammenfassen können.
Entscheidung (Variante „Zusammenfassen + Hauptzahler“): Aktion je Rechnung plus Hauptzahler in Zuordnung, Automatisch zuordnen und Job.

- **Status 7 „Zusammengefasst“** (`rgkopf.zusammengefasst_in`, Migration 240): Die abgebende Rechnung behält ihre Nummer (keine Lücke), steht auf 0 €.
  Abgeschlossen wie 4/6 (`RG_ERLEDIGT`, `rgErledigt` in `halle/daten.ts`, Web `util.ts`): nicht druck-/versend-/bezahlbar (`versand.ts kopf`, `statusSetzen`,
  `zahlung/logik.ts`, `fi/buchen.ts`, `fi/vormerkung.ts`), nicht in offenen Listen (`fi/daten.ts offeneRechnungen`, `sammel.ts`), nicht in „Meine Rechnungen“
  (`platz/routes.ts`). Bankimport: Nummer einer zusammengefassten Rechnung im Verwendungszweck → Vorschlag für die aufnehmende (`fi/bank.ts`).
- **Abgeben** nur ohne Versand und ohne Geld (`abgabeHindernis`): Status 1/2, kein `versendet`, keine `rgtz`/`fibuchungen`, kein `laufid`, keine
  Online-Zahlung/Vorkasse, keine Sponsoren- oder Gutscheinkauf-Rechnung. **Aufnehmen** (`aufnahmeHindernis`): `rgAenderbar`, kein `laufid`.
- **Positionen** wandern mit neuer Nummer; `rgpos.fuer` = Name der Person (Ausdruck: „für <Name> – …“ in einer Zeile, `positionenLesen`),
  `herkunft_rgnr/_rgpos/_fuer` für das Zurücknehmen. Mitgenommene Bezüge: `sb_verrechnung`, `schluessel_vorgang`, `verleih_reservierung` (rgnr+rgpos),
  `halle_preisteile` (bid+datum). Gutschein-Einlösungen der Quelle werden gelöscht (Guthaben bleibt der Person), Ziel neu verrechnet.
  `sb_spieltage.verrechnet_rgnr` bleibt bei der alten Nummer (nur Anzeige).
- **Paperless:** Notiz am alten Ausdruck („Ungültig: … zusammengefasst in …“) und an der aufnehmenden Rechnung („bitte neu drucken“).
- **Hauptzahler** = `mitglieder.adrnrkih` (`zahlerVon`), wie Platzbuchung und Sammelrechnung; bewusst keine neue Zahlerpflege (kein Schreiben in den Stamm,
  weil darüber auch der Beitrag per SEPA läuft). Zuordnen: Ziel `ZAHLER` = neue Rechnung an ihn; `zuordnen()` setzt `fuer`, wenn Buchungsname ≠ Rechnungsempfänger.
  Automatisch zuordnen/Job: `autoMitZahler` (Vorschlag: offene Rechnung des Zahlers, sonst `ZAHLER`), `zahlerRechnungJeLauf` (Kinder eines Zahlers → eine Rechnung).
  Familie (`mitglieder/familie.ts`) sortiert die Vorschläge im Dialog und speist den Hinweis in der Person.
- Routen: `GET/POST /halle/rechnungen/:rgnr/zusammenfassen`, `POST /halle/rechnungen/:rgnr/zuruecknehmen`; Code `modules/tco/server/halle/zusammenfassen.ts`,
  Web `ZusammenfassenDialog.tsx`. Test: `tco_halle.test.ts` („Rechnungen zusammenfassen“).
