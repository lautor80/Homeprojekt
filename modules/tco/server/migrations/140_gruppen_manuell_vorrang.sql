-- Mitgliedergruppen: manuelle Pflege hat immer Vorrang vor dem Regelwerk.
--  * Von Hand oder selbst Zugeordnete (kal_gruppe_mitglieder.regel = false) entfernt das Regelwerk nie mehr –
--    das Kennzeichen „andere entfernen“ der Regeln entfällt (Spalte bleibt für ältere Clients, wirkt nicht mehr).
--  * Wer von Hand oder selbst aus einer Gruppe ausgetragen bzw. aus ihr in eine andere Gruppe verschoben wurde, wird
--    vom Regelwerk dort (und in ihren Untergruppen) nicht wieder aufgenommen. Eine erneute Zuordnung von Hand hebt das auf.
create table if not exists tco.kal_gruppe_ausschluesse (
  gruppe_id int  not null references tco.kal_gruppen(id) on delete cascade,
  adrnr     text not null,
  am        timestamptz not null default now(),
  primary key (gruppe_id, adrnr)
);
create index if not exists kal_gruppe_ausschluesse_adrnr_idx on tco.kal_gruppe_ausschluesse (adrnr);
select core.enable_audit('tco.kal_gruppe_ausschluesse', 'KAL_GRUPPE', 'gruppe_id,adrnr');

update tco.kal_gruppen_regeln set andere_entfernen = false where andere_entfernen;
comment on column tco.kal_gruppen_regeln.andere_entfernen is 'entfallen (Migration 140): manuelle Zuordnungen haben Vorrang, das Regelwerk entfernt sie nie';
