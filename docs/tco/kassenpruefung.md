# Kassenprüfung

fertig (Menü **Finanzen → Kassenprüfung**, `/tco/kassenpruefung`; Migration `155_kassenpruefung.sql`, Code `modules/tco/server/kassenpruefung` und `modules/tco/web/kassenpruefung`; Änderungsbelege unter *Kassenprüfung*). Je Geschäftsjahr **eine Prüfung** als eigener Ablauf – bisher gab es nur den Punkt in der Checkliste der Generalversammlung. Die Prüfung **liest die Buchhaltung nur**; sie bucht und ändert dort nichts.

**Rechte:** `tco.kassenpruefung:display` ansehen und Prüfbericht drucken – vorbelegt für alle, die den Jahresabschluss sehen oder buchen –, `tco.kassenpruefung:pruefen` prüfen (Kassenprüfer) – vorbelegt für die Rolle `TCO_KASSENPRUEFER`, soweit es sie gibt, sonst in der Rollenpflege vergeben –, `tco.kassenpruefung:stellung` Stellung nehmen (Kassenwart) – vorbelegt für alle, die in FI buchen. **Funktionstrennung:** Die Rollenprüfung (*Administration → Benutzerverwaltung → Rollenmatrix → Prüfung*) meldet, wenn jemand prüfen und zugleich in FI buchen, Lastschriften einziehen oder Stellung nehmen darf – wer die Kasse führt, prüft sie nicht selbst.

**Ablauf**

1. **Neue Prüfung** für ein Jahr, in dem gebucht wurde (ein künftiges Jahr geht nicht, je Jahr nur eine). Dabei hält das Portal die **Salden der Geldkonten zum 31.12.** fest (Konten mit Kennzahl BA/BK, dieselbe Saldenrechnung wie in *FI Belege*); *Salden neu lesen* holt sie später erneut, eingetragene Auszugswerte bleiben.
2. **Bestände abgleichen:** je Geldkonto den Saldo laut Kontoauszug bzw. Kassenzählung eintragen – *stimmt* auf den Cent oder Differenz, mit Bemerkung.
3. **Stichprobe ziehen:** die Belege mit den **größten Beträgen** (ohne Vorzeichen) und eine **Zufallsauswahl** aus dem Rest, zusätzlich einzelne Belege **von Hand** über die interne Nummer. Ein Beleg ist ein FI-Beleg des Jahres, der ein Geldkonto bewegt; schon gezogene werden nicht doppelt gezogen.
4. **Belege prüfen:** *in Ordnung* oder *beanstandet* (mit Begründung); ungeprüfte lassen sich wieder herausnehmen, geprüfte bleiben in der Stichprobe.
5. **Feststellungen** als Hinweis oder Mangel; der Kassenwart nimmt **Stellung** (auch nach dem Abschluss), die Prüfer setzen einen Mangel auf *erledigt*.
6. **Abschließen** mit Ergebnis (*ohne* / *mit Beanstandungen*) und der **Empfehlung zur Entlastung**. Voraussetzungen: Prüfer und Tag der Prüfung, alle Bestände abgeglichen, alle Belege geprüft; *ohne Beanstandungen* geht nicht bei beanstandeten Belegen, abweichenden Beständen oder offenen Mängeln. Danach ist die Prüfung gesperrt, bis sie **wieder geöffnet** wird. Löschen geht nur, solange kein Beleg geprüft ist.

**Prüfbericht (PDF)** im Vereinslayout: Kopf mit Jahr, Prüfern, Datum und Ergebnis, Bestände mit Differenz, Stichprobe mit Ergebnis je Beleg, Feststellungen mit Stellungnahme, freier Berichtstext, Empfehlung zur Entlastung und Unterschriftenzeile – für den Tagesordnungspunkt „Bericht der Kassenprüfer“ der Generalversammlung.

Rechenregeln als reine Funktionen in `modules/tco/server/kassenpruefung/regeln.ts` (`stichprobeWaehlen`, `bestandStimmt`, `abschlussFehler`). Tests: `server/test/tco_kassenpruefung_regeln.test.ts` (Logik), `server/test/tco_kassenpruefung.test.ts` (Datenbank).
