-- Zugriff je Haus bzw. Wohnung (20.12.2026, Torsten): Ein Benutzer ohne Eintrag sieht in der Vermietung alle Häuser (wie
-- bisher, soweit seine Rolle die Apps erlaubt). Sobald er hier eingetragen ist, sieht er nur noch diese Häuser; ein Eintrag
-- mit Wohnung beschränkt ihn im Haus auf diese Wohnung(en): ihre Zähler und die Zähler des Hauses ohne Wohnung, die
-- Versorgungsverträge dazu, das eigene Mietverhältnis mit Mieteingängen und der eigene Anteil der Nebenkostenabrechnung.
-- Was er dort ansehen oder ändern darf, regelt weiter seine Rolle. Gepflegt unter Haus und Mieter → Zugriff.
create table miete.zugriff (
  id          serial primary key,
  user_id     uuid not null references core.users(id) on delete cascade,
  -- kein Kaskadieren: verschwände der letzte Eintrag mit dem Haus bzw. der Wohnung, wäre der Benutzer wieder unbeschränkt
  objekt_id   integer not null references miete.objekt(id),
  einheit_id  integer references miete.einheiten(id)
);
create unique index zugriff_eindeutig on miete.zugriff (user_id, objekt_id, coalesce(einheit_id, 0));
create index on miete.zugriff (user_id);
select core.enable_audit('miete.zugriff', 'MIETZUGRIFF', 'id');
