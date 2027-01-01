-- „Für die Bank 1 Saar gibt es nie etwas zu zahlen“ (Torsten, 01.01.2027): gemerkte Wahl in „Offene Rechnungen“.
-- Entgelte bucht die Bank selbst ab. Eine schon getroffene andere Wahl bleibt; zurücknehmen geht in der Liste mit „Wieder öffnen“.
insert into tco.rechnung_absender (absender, weg, von)
values ('bank1saar', 'NICHTS', 'Portal'), ('bank 1 saar', 'NICHTS', 'Portal'), ('bank1 saar', 'NICHTS', 'Portal'), ('bank 1 saar eg', 'NICHTS', 'Portal')
on conflict (absender) do nothing;
