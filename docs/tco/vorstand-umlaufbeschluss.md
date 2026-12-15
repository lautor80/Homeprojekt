# Vorstand: Umlaufbeschluss (online abstimmen zwischen den Sitzungen)

Stand 14.12.2026 · umgesetzt (Variante C, Entscheidung Torsten 12.12.2026) · Migration 184, Zweidrittelmehrheit seit Migration 202 (#745).

Kleinigkeiten zwischen zwei Sitzungen beschließt der Vorstand online. Das Ergebnis kommt automatisch als Tagesordnungspunkt
ins nächste Protokoll, mit derselben Beschlussnummer.

## 1. Rechtlicher Rahmen

- Der Vorstand beschließt wie die Mitgliederversammlung (§ 28 BGB verweist auf §§ 32, 34 BGB).
- Ohne Sitzung gilt ein Beschluss nach § 32 Abs. 3 BGB (seit 21.03.2023, Textform) nur, wenn **alle** Vorstandsmitglieder
  zustimmen. Eine Enthaltung oder eine fehlende Stimme heißt: **kein Beschluss**.
- Satzung oder Geschäftsordnung des Vorstands können das ändern (§ 40 BGB). Darum ist **einstimmig die Vorgabe**. „Mehrheit“
  lässt sich nur einstellen, wenn die Stelle in Satzung/GO angegeben wird (Pflichtfeld).
- **Entschieden (Torsten, 12.12.2026):** Die Satzung schließt Umlaufbeschlüsse nicht aus. Abstimmen darf **nur der Vorstand**,
  nicht der erweiterte Vorstand. In den Einstellungen muss die Gruppe für Umlaufbeschlüsse daher nur den Vorstand enthalten;
  Untergruppen zählen mit. Wer abstimmt, zeigt der Dialog „Umlaufbeschluss starten“. Betragsgrenze 500 €.
- **Geändert (14.12.2026, #745): immer Zweidrittelmehrheit.** Nicht jedes Vorstandsmitglied hat einen Portalzugang – ein
  einstimmiger Umlauf käme dann nie zustande. Angenommen ist ein Umlauf, sobald **zwei Drittel der Abstimmenden (aufgerundet)**
  zugestimmt haben, bei 8 also 6. Die Wahl zwischen *einstimmig* und *Mehrheit* entfällt; beide Regeln stehen nur noch an früher
  abgeschlossenen Umläufen. Die Grundlage in Satzung/GO ist eine freie Angabe und steht auf der Stimmliste.

## 2. Ablauf

1. **Starten** (Recht *Vorstandssitzungen ansehen*): im Thema des Parkplatzes **Online abstimmen** (Einreicher oder wer pflegt,
   Thema muss geparkt sein) oder im Reiter *Umlaufbeschlüsse* → *Umlaufbeschluss starten* (dann entsteht das Thema mit).
   Pflicht: Titel, Wortlaut, Frist (Vorgabe aus den Einstellungen, 2–60 Tage). Optional: Begründung, Betrag, Folgeaufgabe
   (Titel, wer, bis wann), Anlagen und Links.
   **Regel:** immer Zweidrittelmehrheit (seit #745; vorher je Umlauf *einstimmig* oder *Mehrheit*, Issue 689). Der Dialog zeigt
   „zwei Drittel der Vorstandsmitglieder – hier 6 von 8“ und wer keinen Portalzugang hat. Gedacht für kleine Ausgaben bis zur
   Betragsgrenze (z. B. Balleinkauf) und Kleinigkeiten wie den Verkauf eines Geräts.
   Gesperrt: Betrag über der Grenze; zu wenige Vorstandsmitglieder mit Portalzugang, um die zwei Drittel zu erreichen.
   **Anlagen und Links** (seit 14.12.2026, löst „bewusst nicht im Dialog“ ab): Rechts im Dialog und in der Ansicht des Umlaufs
   steht der Rahmen *Anlagen* (auf dem Handy unter dem Wortlaut). Dateien kommen per Drag & Drop, über die Auswahl oder mit
   Strg+V hinein wie überall im Portal, Links über *Link verknüpfen*. Technisch sind es **Anlagen des Themas**
   (`tco.vs_themen_anlagen`, ohne die der Aufgaben): Dateien gehen sofort nach Paperless (Kontext `vorstand.anlage`), das
   Portal behält nur die Verknüpfung und holt das Original beim Öffnen von dort; Links werden nur verknüpft. Im Dialog
   *Umlaufbeschluss starten* sind sie vorgemerkt und werden mit dem Start angelegt – so stehen sie schon in der ersten
   Benachrichtigung bereit. Ablegen dürfen alle, die den Umlauf sehen (Leser der Vorstandssitzungen und die Abstimmenden,
   auch ohne dieses Recht), **solange der Umlauf läuft**; danach steht fest, worüber abgestimmt wurde – weitere Unterlagen
   gehören dann ans Thema. Entfernen kann, wer die Anlage abgelegt hat, der Antragsteller und wer Vorstandssitzungen pflegt.
2. **Benachrichtigen:** Push und E-Mail (Vorlage *vorstand.umlauf.start*) an alle, die abstimmen. Die Abstimmung steht in
   *Meine Aufgaben* und im Arbeitsvorrat („Abstimmen: …“).
3. **Abstimmen** (nur für sich selbst, Person aus der Anmeldung, am PC oder Handy unter `/tco/umlauf?u=<id>`):
   **Zustimmung**, **Ablehnung**, **Enthaltung** oder **In Sitzung besprechen** (braucht einen Kommentar). Bis zum Abschluss gilt
   die letzte Stimme. Jede Stimme wird mit Zeitpunkt und dem Hash des Wortlauts gespeichert und lässt sich nicht ändern oder löschen
   (Trigger `vs_umlauf_stimme_sperre`). Ein Kommentar erscheint auch als Anmerkung am Thema.
4. **Auswerten** – sofort, sobald das Ergebnis feststeht, sonst nach Fristende (Job):
   - *Zweidrittelmehrheit*: angenommen, sobald zwei Drittel der Abstimmenden (aufgerundet) zugestimmt haben – auch vor Fristende;
     sonst *nicht zustande gekommen*, sobald alle abgestimmt haben oder die Frist vorbei ist. Enthaltung und fehlende Stimme zählen
     nicht als Zustimmung.
   - früher abgeschlossene Umläufe behalten ihre Regel (*einstimmig*: alle müssen zustimmen; *Mehrheit*: mehr Zustimmung als
     Ablehnung, mindestens die Hälfte stimmt ab).
   - *In Sitzung besprechen* beendet den Umlauf sofort.
5. **Folgen:**
   - *angenommen*: Beschlussnummer *B Jahr/lfd* (gemeinsame Reihe mit den Protokollbeschlüssen), Folgeaufgabe als Schritt am Thema,
     Thema abgeschlossen („Umlaufbeschluss B …“).
   - sonst: Thema bleibt im Parkplatz (bei *In Sitzung besprechen* mit Priorität hoch).
   - Ergebnismail an alle, Stimmliste als PDF nach Paperless (wenn aktiv; Kontext *Umlaufbeschluss des Vorstands*, bei jedem Ergebnis).
     Ein eigenes Beschluss-Dokument entsteht nicht – der Beschluss steht unter *Beschlüsse* und im nächsten Protokoll.
6. **Nächstes Protokoll:** *Tagesordnung vorschlagen* (oder der Hinweis in der Sitzung *In diese Sitzung übernehmen*) legt den TOP
   **„Umlaufbeschlüsse seit der letzten Sitzung“** nach der Genehmigung des Protokolls an. Angenommene werden ein Beschluss-Eintrag
   mit derselben Nummer und den Stimmen, die anderen ein Info-Eintrag. Ist schon eine Sitzung geplant, wird gleich beim Abschluss
   übertragen. Der Übertrag mit Stimmen gilt nur für Vorstandssitzungen; die GV bekommt die Liste (Punkt 7).
   **Anlagen und Erreichbarkeit im TOP** (seit 15.12.2026): Die Anlagen des Umlaufs (Anlagen des Themas ohne die der Aufgaben)
   werden beim Übertrag **Anlagen des TOP** (`themenAnlagenInTop` in `anlagen.ts`, wie beim Einplanen eines Themas: Paperless-
   Dateien nur als Verknüpfung, Links als Link). Jeder übertragene Eintrag führt über **Umlauf** (Dialog mit Wortlaut, Stimmen,
   Anlagen) und **Thema** (Aufgaben, Anmerkungen, Anlagen) zurück – `Eintrag.umlauf` aus `vs_umlauf.eintrag_id`. Schon
   übertragene Umläufe hat Migration `204_vs_umlauf_anlagen_top.sql` nachgezogen.
7. **Generalversammlung (optional):** Umlaufbeschlüsse sind vor allem für die nächste Vorstandssitzung wichtig (Torsten 12.12.2026).
   In einer ordentlichen GV zeigt ein Hinweis, wie viele angenommene Umlaufbeschlüsse es seit der letzten GV gibt (ohne frühere GV:
   das Jahr davor). Mit *Als Punkt aufnehmen* entsteht nach dem Bericht des Präsidenten der Punkt **„Umlaufbeschlüsse des Vorstands
   seit der letzten Generalversammlung“** (je Zeile Nummer, Titel, Datum, Vorstandsprotokoll). Kommen später weitere dazu:
   *Liste erneuern*; eigener Text im Punkt bleibt erhalten. Nicht zustande gekommene fehlen bewusst; außerordentliche GV ohne Hinweis.
8. **Zurückziehen:** Antragsteller oder wer pflegt, solange der Umlauf läuft.

**Erinnerung:** am letzten Tag der Frist an alle ohne Stimme (Job), zusätzlich von Hand über *Erinnern* (Recht pflegen).

Während ein Umlauf läuft, wird das Thema in keine Sitzung eingeplant, nicht abgeschlossen und nicht gelöscht.

## 3. Einstellungen

Administration → Einstellungen → TC Oberthal → Vorstandssitzungen, Abschnitt *Umlaufbeschlüsse* (`tco.vs_cfg.umlauf_*`):

| Feld | Vorgabe | Bedeutung |
|---|---|---|
| Angenommen, wenn | Zweidrittelmehrheit | fest seit #745 – keine Auswahl mehr |
| Grundlage | leer | Stelle in Satzung/GO (freie Angabe), steht auf der Stimmliste |
| Betragsgrenze | 500 € | darüber kein Umlauf; leer = keine Grenze |
| Standardfrist | 7 Tage | 2–60 |
| Wer stimmt ab | Vorstandsgruppe | eigene Gruppe möglich (z. B. nur § 26-Vorstand) |

Die Liste der Abstimmenden wird beim Start festgehalten (`vs_umlauf.berechtigte`).

## 4. Technik

| Teil | Wo |
|---|---|
| Tabellen `tco.vs_umlauf`, `tco.vs_umlauf_stimmen`, Spalten in `vs_cfg` | `modules/tco/server/migrations/184_vs_umlauf.sql` |
| Regeln ohne Datenbank (Auswertung, Frist, Betrag, Protokollzeile) | `modules/tco/server/vorstand/umlauf-regeln.ts` |
| Anlegen, Abstimmen, Abschluss, Übertrag ins Protokoll, Arbeitsvorrat | `modules/tco/server/vorstand/umlauf.ts` |
| Push/Mail, Stimmliste-PDF, Paperless (`vorstand.umlauf`), Job `tco.vorstand.umlauf` (stündlich) | `modules/tco/server/vorstand/umlauf-versand.ts`, `jobs.ts` |
| Routen `/api/tco/vorstand/umlauf…`, `/vorstand/meine/umlauf`, `/vorstand/sitzungen/:id/umlauf` | `modules/tco/server/vorstand/umlauf-routes.ts` |
| Oberfläche: Reiter, Dialog, Handy-Seite `/tco/umlauf`, *Meine Aufgaben*, Hinweis in der Sitzung | `modules/tco/web/vorstand/Umlauf.tsx` |
| Anlagen am Umlauf (Rahmen rechts, Drag & Drop, Links); Routen `/vorstand/umlauf/:id/anlagen`, `/links` | `modules/tco/web/vorstand/UmlaufAnlagen.tsx`, `umlauf-routes.ts` |
| Tests | `server/test/tco_vorstand_umlauf_regeln.test.ts`, `server/test/tco_vorstand_umlauf.test.ts` |

Änderungsbelege: Objekt `VS_UMLAUF`. Push-Art `tco:VS_UMLAUF` (abbestellbar). Mailvorlagen `vorstand.umlauf.start|erinnerung|ergebnis`.

## 5. Bewusst nicht gemacht

- **Wortlaut ändern** während des Umlaufs: nicht möglich. Zurückziehen und neu starten, damit keine Stimme zu einem anderen Text zählt.
- **Anlagen nach dem Abschluss ändern**: nicht am Umlauf – die Unterlagen der Abstimmung bleiben, wie sie waren. Nachträge (z. B. die Rechnung) gehören ans Thema.
- **„Kleinigkeit“ prüfen**: Die App setzt nur die Betragsgrenze. Satzungsthemen, Personalentscheidungen, Beiträge gehören in die Sitzung (Hinweis im Dialog).
- **WhatsApp-Abstimmung** als Alternative: rechtlich schwächer (kein fester Wortlaut, Stimmen verstreut) und kein automatischer Protokolleintrag.
