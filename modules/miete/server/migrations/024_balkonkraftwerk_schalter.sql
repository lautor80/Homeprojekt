-- Balkonkraftwerk je Haus einschalten (26.12.2026, Torsten): Der Schalter in den Einstellungen des Hauses entscheidet, ob es in Auswertungen,
-- Hochrechnung und beim Abruf aus der Anker-Cloud zählt – nicht mehr allein, ob es Tageswerte gibt.
alter table miete.objekt add column pv boolean not null default false;
alter table miete.objekt add column pv_seit date;
alter table miete.objekt add column pv_bis date;
alter table miete.objekt add constraint objekt_pv_zeit check (pv_bis is null or pv_seit is null or pv_bis >= pv_seit);
comment on column miete.objekt.pv_seit is 'Balkonkraftwerk in Betrieb seit';
comment on column miete.objekt.pv_bis is 'Balkonkraftwerk abgebaut am; leer = in Betrieb';

-- wie bisher: Häuser mit Tageswerten oder eingerichtetem Abruf haben eines, in Betrieb seit dem ersten Tageswert
update miete.objekt o set pv = true, pv_seit = (select min(datum) from miete.pv_tage t where t.objekt_id = o.id)
 where exists (select 1 from miete.pv_tage t where t.objekt_id = o.id) or exists (select 1 from miete.pv_anker a where a.objekt_id = o.id);
