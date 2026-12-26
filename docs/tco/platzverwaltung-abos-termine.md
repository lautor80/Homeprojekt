# Platzverwaltung → Abos → Termine (einzelnen Abo-Termin stornieren)

**Einen einzelnen Termin einer Abo-Serie stornieren, ohne das Abo zu beenden** – für alle Abos (Serien- und Einzelabrechnung, Portal und EP3).

**Bedienung:** Reiter *Abos* → Knopf **Termine** in der Zeile des Abos: Liste der kommenden Termine (Haken *Auch vergangene Termine zeigen*) mit Status (offen / abgerechnet mit Rechnungsnummer / storniert mit Kommentar) → **Termin stornieren** → in der Zeile bestätigen (*TT.MM.JJJJ wirklich stornieren*; Kommentar freiwillig, bei abgerechneten Terminen Pflicht – die Rechnung bleibt unverändert und ist in der App „Rechnungen verwalten“ zu prüfen). Derselbe Dialog öffnet sich aus der *Belegung*: Abo-Termin anklicken → **Andere Termine des Abos…** (der angeklickte Termin ist markiert); der rote Knopf heißt bei Abo-Terminen jetzt **Diesen Termin stornieren** (bisher „Stornieren“ – wirkte schon immer nur auf den einen Termin).

Der stornierte Termin ist frei, zählt nicht mehr in Statistik und Abrechnung und bleibt auch bei einem erneuten EP3-Import storniert (`storno_portal`); *Beenden* storniert weiterhin alle Termine ab einem Datum.

**Berechtigung:** `tco.platz:abotermine` (Tennishalle → Platzverwaltung, setzt `tco.platz:admin` voraus; Migration `117_platz_abotermine.sql` gibt es allen Rollen, die die Platzverwaltung haben).

**Ein-/Ausschalten:** Administration → Einstellungen → Funktionen → Platzverwaltung → *Abo: einzelne Termine stornieren* (`tco.platz.abotermine`); abgeschaltet verschwinden beide Knöpfe, der einzelne Termin lässt sich weiter über die Belegung stornieren. Routen `GET /platz/admin/abos/:bid/termine`, `POST /platz/admin/abos/:bid/termine/storno` (`aboTermineLesen`/`aboTerminVerwaltungStornieren` in `platz/logik.ts`), Oberfläche `modules/tco/web/platz/AboTermine.tsx` + `aboTermine.ts`, Tests `server/test/tco_abo_termine.test.ts` und `server/test/tco_platz.test.ts`.
