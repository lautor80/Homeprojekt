# Vorstand: Kapazitätsplanung (Belastung je Person und Monat)

Stand 15.12.2026 · umgesetzt · Migration `202_vs_kapazitaet.sql`.

Zeigt je Person und Monat, wie viel Arbeit aus Aufgaben und Projekten ansteht und wie viel Zeit die Person dafür hat.
Gespeichert wird **nur das Angebot**. Die Belastung rechnet der Server bei jedem Lesen neu aus Aufgaben, Ressourcenplan und
bestätigten Stunden – sie ist damit immer aktuell, es gibt keinen Stand, der veralten kann.

## 1. Wo es steht

| Ort | Inhalt | Recht |
| --- | --- | --- |
| **Vorstandssitzungen** → Reiter **Kapazität** (`/tco/vorstand?tab=kapazitaet`) | alle Mitglieder der Vorstandsgruppe | *Vorstandssitzungen ansehen* |
| **Projekte** → Projekt → Reiter **Kapazität** | die im Projekt eingeplanten Personen (auch Helfer), Gesamtbelastung und „hier“ = Anteil des Projekts | *Projekte ansehen* |

Beide Stellen nutzen dieselbe Sicht (`web/vorstand/Kapazitaet.tsx`) und dieselbe Rechnung. Im Projekt sieht man die
Gesamtbelastung jeder Person als Zahl; **was außerhalb des Projekts dahintersteckt**, zeigt die Aufstellung nur, wer auch die
Vorstandssitzungen ansehen darf. Gelesen wird beim Öffnen des Reiters, wenn das Fenster wieder nach vorn kommt, und im
Projekt nach jedem Sichern der Planung.

**Säulendiagramm** über der Tabelle (15.12.2026): Bedarf je Monat gestapelt, das Angebot als gestrichelte Stufe; Auswahl
ganzer Vorstand bzw. alle eingeplanten Personen oder eine Person (Klick auf eine Zelle der Tabelle wählt sie ebenfalls). Teile im
Vorstand: geleistet (bestätigt), offen aus Projekten (`Zelle.aus_projekten`), offen aus Aufgaben ohne Projekt, vorgemerkt (blass);
im Projekt: dieses Projekt, andere Arbeit, vorgemerkt. Gezeichnet mit dem Kernbaustein `web/src/components/Saeulen.tsx`, der dafür
gestapelte Teile (`stapel`), eine Linie (`linie`), Legende und Klick (`onKlick`, `gewaehlt`) bekommen hat – eine Reihe wie bisher
geht unverändert (Claude-Verbrauch).

## 2. Angebot (verfügbare Stunden)

- Je Person ein **üblicher Wert** in Stunden je Monat und beliebig viele **abweichende Monate** (z. B. 0 im Urlaub).
- Das eigene Angebot pflegt jede Person selbst (**Mein Angebot**); für andere braucht es *Vorstandssitzungen pflegen*.
- Ohne Angebot gibt es keine Prozentzahl – die Zelle ist grau („kein Angebot hinterlegt“), die Stunden stehen trotzdem da.
- Tabellen `tco.vs_kapazitaet_standard` (adrnr → Stunden) und `tco.vs_kapazitaet` (adrnr, Monatserster → Stunden).

## 3. Bedarf: woher die Stunden kommen

| Posten | Stunden | Zeitraum |
| --- | --- | --- |
| Vorgang im Projekt **mit Ressourcenplan** | Planzeilen der Person (Reiter *Ressourcen*) – nur diese | gerechneter Beginn bis Ende des Vorgangs (Terminplan) |
| Planzeile ohne Vorgang | Stunden der Zeile | Laufzeit des Projekts |
| Aufgabe **ohne** Ressourcenplan (mit oder ohne Projekt) | **Aufwand** an der Aufgabe (Schätzung), sonst die **Pauschale** | Beginn bzw. Anlagedatum bis Termin |

- **Pauschale**: Stunden je Aufgabe ohne Schätzung, Startwert 2, änderbar im Reiter Kapazität (`vs_cfg.aufgabe_pauschale_std`).
- **Aufwand** (`vs_schritte.aufwand_std`): freiwilliges Feld im Dialog der Aufgabe. Hat ein Vorgang einen Ressourcenplan,
  zählt der Plan (Entscheidung zu Issue 692: Planstunden im Projekt nur aus dem Ressourcenplan).
- **Welche Projekte zählen:** *genehmigt* und *in Umsetzung*. *Beantragt* ist **vorgemerkt**: Die Stunden stehen dabei, zählen
  aber nicht zur Auslastung – so sieht man vor dem Beschluss, ob die Leute dafür da sind. Ideen, Zurückgestelltes, Abgelehntes
  und Abgeschlossenes haben keinen Bedarf; ihre offenen Aufgaben zählen wie Aufgaben ohne Projekt.
- Helfer ohne Mitgliedsnummer („4 Helfer × 6 Stunden“) gehören zu keiner Person und erscheinen nicht.

## 4. Rechnung (`server/vorstand/kapazitaet-regeln.ts`)

- **Offen** je Posten = Plan − bestätigte Stunden, nie unter 0. Erledigte und entfallene Aufgaben haben nichts mehr offen.
- Das Offene wird **gleichmäßig über die Tage** von heute (bzw. dem späteren Beginn) bis zum Termin verteilt und je Monat summiert.
- **Überfällig** und **ohne Termin** liegen ganz im laufenden Monat und sind in der Aufstellung gekennzeichnet.
- **Ist** = bestätigte Projektstunden im Monat ihres Datums (gemeldete, noch nicht bestätigte stehen gesondert).
- **Belastung** eines Monats = Ist + Offenes. Vergangene Monate bestehen damit nur aus dem Ist.
- **Auslastung** = Belastung ÷ Angebot. Ampel: bis 80 % im Rahmen, über 80 % knapp, über 100 % überlastet.
- Die Summenzeile zählt beim Angebot nur Personen, die eines hinterlegt haben.

## 5. Bewusst nicht gebaut

- Kein gespeicherter Stand und keine Historie der Auslastung – die Zahl ist immer die von jetzt.
- Keine Sperre: Das Portal weist auf Überlast hin, verhindert aber keine Zuweisung.
- Ist-Stunden gibt es nur für Projekte (Meine Zeiten). Für Aufgaben ohne Projekt wird keine Zeit erfasst; sie fallen mit „erledigt“ aus der Belastung.
- Aufgaben Externer (ohne Mitgliedsnummer) zählen nicht.

## 6. Schnittstellen

- `GET /vorstand/kapazitaet?von=JJJJ-MM&monate=n` · `PUT /vorstand/kapazitaet/angebot` · `PUT /vorstand/kapazitaet/pauschale`
- `GET /projekte/:id/kapazitaet?von=…&monate=…`
- Tests: `server/test/tco_vorstand_kapazitaet_regeln.test.ts`, `server/test/tco_vorstand_kapazitaet.test.ts`.
