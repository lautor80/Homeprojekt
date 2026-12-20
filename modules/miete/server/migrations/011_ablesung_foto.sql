-- Zählerstände wie beim TC Oberthal erfassen (20.12.2026, Torsten): Art (Ablesung oder Schätzung), Foto vom Zählwerk
-- und wer den Stand erfasst hat. Ein Zählerwechsel bleibt in der Vermietung ein neuer Zähler (alter wird ausgeblendet),
-- deshalb gibt es hier kein Aus-/Einbau. Das Foto wird im Änderungsprotokoll nicht mitgeschrieben (nur maskiert).
alter table miete.ablesungen
  add column art         text not null default 'ABLESUNG' check (art in ('ABLESUNG', 'SCHAETZUNG')),
  add column foto        bytea,
  add column foto_typ    text,
  add column erfasst_von uuid references core.users(id) on delete set null;
select core.enable_audit('miete.ablesungen', 'ZAEHLER', 'zaehler_id', 'foto');
