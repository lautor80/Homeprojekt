-- Platz buchen: echte Warteliste (27.12.2026). Aus „Sag mir, wenn frei wird“ (Migration 164) wird eine Reihenfolge: Die frei gewordene
-- Zeit wird dem Ersten für eine Frist angeboten und so lange für ihn reserviert, danach dem Nächsten (platz/frei.ts).
alter table tco.platz_vormerkung add column if not exists status text not null default 'WARTET'
  check (status in ('WARTET', 'ANGEBOTEN', 'ANGENOMMEN', 'ABGELEHNT', 'VERFALLEN', 'GEMELDET'));
-- laufendes Angebot: Platz und Zeit, die reserviert sind, und bis wann
alter table tco.platz_vormerkung add column if not exists angebot_platz_id int references tco.plaetze(id) on delete set null;
alter table tco.platz_vormerkung add column if not exists angebot_von time;
alter table tco.platz_vormerkung add column if not exists angebot_bis time;
alter table tco.platz_vormerkung add column if not exists angebot_frist timestamptz;
-- schon gemeldete Vormerkungen sind erledigt; offene behalten ihren Platz in der Reihe (angelegt)
update tco.platz_vormerkung set status = 'GEMELDET' where gemeldet is not null and status = 'WARTET';
drop index if exists tco.platz_vormerkung_offen_idx;
create index if not exists platz_vormerkung_warteliste_idx on tco.platz_vormerkung (datum) where status in ('WARTET', 'ANGEBOTEN');
