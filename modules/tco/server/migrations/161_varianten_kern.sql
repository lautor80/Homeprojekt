-- B1 (docs/aufbau-pruefung-2026-11-14.md): Mitglieder-Analyse, Instandhaltung und Hallenschlüssel speichern ihre Varianten wie alle
-- anderen Apps in core.varianten (Varianten im Titel der App, server/src/routes/varianten.ts). Die gespeicherten Varianten der Benutzer
-- werden übernommen: Vorschlagsvariante (isdef = 'X') → Standard, uname '*' bleibt „für alle“. Nicht übernommen werden Inhalte,
-- die kein JSON-Objekt sind (alte SAP-Varianten der Analyse im XML-Format – die konnte die Analyse schon bisher nicht laden).
-- Vorhandene Varianten gleichen Namens in core.varianten bleiben unverändert. tco.rpt_variant bleibt vorerst als Sicherung stehen.
insert into core.varianten (repid, uname, name, standard, inhalt, geaendert)
select case v.repid when 'MITGL_ANALYTIC' then 'tco.analyse' when 'IH_MELDUNGEN' then 'tco.instandhaltung' else 'tco.schluessel' end,
       v.uname, v.variant, coalesce(v.isdef, '') = 'X', v.content::jsonb,
       case when v.changed ~ '^\d{14}' then to_timestamp(left(v.changed, 14), 'YYYYMMDDHH24MISS') else now() end
  from tco.rpt_variant v
 where v.repid in ('MITGL_ANALYTIC', 'IH_MELDUNGEN', 'SCHLUESSEL')
   and v.content is json object
on conflict (repid, uname, name) do nothing;

comment on table tco.rpt_variant is 'Alte Anzeigevarianten (SAP ZTCO_RPT_VARIANT, bis 12/2026 Analyse, Instandhaltung, Hallenschlüssel) – nur noch Sicherung, übernommen nach core.varianten (Migration 161)';
