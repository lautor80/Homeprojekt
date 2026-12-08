-- Platz buchen: Benachrichtigungen an die Buchenden (Bestätigung, Erinnerung, Absage durch den Verein).
-- Was wann über welchen Weg (Push, E-Mail) geht, legt der Verein fest: Einstellungen → TC Oberthal → Platzbuchung: Benachrichtigungen.
-- Leeres JSON = Vorgaben aus modules/tco/server/platz/benachrichtigung.ts.
create table if not exists tco.platz_cfg (
  id                int primary key default 1 check (id = 1),
  benachrichtigung  jsonb not null default '{}',
  updated_at        timestamptz not null default now()
);
insert into tco.platz_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.platz_cfg', 'PLATZ_CFG', 'id');

-- Erinnerung vor dem Termin: je Termin höchstens einmal (Job „tco.platz.erinnerung“)
create table if not exists tco.platz_erinnerung (
  bid       text not null,
  datum     date not null,
  gesendet  timestamptz not null default now(),
  primary key (bid, datum)
);
