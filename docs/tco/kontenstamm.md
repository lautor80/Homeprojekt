# Kontenstamm

fertig: Konten (Nr., Bezeichnung, Kennzahl, Profit-Center) mit Buchungen und Saldo je Jahr (Fenster 6 Jahre), Kontenverwendung je Geschäftsjahr mit Vorschlag, Eigenschaft **Zufallsstichprobe** je Konto (Spalte *Kassenprüfung*: ohne Haken zieht die Kassenprüfung Belege mit diesem Konto nicht zufällig, vorbelegt aus für 8002 und 8006), Filter, Pflege der Jahresanfangs- und Endbestände der Geldkonten mit Abgleich gegen die Saldenrechnung


**Eine Scrollbar (09.12.2026):** Auf dem Rechner rollt der Reiter, nicht zusätzlich die Tabelle in einem eigenen Rahmen; die Kopfzeile bleibt beim Blättern stehen, eine breite Tabelle (6 Jahre) rollt mit dem Reiter auch waagerecht. Gilt für alle Seiten mit Reitern und Tabellen (`web/src/styles.css`, Test `server/test/ein_rollbereich.test.ts`).

**Jahreswechsel (01.01.2027):** Der Anfangsbestand eines Geldkontos wird aus dem jüngsten gepflegten Anfangsbestand und allen Buchungen fortgeschrieben (`anfangsbestand()` in `modules/tco/server/fi/daten.ts`), damit der 01.01. immer dem Kontostand vom 31.12. entspricht. Der gepflegte Endbestand des Vorjahres zählt nur noch, wenn für das Vorjahr kein Anfangsbestand gepflegt ist. Anlass: überholte Endbestände 2026 verdrängten ab dem 01.01.2027 die Buchungen (Darlehen, Bank, Kasse). Test „Jahreswechsel“ in `server/test/tco_konten.test.ts`.
