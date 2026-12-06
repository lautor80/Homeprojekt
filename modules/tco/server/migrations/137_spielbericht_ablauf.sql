-- Spielberichte: Ablauf Mannschaftsführer → Sportwart → nuLiga
--  entwurf → eingereicht (Mannschaftsführer) → geprueft (Sportwart) → uebertragen (in nuLiga gespeichert)
--  Der Sportwart kann einen eingereichten oder geprüften Bericht mit Kommentar zurückgeben (→ entwurf).
alter table tco.sb_berichte drop constraint if exists sb_berichte_status_check;
alter table tco.sb_berichte add constraint sb_berichte_status_check check (status in ('entwurf', 'eingereicht', 'geprueft', 'uebertragen'));
alter table tco.sb_berichte
  add column if not exists geprueft_am    timestamptz,
  add column if not exists geprueft_von   text,
  add column if not exists nuliga_am      timestamptz,
  add column if not exists nuliga_von     text,
  -- letzte Meldung des nuLiga-Sammellaufs (z. B. „Begegnung nicht gefunden“)
  add column if not exists nuliga_hinweis text,
  add column if not exists rueckgabe_text text,
  add column if not exists rueckgabe_am   timestamptz,
  add column if not exists rueckgabe_von  text;

-- Mannschaften des Vereins (Konkurrenz + Mannschaftsnummer, z. B. Herren 40 / 1) → Mitgliedergruppe;
-- wer in dieser Gruppe die Rolle „Mannschaftsführer“ hat, darf die Spielberichte der Mannschaft erfassen
create table if not exists tco.sb_mannschaften (
  konkurrenz text not null,
  nr         integer not null check (nr between 1 and 99),
  gruppe_id  integer references tco.kal_gruppen(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (konkurrenz, nr)
);
create trigger sb_mannschaften_touch before update on tco.sb_mannschaften for each row execute function core.touch_updated_at();
select core.enable_audit('tco.sb_mannschaften', 'SPIELBERICHT', 'konkurrenz,nr', '', 'updated_at');

-- nuLiga-Sammelläufe: Einmal-Schlüssel (nur als Hash), mit dem das Browser-Skript gespeicherte Berichte zurückmeldet
create table if not exists tco.sb_nuliga_laeufe (
  token_hash      text primary key,
  spieltage       integer[] not null,
  erstellt_von_id uuid,
  erstellt_von    text not null,
  erstellt_am     timestamptz not null default now(),
  gueltig_bis     timestamptz not null
);

-- Rechte: Sportwart prüft und überträgt; neue Rolle Mannschaftsführer erfasst nur die eigenen Mannschaften
insert into core.role_permissions (role_id, permission)
select 'SPORTWART', 'tco.spielbericht:pruefen' where exists (select 1 from core.roles where id = 'SPORTWART')
on conflict do nothing;
insert into core.roles (id, name, description, system)
values ('MANNSCHAFTSFUEHRER', 'Mannschaftsführer',
        'Mannschaftsführer: Spielberichte der eigenen Mannschaft erfassen (Foto, Freigaben) und beim Sportwart einreichen. Welche Mannschaft, steht unter Spielberichte → Mannschaften (Mitgliedergruppe mit Rolle „Mannschaftsführer“).', false)
on conflict (id) do nothing;
insert into core.role_permissions (role_id, permission)
values ('MANNSCHAFTSFUEHRER', 'tco.spielbericht:display'), ('MANNSCHAFTSFUEHRER', 'tco.spielbericht:eigene')
on conflict do nothing;
