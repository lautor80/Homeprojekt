# Rechnungen verwalten → Automatische Zuordnung: erwartete Beträge je Tag und Person

Im Dialog *Automatisch zuordnen* zeigt die Summe rechts in der **Tageszeile** und in der **Personenzeile** jetzt den **erwarteten Betrag aller angezeigten Buchungen** – auch der noch nicht gewählten künftigen Termine (*Inkl. Zukunft*) –, also das, was je Tag und Person eingehen wird. Weicht die Auswahl ab, steht darunter klein „gewählt …“ (bisher stand dort nur die Summe der angekreuzten Buchungen, bei künftigen Terminen also 0,00 €). Die Kennzahl *Summe* zeigt „gewählt von erwartet“. Buchungen mit Preisfehler zählen nicht zum erwarteten Betrag; gebucht wird unverändert nur die Auswahl. Rechenkern `modules/tco/web/autoSummen.ts`, Test `server/test/tco_auto_summen.test.ts`

**Stufung (28.12.2026):** Tag, Person und Stunde sind auch am Handy und Tablet (bis 900 px) gestuft eingerückt, je Stufe 1 rem. Vorher stand das Kästchen der Stunde dort weiter links als das der Person.
