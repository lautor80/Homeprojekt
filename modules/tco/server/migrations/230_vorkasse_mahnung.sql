-- Vorkasse für säumige Zahler (18.12.2026, Wunsch Torsten): Mahnstufen mit der Folge „Vorkasse“ (tco.mahn_cfg.stufen[].vorkasse, jsonb –
-- keine Spalte nötig). Bei einer Vorkasse wegen Mahnung merkt sich die Vorkasse die angemahnten Hallenrechnungen, die mit der Stunde
-- in einer Online-Zahlung beglichen werden, bzw. den gemahnten abweichenden Zahler (dann nur Hinweis, keine Rechnungen).
alter table tco.platz_vorkasse add column if not exists mahn jsonb not null default '[]';   -- [{ "nr": "2026_001", "betrag": 45.00 }]
alter table tco.platz_vorkasse add column if not exists mahn_zahler text;                    -- Name des gemahnten abweichenden Zahlers
