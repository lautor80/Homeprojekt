-- Auftragsliste: Belege in Paperless je Auftrag (Posteingang / eigene Ablage) in der Spalte „Auftrag“.
-- Doku: docs/euroflex-auftragsliste.md

-- Zählung über die Verknüpfung Auftrag ↔ Paperless-Dokument und die Herkunft aus dem Posteingang
create index if not exists eing_dokumente_paperless_idx on transport.eing_dokumente (paperless_id) where paperless_id is not null;

-- Niemand verliert etwas: Wer Aufträge sieht, sieht auch die Belege
insert into core.role_permissions (role_id, permission)
select role_id, 'transport.belege:display' from core.role_permissions where permission = 'transport.auftraege:display'
on conflict do nothing;
