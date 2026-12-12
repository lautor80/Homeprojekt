# Vorstand: Online-Freigabe von Kleinigkeiten (Umlaufbeschluss) – Konzept

Stand 12.12.2026 · **Konzept, noch nicht umgesetzt** · Entscheidung über den Umfang steht aus.

Idee (Torsten): Kleinigkeiten zwischen zwei Sitzungen als Aufgabe und Beschluss anlegen, online im Vorstand freigeben
und im nächsten Protokoll als Tagesordnungspunkt aufnehmen.

## 1. Was es schon gibt (wiederverwendbar)

| Baustein | Wo | Nutzen für den Umlaufbeschluss |
|---|---|---|
| Beschluss mit Nummer *B Jahr/lfd*, Ja/Nein/Enthaltung, Ergebnis | `vs_eintraege` (Art BESCHLUSS), `vorstand/regeln.ts` | gleiche Nummernreihe, gleiches Beschlussregister |
| Digitale Stimme je Beschluss, nur für sich selbst, unveränderlich, an den Wortlaut gebunden (Hash) | `tco.vs_stimmen`, `vorstand/signatur.ts`, Migration 165 | Stimmabgabe fast unverändert nutzbar; erfüllt „Textform“ (Erklärung mit Person aus der Anmeldung, Zeitpunkt, Wortlaut-Hash) |
| Seite fürs Handy *Protokoll signieren* | `/tco/protokoll-signieren` | Vorbild für die Abstimmungsseite am Handy |
| Themenparkplatz mit Beschreibung, Anlagen, Anmerkungen (Verlauf), Schritten | `vorstand/themen.ts`, `anmerkungen.ts` | Träger der Vorlage: Begründung, Angebot als Anlage, Rückfragen als Anmerkungen |
| Schritte als Aufgaben, *Meine Aufgaben*, Arbeitsvorrat (7-Tage-Regel) | `schritte.ts`, `MeineAufgaben.tsx` | Abstimmung erscheint als offene Aufgabe; Folgeaufgabe nach Annahme |
| Vorschlag der Tagesordnung (vertagte Punkte, Parkplatz) | `vorstand/logik.ts` | hier hängt der automatische TOP „Umlaufbeschlüsse“ an |
| Push aufs Handy, E-Mail-Versand, Jobs | `server/src/lib/push.ts`, Rundschreiben, `jobs.ts` | Benachrichtigung, Erinnerung vor Fristende, Abschluss bei Fristablauf |

Es fehlt nur: ein Beschluss **ohne Sitzung** (heute hängt jeder Beschluss an einem TOP einer Sitzung), eine **Frist**, eine
**Abstimmungsregel** und der **Übertrag ins nächste Protokoll**.

## 2. Rechtlicher Rahmen (kritisch)

- Der Vorstand beschließt wie die Mitgliederversammlung (§ 28 BGB verweist auf §§ 32, 34 BGB).
- Ohne Sitzung ist ein Beschluss nach § 32 Abs. 3 BGB (Fassung seit 21.03.2023, vorher Abs. 2 und „schriftlich“) nur gültig,
  wenn **alle** Vorstandsmitglieder ihre **Zustimmung in Textform** erklären. Eine Enthaltung oder eine fehlende Stimme heißt:
  **kein Beschluss**. Gemeint sind alle Mitglieder des Vorstands, nicht nur die Erreichbaren.
- Die Regel ist abdingbar (§ 40 BGB): Erlaubt die **Satzung** oder eine **Geschäftsordnung des Vorstands** Umlaufbeschlüsse mit
  Mehrheit, gilt diese. **Offene Frage an Torsten:** Was sagt die TCO-Satzung dazu? Ohne Regel bleibt nur „einstimmig“.
- Wer zum Vorstand zählt: § 26-Vorstand laut Satzung oder der erweiterte Vorstand? Heute nimmt die App die Mitgliedergruppe
  *Vorstand* samt Untergruppen (`tco.vs_cfg`). Das sollte für Umlaufbeschlüsse ausdrücklich festgelegt werden.
- Ich bin kein Rechtsberater: Die Regel einmal mit dem Vorstand bzw. dem Landessportbund abstimmen.

**Folge für den Entwurf:** Vorgabe ist **einstimmig, alle müssen zustimmen**. „Mehrheit“ wird nur als Einstellung angeboten, die
einen Verweis auf die Satzungs- oder GO-Stelle verlangt.

## 3. Vorschlag des Ablaufs

1. **Anlegen** (Recht `tco.vorstand:edit` oder Einreicher eines Themas): aus einem Thema im Parkplatz *Online abstimmen* oder neu.
   Pflicht: Beschlusstext (Wortlaut), Begründung, Frist (Vorgabe 7 Tage, mindestens 2), optional Betrag und Anlagen (z. B. Angebot).
2. **Benachrichtigen:** Push und E-Mail an jedes Vorstandsmitglied; die Abstimmung steht in *Meine Aufgaben* und im Arbeitsvorrat.
3. **Abstimmen** (nur selbst, am PC oder Handy): **Zustimmung**, **Ablehnung**, **Enthaltung** oder **In Sitzung besprechen**
   (Widerspruch gegen das Verfahren). Rückfragen als Anmerkung am Thema. Letzte Stimme gilt bis zum Abschluss.
   Ändert jemand den Wortlaut, verfallen alle Stimmen (wie heute bei Beschlüssen).
4. **Abschluss** – sofort, sobald das Ergebnis feststeht, sonst bei Fristablauf (Job):
   - *angenommen*: alle haben zugestimmt (bzw. Mehrheit laut Satzungsregel) → Beschlussnummer *B Jahr/lfd*, Ergebnismail.
   - *nicht zustande gekommen*: Ablehnung, Enthaltung, fehlende Stimme bei Fristende → Thema geht in den Parkplatz.
   - *in Sitzung verschoben*: eine Stimme „In Sitzung besprechen“ beendet die Abstimmung sofort → Parkplatz, Priorität hoch.
5. **Folgeaufgabe:** Beim Anlegen optional „Wer setzt um, bis wann“ – entsteht nach Annahme als Aufgabe (Schritt).
6. **Nächstes Protokoll:** *Tagesordnung vorschlagen* legt den TOP **„Umlaufbeschlüsse seit der letzten Sitzung“** an
   (nach „Genehmigung des letzten Protokolls“). Je Umlaufbeschluss ein Beschluss-Eintrag mit Nummer, Wortlaut, Frist,
   Stimmen mit Namen und Zeitpunkt (Kennzeichen „im Umlauf“), nicht zustande gekommene als Info. Im PDF mit Stimmliste.
   Das Protokoll bestätigt die Beschlüsse nur zur Kenntnis – beschlossen ist mit dem Umlauf.

**Erinnerung:** 24 Stunden vor Fristende an alle, die noch nicht abgestimmt haben.

## 4. Was ist eine „Kleinigkeit“?

Die App kann das nicht beurteilen, aber Grenzen setzen (Einstellungen der Vorstandssitzungen):

- **Betragsgrenze** (Vorschlag 500 €; leer = keine): darüber kein Umlaufbeschluss, Hinweis „in die Sitzung“. Mit der
  Finanzordnung abgleichen, falls es eine gibt.
- **Ausgeschlossen** sind Satzungsthemen, Personalentscheidungen, Mitgliedsbeiträge, Ausschlüsse – Hinweis im Dialog, keine Sperre.

## 5. Hinterfragt

- **„Als Aufgabe und Beschluss anlegen“:** Zwei Dinge in einem. Vorschlag: Die *Abstimmung* ist die Aufgabe jedes
  Vorstandsmitglieds (erscheint in *Meine Aufgaben*), der *Beschluss* ist das Ergebnis, die *Umsetzung* eine eigene Folgeaufgabe.
  So bleiben die Listen sauber und nichts wird doppelt abgehakt.
- **Thema als Träger statt neuer Eintragsart:** Das Thema im Parkplatz hat schon Beschreibung, Anlagen, Anmerkungen und Verlauf.
  Scheitert der Umlauf, liegt es ohne Umweg wieder im Parkplatz. Empfohlen.
- **Einstimmigkeit lähmt bei Urlaub:** Fehlt eine Stimme, kommt nichts zustande. Abhilfe nur über eine Satzungs- oder GO-Regel
  (z. B. „Mehrheit, wenn mindestens die Hälfte abstimmt und keiner widerspricht“). Die App kann beides, die Regel muss der Verein setzen.
- **Alternative ohne Software:** WhatsApp-Gruppe plus Nachtrag im Protokoll. Rechtlich schwächer (Textform ja, aber kein fester
  Wortlaut, Stimmen verstreut) und nichts landet automatisch im Protokoll.

## 6. Varianten (Claude-Stunden)

| Variante | Umfang | Aufwand |
|---|---|---|
| **A Schlank** | Umlauf nur einstimmig, Anlegen aus dem Parkplatz, Abstimmen am PC und Handy, Abschluss bei Fristende, TOP im nächsten Protokoll, PDF | ca. 4–5 h |
| **B Empfohlen** | A + Einstellungen (Regel einstimmig/Mehrheit mit Satzungsverweis, Betragsgrenze, Standardfrist), „In Sitzung besprechen“, Push/E-Mail und Erinnerung, *Meine Aufgaben*/Arbeitsvorrat, Folgeaufgabe | ca. 7–9 h |
| **C Voll** | B + Übersicht „Umlaufbeschlüsse“ als eigener Reiter mit Filter, Stimmliste als eigene PDF-Anlage je Beschluss, Ablage in Paperless | ca. 10–12 h |

Jeweils mit Migration, Tests (Regeln ohne Datenbank, Ablauf mit Datenbank) und Doku hier.
