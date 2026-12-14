# Vorstand: Zuständigkeiten (Ressorts, Vertretung, Betragsgrenzen)

Stand 13.12.2026 · umgesetzt (Issue 687) · Migrationen `188_vs_ressorts.sql`, `190_vs_ressort_abwesenheit.sql`, `192_cl_ressort.sql`.

Wer ist im Vorstand wofür zuständig, wer vertritt, und bis zu welchem Betrag darf ein Ressort allein entscheiden. Das Portal
schlägt daraus den Verantwortlichen vor und weist auf einen nötigen Beschluss hin. Es **sperrt nichts**: maßgeblich bleiben
Satzung und Geschäftsordnung. Die Geschäftsordnung selbst liegt als Dokument unter *Vereinsdokumente* (Hilfe); ein Entwurf
steht in [geschaeftsordnung-vorstand-entwurf.md](geschaeftsordnung-vorstand-entwurf.md).
Die Geschäftsordnung nennt keine festen Beträge, sondern verweist auf die hier gepflegten Grenzen (Entscheidung Torsten
13.12.2026: „pflegbar“). Ändert der Vorstand eine Grenze per Beschluss, trägt er sie im Portal ein; die Geschäftsordnung
bleibt unverändert.

## 1. Ressorts pflegen

App **Vorstandssitzungen** → Reiter **Zuständigkeiten** (`/tco/vorstand?tab=ressorts`).

- Ansehen mit *Vorstandssitzungen ansehen*, anlegen/ändern/löschen mit *Vorstandssitzungen pflegen*.
- Je Ressort: Name, Aufgabenbereich (Stichworte), **Zuständig**, **Vertretung**, eigene Betragsgrenze (leer = allgemeine).
- Zuständig und Vertretung sind Mitglieder der **Vorstandsgruppe** (Einstellungen → Vorstandssitzungen). Eine Person kann
  mehrere Ressorts führen. Scheidet jemand aus der Gruppe aus, zeigt die Übersicht einen Hinweis.
- Startwerte: Finanzen, Sport, Jugend, Anlage (ohne Person). Nicht mehr gebrauchte Ressorts auf „nicht aktiv“ setzen oder
  löschen; Themen behalten beim Löschen ihren Inhalt und verlieren nur die Zuordnung.

Bewusst **nicht** an der Rolle in der Mitgliedergruppe (`kal_gruppe_mitglieder.rolle`) gespeichert: Eine Rolle ist ein Amt
(KassenwartIn), ein Ressort ein Aufgabenbereich mit Vertretung und Grenze; eine Person kann mehrere haben. Die Personen
kommen aber aus der Gruppe, die Rolle wird in der Übersicht angezeigt.

### Vertretung aktiv schalten (Abwesenheit)

Im Ressort lässt sich eintragen, von wann bis wann die zuständige Person **abwesend** ist (Urlaub, Krankheit; beide Tage
eingeschlossen, braucht eine Vertretung). In dieser Zeit **handelt die Vertretung**: Sie ist bei neuen Aufgaben vorgeschlagen,
der Hinweis „Wer entscheidet“ nennt sie mit dem Zusatz „(Vertretung)“, die Übersicht zeigt „vertritt bis …“. Nach dem Ende
gilt ohne weiteres Zutun wieder die zuständige Person. Bestehende Aufgaben werden nicht umgehängt.

## 2. Betragsgrenzen: eine Treppe für Ressorts und Umlaufbeschlüsse

| Betrag | Wer entscheidet |
| --- | --- |
| bis zur **Ressortgrenze** | das zuständige Ressort allein |
| darüber bis zur **Umlaufgrenze** (Vorgabe 500 €) | Beschluss des Vorstands, online als Umlaufbeschluss genügt |
| über der Umlaufgrenze | Beschluss des Vorstands in der Sitzung |

- **Ressortgrenze** = eigener Betrag des Ressorts, sonst die allgemeine Grenze *Ein Ressort entscheidet allein bis*, sonst
  die Umlaufgrenze. Solange keine Ressortgrenze eingetragen ist, gilt also **eine Zahl für beides**.
- Einstellen: *Administration → Einstellungen → TC Oberthal → Vorstandssitzungen* (Abschnitte *Umlaufbeschlüsse* und
  *Zuständigkeiten*). Die Ressortgrenze darf nicht über der Umlaufgrenze liegen; wird die Umlaufgrenze gesenkt, werden
  höhere eigene Grenzen der Ressorts angeglichen.
- Die Regel steht einmal in `modules/tco/server/vorstand/ressort-regeln.ts` (`betragEntscheidung`), Server und Oberfläche
  nutzen dieselbe Funktion. Die Sperre „Betrag über der Grenze“ beim Start eines Umlaufbeschlusses bleibt wie bisher
  ([vorstand-umlaufbeschluss.md](vorstand-umlaufbeschluss.md)).

## 3. Nutzung im Themenparkplatz

- Im Thema: **Ressort (Zuständigkeit)** und **Voraussichtlicher Betrag**. Unter dem Ressort stehen zuständige Person und
  Vertretung; die Themenliste zeigt das Ressort als Kennzeichen.
- Mit Betrag erscheint **Wer entscheidet**: grün „Ressort kann allein entscheiden“, blau „Beschluss nötig, als
  Umlaufbeschluss online oder in der Sitzung“ mit dem Link **Online abstimmen** (der Betrag wird in den Umlauf übernommen),
  orange „über der Umlaufgrenze, bitte in der Sitzung beschließen“. Ohne Ressort entscheidet immer der Vorstand.
- **Neue Aufgabe (Schritt) am Thema oder am Tagesordnungspunkt:** Als Verantwortlicher ist die zuständige Person des
  Ressorts vorgeschlagen (bei Abwesenheit die Vertretung) und frei änderbar.
- **Tagesordnungspunkt:** Das Ressort des Themas steht als Kennzeichen am Punkt der Sitzung.

## 4. Technik

- Tabellen: `tco.vs_ressorts`; Spalten `tco.vs_cfg.ressort_betrag_max`, `tco.vs_themen.ressort_id`, `tco.vs_themen.betrag`.
- Server: `ressorts.ts`, `ressort-regeln.ts`, `ressort-routes.ts` (`GET/POST /vorstand/ressorts`, `PUT/DELETE /vorstand/ressorts/:id`).
- Oberfläche: `modules/tco/web/vorstand/Ressorts.tsx`, Felder in `Themen.tsx`, Einstellung in `Einstellungen.tsx`.
- Tests: `server/test/tco_vorstand_ressort_regeln.test.ts`, `server/test/tco_vorstand_ressorts.test.ts`.

## 5. Offen / später

- Bei Abwesenheit auch Benachrichtigungen bestehender Aufgaben an die Vertretung.
- Ressort im Protokoll (PDF) ausweisen.

## Checklisten und jährliche Pflichttermine

Eine Checkliste (z. B. die Vorlage *Jahrespflichten Vorstand*) lässt sich unter *Wiederholung und Aufgaben* einem Ressort
zuordnen (`tco.cl_checklisten.ressort_id`). Wirkung:

- Aufgaben aus Punkten, die **keine eigene verantwortliche Person** haben und deren Checkliste auch keine nennt, gehen an die
  Person, die für das Ressort handelt; ist die Vertretung gerade aktiv (Abwesenheit), an die Vertretung
  (`vorstand/schritte.ts` `ressortHandelt`). Reihenfolge: Person am Punkt → Person der Checkliste → Ressort → Einreicher.
- Das Thema, das die Aufgaben trägt, bekommt das Ressort (Hinweis „Wer entscheidet“, Ressort-Marke).
- Kopien der Checkliste behalten das Ressort. Wird ein Ressort gelöscht, ist die Checkliste ohne Ressort.
- In der Checkliste steht das Ressort im Kopf (*Ressort im Vorstand*).

**Betrag aus dem Projekt (14.12.2026, Zusammenspiel Punkt 6):** Hat ein Thema ein Projekt und keinen eigenen Betrag, rechnet der Hinweis *Wer entscheidet* mit den **geplanten Kosten des Projekts** (Summe der Kostenpositionen, wie `budget().kosten`; `PJ_KOSTEN_SQL` in `vorstand/projekt-typ.ts`, geliefert als `Thema.projekt.kosten` und in der Projektauswahl `GET /vorstand/projekte`). Im Thema steht unter dem leeren Feld „Aus dem Projekt: 4.800,00 € (geplante Kosten)“, und ein Umlaufbeschluss aus dem Thema übernimmt den Betrag. Ein **eigener Betrag am Thema geht vor** (z. B. wenn nur über einen Teil des Projekts entschieden wird); gespeichert wird am Thema weiterhin nur der eigene Betrag, die Zahl aus dem Projekt bleibt also immer aktuell. Test `tco_vorstand_projekt.test.ts` (letzter Fall).

**Sicht „Mein Ressort“ (14.12.2026, Zusammenspiel Punkt 4; Code `vorstand/ressort-sicht.ts`, Oberfläche `web/vorstand/RessortSicht.tsx`):** Der Reiter *Zuständigkeiten* zeigt je Ressort alles, was dazugehört: Kennzahlen (offene Themen, offene Aufgaben, überfällig, Projekte, Checklisten) und vier Listen – **Themen** (offen, mit Stand bzw. „Umlauf läuft bis …“), **Aufgaben** (offene Aufgaben dieser Themen nach Fälligkeit, die ersten acht, sonst Absprung in die Aufgabenliste), **Projekte** (laufende Projekte der Themen; das Ressort kommt vom Thema) und **Checklisten und Pflichttermine** (Checklisten mit diesem Ressort, nächster Termin bzw. jährlicher Stichtag). Jede Zeile springt dorthin, wo man weiterarbeitet. Wer in einem Ressort **zuständig ist oder vertritt** (Mitglied des angemeldeten Benutzers, `meineRessorts`, `GET /vorstand/ressorts` → `mein`), startet in *Mein Ressort*; der Umschalter wechselt zu *Alle Ressorts* (die bisherige Tabelle). Dort öffnet *Ansehen* dieselbe Sicht für jedes Ressort. `GET /vorstand/ressorts/:id/sicht` (Recht *Vorstandssitzungen ansehen*); es wird nichts Neues gespeichert, die Sicht liest Themen (`themenLesen`), Aufgaben (`schritteLesen` mit `ressortId`), Projekte und Checklisten. Test `tco_vorstand_ressorts.test.ts`.
