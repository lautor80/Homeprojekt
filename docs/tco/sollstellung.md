# Sollstellung

fertig: Gläubigerdaten mit Prüfung (IBAN, Gläubiger-ID), Vorschlag je Sollmonat (Turnus, Laufzeit, Beitragsstamm, Zahler am Vertrag bzw. abweichender Zahler, Mandat, Ausschlussgründe), einzelne Positionen abwählbar, SEPA-Datei pain.008.001.02 im Linear-Layout (je Zahler und Mandat eine Lastschrift), PDF-Protokoll mit Ablage in Paperless, Storno.

**Nachholung des Vormonats:** Jeder Vorschlag prüft zusätzlich den Vormonat – Beiträge, die dort fällig waren und in keinem Lauf stehen (Vertrag nachträglich angelegt, Mandat/IBAN fehlte, Position abgewählt), kommen als eigene Position „<Vertragsart> MM/JJJJ“ mit Hinweis *Nachholung* dazu (abwählbar; gespeichert mit dem Sollmonat des Vormonats, daher nie doppelt). Nur wenn es für den Vormonat einen nicht stornierten Lauf derselben Beitragsart gibt; ein inzwischen beendeter Vertrag schließt die Nachholung nicht aus (`vorschlag` in `modules/tco/server/soll/logik.ts`, Test `server/test/tco_soll.test.ts`).

**Familienbeitrag nur einmal je Familie:** Haben mehrere Personen einer Familie (gleicher Zahler oder Familienverknüpfung, `familie.ts`) einen Vertrag der Familienart – so legen Mitgliedsantrag und Vertragsangebot die weiteren Personen an –, wird nur einer eingezogen: ein schon eingezogener oder individuell bepreister Vertrag, sonst der mit Betrag am Vertrag, sonst der des Selbstzahlers, sonst der älteste. Die übrigen stehen unter *Ausgeschlossen* mit dem Grund „Im Familienbeitrag enthalten“ und werden nicht nachgeholt (`familienbeitragEnthalten`, Test `server/test/tco_soll_familie_logik.test.ts`).

**Live-Filter:** Über den Positionen (Vorschlag und Lauf) filtert ein Textfeld während der Eingabe nach Mitglied, Zahler, Mitgliedsnummer oder Vertragsart; Summe und Lastschriftdatei bleiben davon unberührt.

**Verbucht wird nur in FI Belege:** der Bankimport erkennt die Sammelgutschrift und bucht sie je Position auf die Erlöskonten; ein Storno dort öffnet den Lauf wieder

**Sonstige Forderungen:** Der Haken *Sonstige Forderungen* nimmt offene Forderungen außerhalb der Verträge in den Vorschlag (Tabelle `tco.soll_forderungen`, Beitragsart `FO`, Vertragsnummer „FO<Nr.>“) – die Fehlbeträge der Pflicht-Arbeitsstunden ([Arbeitsstunden](arbeitsstunden.md)) und die Teilnahmegebühren von Veranstaltungen ([Vereinskalender](vereinskalender.md)). Es gelten dieselben Prüfungen wie für Beiträge; Lauf, Verbuchung und Storno führen den Status der Forderung mit.

**An Bank senden** (seit 22.12.2026): Ein Lauf mit Status „Datei erzeugt“ (`E`) und Fälligkeit ab heute geht auf Knopfdruck als Sammellastschrift (HKDME) per FinTS an die Bank – Recht `tco.fi:bank_senden`, Freigabe mit TAN, nur einmal je Lauf (Sendeprotokoll `tco.bank_auftrag`). Siehe `docs/tco/bankabruf.md`.
