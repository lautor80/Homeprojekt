-- Gutscheine und Zehnerkarten (27.12.2026, Entscheidung Torsten): Der Verkauf ist sofort Erlös auf 8003 Hallenmiete.
-- Setzt das Konto für neue Gutscheine (Kontenfindung) und am Produkt Zehnerkarte. Schon ausgestellte Gutscheine behalten
-- ihr Konto, damit Einlösung und Erstattung dort laufen, wo der Verkauf gebucht ist. Danach frei änderbar.
update tco.gs_cfg set konto = '8003'
 where id = 1 and exists (select 1 from tco.fikonten where konto = '8003');
update tco.produkte set erloeskonto = '8003'
 where prod_key = (select zehnerkarte_prod_key from tco.gs_cfg where id = 1)
   and exists (select 1 from tco.fikonten where konto = '8003');
