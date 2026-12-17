# Auswertungen

fertig (Menü TC Oberthal → Vorstand → **Auswertungen**, `/tco/auswertungen`; die alten Adressen `/tco/eigene-werte` und `/tco/diagramm-baukasten` öffnen dieselbe App; Rechte unverändert: `tco.werte:*` und `tco.baukasten:*`, sichtbar mit einem der beiden Leserechte; Code `modules/tco/web/auswertungen`, Regeln `modules/tco/server/werte/designer.ts`): **ein Designer** für Kennzahlen, Tabellen und Diagramme. Ersetzt die getrennten Apps *Eigene Werte* und *Diagramm-Baukasten* (Stufe B0 des BI-Konzepts, 09.12.2026).

**Bedienung** – drei Spalten (Tablet: zwei, Handy: untereinander):

- **Daten** (links): Datenquelle wählen; ihre Felder als Chips. *Anklicken* legt ein Feld dorthin, wo es meist hingehört (Datum → Gruppe nach Zeit, Text/Ja-Nein → Gruppe nach Feld, Zahl → Wert „Summe“, *Anzahl* → Wert), *Ziehen* legt es auf eine bestimmte Ablage. Darunter (aufklappbar) **Weitere Quelle dazunehmen**: Monatsreihen der Vereinsübersicht und gesicherter Auswertungen – verbunden über die Zeitachse.
- **Auswertung** (Mitte): *Häufige Fragen* als Startpunkt (Wie viele insgesamt? / je Monat? / Bestand am Monatsende / nach Merkmal / Zahl je Monat – nur, was die Quelle hergibt). Ablagen **Gruppen**, **Werte** (Kennzahlen als Pillen – Klick öffnet Name, Berechnung, Einheit, Stellen, eigene Filter; *ƒ Berechnung* mit Formel-Bausteinen; Reihen anderer Quellen mit Farbe, Linie/Säule, Achse), **Filter**. Darunter die **Live-Vorschau** (Kachel, Diagramm in der gemessenen Breite oder Tabelle).
- **Darstellung** (rechts): Kachel, Säulen, Linie, Kombi, Tabelle – die vom Portal **empfohlene** ist markiert. Zeitraum – mit Gruppierung nach Zeit auch *Letzte 2 … 10 Jahre* (legt Diagramm-Extras an; ab 3 Jahren stellt das Portal das Raster auf Quartal, ab 5 Jahren auf Jahr, änderbar unter **Raster**, das bei Diagrammen nur aus Reihen hier eingestellt wird). **Diagramm-Extras**: Vorjahr gestrichelt, Werte an Punkten und Säulen, Säulen stapeln, Ziellinie; *Extras entfernen* macht wieder einen einfachen Wert daraus.

**Export:** *Als Excel (CSV)* unter der Vorschau lädt die berechneten Werte herunter (siehe [Cockpits → Drilldown und Export](cockpits.md#drilldown-und-export-bi-stufe-b2)).

**Speichern:** Eine Auswertung ist ein *Eigener Wert* (`EW_<id>`, Kacheln `EW_<id>_<n>`). Erst wenn sie Diagramm-Extras oder Reihen anderer Quellen hat, sichert der Designer **zusätzlich** ein *Eigenes Diagramm* (`ED_<id>`) mit `basis` = Id des Eigenen Werts. Beide Schlüssel bleiben im Katalog der Präsentationen; vorhandene Folien laufen unverändert weiter. Alte Diagramme ohne Basis öffnen im Modus „nur Reihen“. Die Liste zeigt Name, Art, Daten, Katalog-Schlüssel und Änderung; Eigene Werte, die nur als Basis eines Diagramms dienen, erscheinen dort nicht doppelt.

**Server:** keine neue Engine. Die Voransicht des Baukastens nimmt zusätzlich eine ungesicherte Basis-Definition (`POST /baukasten/vorschau` mit `basis`, Reihen `BASIS:<k>`); Sichern mit `BASIS:`-Reihen wird abgelehnt. Rechte wie bisher: Werte nur aus Quellen, deren Leserecht man hat.

Tests `server/test/tco_auswertungen_logik.test.ts` (Designer-Regeln, ohne Datenbank) und der Abschnitt „Auswertungen-Designer“ in `server/test/tco_diagramm_baukasten.test.ts`. Ausführlich: [docs/werte/README.md](../werte/README.md), [docs/baukasten/README.md](../baukasten/README.md).

**Ablauf-Ansicht (#704):** Umschalter *Formular | Ablauf* über dem Designer – dieselbe Auswertung als Knoten auf einer freien Leinwand (Tabellen → Filter → Gruppe → Werte → Ergebnis), Knoten anklicken zum Einstellen, frei verschieben, *Schritt* fügt hinzu; Verbindungen von einer Tabelle an Filter, Gruppe oder Wert ziehen (vom Portal geprüft), Feldhaken im Tabellen-Knoten. Neue Darstellung **Liste**: einzelne Zeilen mit gewählten Spalten (bis 500 Zeilen), bei Personenbezug nur mit *Einzelwerte* und Recht `tco.werte:einzeln`. Siehe [Auswertungen als Ablauf](auswertungen-ablauf.md).

**Verknüpfte Tabellen (#656):** Unter den Feldern der Datenquelle steht ein **Datenbaum** mit den Tabellen, zu denen eine Zeile „gehört“
(🔗, z. B. Rechnungsposition › Hallenrechnung › Mitglied). Aufklappen zeigt deren Felder; anklicken oder ziehen wie gewohnt – die Pille
zeigt den ganzen Pfad („Hallenrechnungen › Mitglieder › Geschlecht“). Bis zu 3 Ebenen; verwendete Pfade bleiben aufgeklappt. Verknüpfungen
kommen aus Fremdschlüsseln, im Code hinterlegten Verknüpfungen und den fachlichen Schlüsseln der Tabellenansicht (adrnr, konto, rgnr_txt …),
diese nur bei eindeutigem Ziel. Konzept und weitere Stufen: [Auswertungen über verknüpfte Tabellen](auswertungen-verknuepfte-tabellen.md).

**Hallenstunden je Preisklasse (#656, Stufe 1b):** Datenquelle `halle_preisteile` (freigegeben, Leserecht `tco.halle:display`). Jede
Hallenbuchung (Einzel und Abo, ohne Stornos und entfallene Sommer-Abos) ist in ihre Preisklassen zerlegt – mit derselben Preislogik wie die
Hallenrechnung (`halle/preis.ts`): 16:00–17:30 ergibt 1 h *Tagespreis* und 0,5 h *Abendpreis*. Felder: Preisklasse, Art (Einzel/Abo), Stunden,
Stundenpreis, Betrag, Kunde (EP3), Wochentag, Saison; abgerechnete Buchungen kennen Hallenrechnung und **Mitglied** (über `adrnr` verknüpft –
z. B. Gruppe *Mitglied › Geschlecht*). Offene, noch nicht abgerechnete Buchungen haben nur den EP3-Kunden. Aufgebaut vom Job
**Hallenstunden je Preisklasse aktualisieren** (`tco.halle.preisteile`, täglich 04:30, *Jetzt ausführen* mit `tco.halle:edit`; Code
`halle/preisteile.ts`); er ändert keine Buchungen und Rechnungen.

**„Hat viele“ (#656, Stufe 2):** Unter den Verknüpfungen stehen die Tabellen, von denen zu einer Zeile der Datenquelle **mehrere Zeilen**
gehören (Symbol Liste, z. B. Mitglieder → *Clubhaus: Verkäufe*). Aufgeklappt: *Anzahl Einträge* und die Zahlenfelder – ein Klick legt einen
Wert **je Zeile der Datenquelle** an (z. B. Summe Betrag der Verkäufe je Mitglied), der über die Gruppe zusammengefasst wird: *Summe*,
*Durchschnitt je Zeile*, *Minimum*, *Maximum* oder *Anzahl Zeilen mit Wert* (Pille öffnen). *Nur mit Einträgen* legt den Filter
„hat Einträge in …“ an (umschaltbar auf „hat keine Einträge“, mit eigenen Bedingungen, z. B. Produkt = Bier). Der Zeitraum der Auswertung
gilt auch für diese Einträge, sofern sie ein Datum haben (beim Stichtag: Jahr des Stichtags bis zum Stichtag). Technisch je Wert eine
Unterabfrage statt eines Joins – Mitglieder werden so nie vervielfacht. Nicht möglich: verschachtelt („hat … in hat …“), beim Bestand je
Zeitraum und aus einer Tabelle ohne Personen in eine personenbezogene (dann bei den Personen starten).

**Rechte auf dem ganzen Pfad (#656, Stufe 3):** Jede Tabelle eines Pfads braucht Freigabe und Leserecht – geprüft bei jeder Berechnung,
also auch für Betrachter eines Cockpits oder einer Folie. Wege zu Tabellen, die der Benutzer nicht lesen darf, stehen ausgegraut mit
Schloss im Datenbaum, darunter der Grund („Dir fehlt das Leserecht tco.mitglieder:display (Mitglieder › Mitglieder)“ bzw. „nicht
freigegeben“). Die Mindestgruppe gilt, sobald irgendeine Tabelle des Pfads personenbezogen ist.

**Einzelwerte zeigen:** Neues Recht **Einzelwerte sehen** (`tco.werte:einzeln`, Rollenpflege *Vorstand › Auswertungen*, keiner Rolle
vorgegeben). Wer es hat, sieht bei personenbezogenen Auswertungen den Schalter *Einzelwerte zeigen (ohne Mindestgruppe)* – z. B. für
„Mitglied A bucht wie viele Stunden welcher Preisklasse“. Der Schalter gehört zur Auswertung; wirksam ist er nur für Betrachter mit dem
Recht, alle anderen sehen weiter die Mindestgruppe. Bestehende Auswertungen, Cockpits und Folien bleiben unverändert (Schalter aus).
Im Ergebnis steht der Hinweis „Einzelwerte: ohne Mindestgruppe“.

**Freigabe je Bereich:** *Administration → Auswertungen: Datenquellen* gruppiert die Tabellen nach Bereich wie der Baum der
Tabellenansicht (`tabellen-bereiche.ts`), mit App je Tabelle. *Alle freigeben* am Bereich zeigt die Liste und gibt alle noch gesperrten
Tabellen frei – Leserecht ist ein schon gesetztes, sonst das **Anzeigerecht der App** (wer die App sehen darf, darf ihre Werte sehen).
Tabellen ohne solches Recht bleiben gesperrt und werden genannt; Feldsperren bleiben bei der Vorgabe. Nicht dabei sind technische Tabellen
(Bereich *System*, nicht zugeordnete) und die Ablage der Auswertungen und Cockpits selbst – die bleiben einzeln freigebbar.

**Datenmodelle (#656, Stufe 4):** Wer Auswertungen pflegen darf, sichert die gewählte Datenquelle mit den aufgeklappten Wegen im
Datenbaum unter *Als Modell* (z. B. „Hallenstunden › Mitglied“); gleicher Name ersetzt. Über die Auswahl *Datenmodell* daneben setzt
ein Klick Datenquelle und Wege wieder – für alle mit `tco.werte:edit`. Ein Modell enthält keine Werte und keine Rechte: Die Liste zeigt
nur Modelle mit lesbarer Datenquelle, Wege zu nicht lesbaren Tabellen erscheinen gesperrt. Ablage `tco.werte_modelle`, Änderungsbeleg
*Auswertungen: Datenmodell*.

**Verbleib je Jahrgang (Kohorte, #656, Stufe 5):** Berechnung **Verbleib** an einem Wert: Anteil in % der Personen eines Jahrgangs, die
*n* Jahre nach ihrem Beginn noch dabei sind. Beginn = Datumsfeld der Gruppierung nach Zeit (z. B. Eintritt, Jahr), Ende = gewähltes
Datumsfeld (z. B. Austritt; leer = noch dabei). Jahrgänge, deren Jahrestag noch nicht erreicht ist, zählen nicht mit (Wert „–“ statt
100 %). Filter am Wert gelten nur für „noch dabei“. Häufige Frage **„Wie lange bleiben sie? (Verbleib je Jahrgang)“** bei Quellen mit
Beginn und Ende (z. B. Mitglieder): Tabelle Jahrgang × nach 1, 2, 3, 5, 7, 10 Jahren. Für **Schnupperer** gibt es die Datenquelle
*Schnupperer* (`schnupper`, Leserecht `tco.schnupper:display`, **nicht vorab freigegeben** – Kontaktdaten und Freitexte gesperrt):
Gruppierung nach *Anmeldung am* (Jahr), Verbleib mit Ende *Mitglieder › Austritt* und dem Filter am Wert *Mitglieder › Eintritt ist
nicht leer* (= Mitglied geworden). Hinweis: Für die Schnupperer 2026 gibt es Werte „nach 7 Jahren“ erst 2033; bis dahin zeigt der
Verbleib nach Eintrittsjahr aus dem Mitgliederbestand, was zu erwarten ist. Bewusst ein Klick und nicht
automatisch: neue Tabellen erscheinen erst nach einer Entscheidung in Auswertungen.

## Heatmap und zweites Gruppenfeld (Hallenauswertung, Stufe 1, 2026-12-17)

- `Gruppierung.feld2` (nur bei `art: 'FELD'`): gruppiert nach dem Paar beider Werte, Schlüssel `„Wert 1 | Wert 2“` (`GRUPPEN_TRENNER` in `werte/modell.ts`, als fester Text im SQL). Mindestgruppe gilt je Paar; Paare werden „natürlich“ sortiert (Zahlen der Größe nach).
- `Ausgabe.heatmap` (nur Tabelle): `ergebnis.ts → heatmap()` baut daraus die Matrix Zeilen × Spalten mit der ersten gezeigten Kennzahl; `routes.ts` liefert sie als `heatmap` neben `tabelle`. Zusammengefasste Kleingruppen gehören zu keiner Zelle (nur in der Tabelle). Folien und Cockpits zeigen die normale Tabelle.
- Anzeige: Kernbaustein `web/src/components/Heatmap.tsx` (auch für die Hallenauswertung), Farbe per `color-mix` aus Listenhintergrund und Akzentfarbe.
- Neue berechnete Felder der Quelle `bookings`: `uhrzeit`, `saison` (gemeinsam mit `halle_preisteile`), `vorlauf` (Datum minus `erstellt_um` in Europe/Berlin, sonst `erstellt`), `buchungsart` (wie die Hallendiagramme: Jugendtraining über den Kunden), `storniert`.
- Ablauf: das zweite Feld hängt am Gruppen-Knoten; Entfernen eines Felds im Ablauf lässt das andere stehen.
