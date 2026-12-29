# Aufträge

Fracht- und Holzträgeraufträge, Liste (gruppiert nach Status) oder Baum Art → Kunde → Auftrag mit Saldo, Filter Geschäftsjahr/Monat/Fakturadatum/Status/Suche.

**Saldo der Baumansicht** (berichtigt 23.12.2026): Rechnungsbetrag netto − Frachtpreis VK aller Fahrten. Vorher wurde der Frachtpreis EK (Preis des Kunden) vom
Bruttobetrag abgezogen – übrig blieb bei Frachten nur die Mehrwertsteuer. `GET /auftraege` liefert dafür `netto`.
