# Vereinshandbuch mit Notfallplan

Stand 16.12.2026 · umgesetzt (Issue #715) · Migrationen 194, 209 · App *TC Oberthal → Vereinshandbuch* (`/tco/handbuch`),
öffentliche Notfallseite `/notfall`.

Das Handbuch sammelt an einer Stelle, **wer** im Verein wofür zuständig ist, **wie** die wiederkehrenden Abläufe gehen und
**was im Notfall** zu tun ist. Es wird im Portal gepflegt und ist damit immer aktuell: Namen und Telefonnummern stehen nicht
fest im Text, sondern kommen über Platzhalter aus den [Zuständigkeiten](../../modules/tco/server/vorstand/ressorts.ts)
(Ressorts mit Vertretung) und dem Mitgliederstamm.

## 1. Aufbau

| Teil | Inhalt (Startkapitel) |
|---|---|
| 1 Organisation | Zuständigkeiten und Vertretung, Geschäftsordnung, Ansprechpartner, Jährliche Pflichttermine |
| 2 Abläufe | Kasse, Platz- und Hallenbuchung, Mitgliederverwaltung, Generalversammlung |
| 3 Notfallplan | Notfallkarte (öffentlich), Unfall oder medizinischer Notfall, Schaden an Anlage oder Gebäude, Ausfall Portal/Server/Administrator, Datenpanne (DSGVO), Ausfall eines Vorstandsmitglieds |

Die Startkapitel stammen aus dem Entwurf „Notfallplan TC Oberthal“ und werden nur eingespielt, wenn die Tabelle leer ist.
Migration 241 ergänzt im Kapitel „Ausfall Portal, Server oder Administrator“ den Totalausfall des Servers (Kurzfassung des
Wiederanlaufs, ausführlich im [Notfallhandbuch](../portal/notfallhandbuch.md), Notfall 5) – nur solange die ersetzten Sätze aus dem
Startinhalt unverändert im Text stehen.
Angaben, die noch fehlen, stehen als `[offen: …]`, Annahmen als `[prüfen: …]` im Text – beides erscheint **orange**.

Die App hat drei Bereiche (ab 1100 px nebeneinander, schmaler untereinander mit Kapitelauswahl oben):
links die Kapitel je Teil mit ihrem Stand, in der Mitte das Kapitel, rechts *Stand des Kapitels*, bei öffentlichen
Kapiteln *Notfallseite und Aushang* und bei verknüpfter Checkliste *Dazu im Portal*.

## 2. Wer sieht was

Jedes Kapitel hat eine Sicht:

| Sicht | Wer | Beispiel |
|---|---|---|
| öffentlich | jeder, auch ohne Anmeldung auf `/notfall` | Notfallkarte |
| Mitglieder | alle mit `tco.handbuch:display` (Rolle MITGLIED bekommt das Recht beim Einspielen) | Unfall, Schaden |
| Vorstand | Vorstand (`tco.vorstand:display`) und Pflegende (`tco.handbuch:edit`) | Kasse, Datenpanne |

Telefonnummern aus dem Mitgliederstamm erscheinen **nur nach der Anmeldung**. Auf der öffentlichen Seite ersetzt der Server sie
durch „über den Vorstand“. Nummern, die öffentlich sein dürfen (z. B. Vereinstelefon, Hausmeister mit Einverständnis), gehören
direkt in den Text.

## 3. Platzhalter

Im Bearbeiten-Dialog stehen alle Platzhalter mit dem aktuellen Wert – anklicken kopiert sie. Im Handbuch erscheint der Wert
**blau**; fehlt er (z. B. Ressort ohne Zuständigen), erscheint ein oranger Hinweis.

| Platzhalter | Ergebnis |
|---|---|
| `{{Ressort Name}}` | wer das Ressort gerade führt; bei aktiver Vertretung „Vertreter (vertritt Zuständigen)“ |
| `{{Ressort Name: Telefon}}` | Telefon (Mobil bevorzugt) der handelnden Person – öffentlich nie |
| `{{Ressort Name: Vertretung}}` | eingetragene Vertretung |
| `{{Verein: Name}}`, `{{Verein: Adresse}}`, `{{Verein: Telefon}}`, `{{Verein: E-Mail}}` | Vereinsdaten aus den Einstellungen |
| `{{Zuständigkeiten}}` | Liste aller aktiven Ressorts mit Zuständigem und Vertretung |
| `{{Pflichttermine}}` | Punkte aller jährlich wiederkehrenden Checklisten (siehe [Checklisten](checklisten.md)) |

Die Startkapitel verwenden `{{Ressort Vorsitz}}`. Solange es kein Ressort „Vorsitz“ gibt, steht dort ein oranger Hinweis –
einmal unter *Vorstandssitzungen → Zuständigkeiten* anlegen.

## 4. Pflege und Prüfung

Mit `tco.handbuch:edit` (beim Einspielen alle Rollen mit Vorstandsrecht): Kapitel anlegen, ändern, löschen; je Kapitel Teil,
Sicht, verantwortliches Ressort, verknüpfte Checkliste und Prüfabstand (Standard 12 Monate).

Stand je Kapitel: **Entwurf** (noch nie geprüft oder als Entwurf markiert) → **aktuell** nach *Als geprüft vermerken* →
**prüfen**, sobald der Prüfabstand abgelaufen ist. Oben in der App steht, wie viele Kapitel fällig sind. Jede Änderung steht im
Änderungsprotokoll (Typ `HB_KAPITEL`).

**Prüfaufgabe (Stufe H4, seit 16.12.2026, Migration 209):** Der Job **Vereinshandbuch: Prüfaufgaben anlegen**
(`tco.handbuch.pruefung`, täglich 06:45, Recht `tco.handbuch:edit`, Code `handbuch/pruefung.ts`) legt für jedes geprüfte Kapitel
30 Tage vor der nächsten Prüfung eine Aufgabe „Handbuchkapitel … prüfen“ an – eine gewöhnliche Aufgabe ohne Thema
(`freieAufgabe`), also mit Meine Aufgaben, Benachrichtigung „zugewiesen“, Erinnerung und Kapazitätsplanung. Verantwortlich ist,
wer das Ressort des Kapitels gerade führt (Vertretung bei Abwesenheit), ohne Ressort das Ressort „Vorsitz“; ist niemand
zuständig, steht ein Hinweis im Laufprotokoll. Je Prüfung höchstens eine Aufgabe (`hb_kapitel.pruef_aufgabe_id`).
*Als geprüft vermerken* hakt sie ab. Kapitel im Entwurf bekommen keine Aufgabe (sonst 14 auf einmal beim Einschalten).
Bewusst **keine eigene Erinnerungs-Mail**: die Aufgabe ist der eine Weg, auf dem der Vorstand Arbeit bekommt.

## 5. Ausdruck, Aushang und QR-Code

- **Drucken**: das ganze Handbuch (so weit man es sehen darf) als PDF, z. B. als Papierexemplar für einen Portal-Ausfall.
- **Aushang drucken** (bei öffentlichen Kapiteln): DIN-A4-Aushang „NOTFALL“ mit 112, 110/116 117 und QR-Code zur Seite
  `/notfall`. Braucht die Portal-Adresse (*Administration → Einstellungen*).

## 6. Schnittstellen (Server)

`GET /api/m/tco/handbuch` (Liste), `GET …/handbuch/kapitel/:id`, `POST …/handbuch/kapitel`, `PUT|DELETE …/handbuch/kapitel/:id`,
`POST …/handbuch/kapitel/:id/geprueft`, `GET …/handbuch/platzhalter`, `GET …/handbuch/druck.pdf?teil=`, `GET …/handbuch/aushang.pdf`,
öffentlich und gebremst `GET …/handbuch/oeffentlich`. Code: `modules/tco/server/handbuch/`, Oberfläche `modules/tco/web/handbuch/`,
Test `server/test/tco_handbuch.test.ts`.

## 7. Offen

- Inhalte: die `[offen: …]`-Stellen (Defibrillator, Haupthahn, Sicherungskasten, externe Kontakte, Meldeweg Datenpanne) liefert
  der Vorstand nach und nach.
- Erinnerung bei fälligen Kapiteln: gebaut als Prüfaufgabe (siehe 4.), nicht als eigene Mail.
- Idee (nicht gebaut): Kapitel als Anlage zu einem TOP.
