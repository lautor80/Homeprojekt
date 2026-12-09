-- Online-Teilnahme (z. B. Teams-Meeting): Link an der Veranstaltung im Vereinskalender und – für Sitzungen ohne
-- verknüpfte Veranstaltung – an der Vorstandssitzung. Bei verknüpfter Veranstaltung gilt deren Link.
alter table tco.kal_events add column if not exists online_link text;
alter table tco.vs_sitzungen add column if not exists online_link text;
