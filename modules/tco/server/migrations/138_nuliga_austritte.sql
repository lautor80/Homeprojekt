-- nuLiga-Austritte: Ausgetretene Mitglieder einmal im Jahr (Januar) gesammelt in nuLiga entfernen (Sportwart).
-- Das Portal ermittelt die Kandidaten (Austrittsdatum überschritten) und prüft die namentlichen Mannschaftsmeldungen;
-- das Browser-Skript löscht in nuLiga erst die Spiellizenz und beendet dann die Mitgliedschaft und meldet das Ergebnis.

-- letztes Ergebnis je Mitglied; „geloescht“, „nicht_gefunden“ und „erledigt“ gelten als abgeschlossen
create table if not exists tco.nuliga_austritte (
  adrnr    text primary key,
  ergebnis text not null check (ergebnis in ('geloescht', 'vorgemerkt', 'gemeldet', 'nicht_gefunden', 'uebersprungen', 'fehler', 'erledigt')),
  -- Spiellizenz: geloescht · keine (nicht in der Lizenzlöschung) · offen (Löschung nicht angenommen) · null (nicht versucht)
  lizenz   text,
  text     text,
  am       timestamptz not null default now(),
  von      text not null
);

-- Läufe des Browser-Skripts: Einmal-Schlüssel für die Rückmeldung (zwei Tage gültig)
create table if not exists tco.nuliga_austritt_laeufe (
  token_hash      text primary key,
  adrnrs          text[] not null,
  erstellt_von_id uuid,
  erstellt_von    text not null,
  erstellt_am     timestamptz not null default now(),
  gueltig_bis     timestamptz not null
);

-- Rechte (App „nuLiga-Austritte“, Bereich Sport): die Rolle SPORTWART und jede Rolle, die Spielerdaten pflegt (tco.sport:edit)
insert into core.role_permissions (role_id, permission)
select distinct r.id, x.p
  from core.roles r, (values ('tco.nuligaaustritt:display'), ('tco.nuligaaustritt:execute')) as x(p)
 where r.id = 'SPORTWART' or lower(r.name) like '%sportwart%'
    or exists (select 1 from core.role_permissions rp where rp.role_id = r.id and rp.permission = 'tco.sport:edit')
on conflict do nothing;
