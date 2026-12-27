-- Fortschritt je Gutschein (27.12.2026): Vermerk, wann ein von der Verwaltung ausgestellter Gutschein versendet bzw. übergeben
-- wurde. Leer heißt nur „nicht vermerkt“: Online gekaufte und bestellte Gutscheine stehen dem Käufer mit der Zahlung im Portal
-- bereit, und was einer Person gehört, ist angekommen – das leitet das Portal selbst ab (gutschein/regeln.ts, fortschritt).
alter table tco.gs_gutscheine add column if not exists versendet_am date;
