-- Arbeitsvorrat (#232): Einträge auf der Startseite „als gelesen markieren“ – je Benutzer.
-- Hinweise (core.hinweise) haben ihr eigenes „gesehen“ für alle; hier stehen die übrigen Einträge, die sich aus dem
-- aktuellen Stand berechnen (Halle aufsperren, Miete offen, Protokoll freigeben …). Ein gelesener Eintrag bleibt für
-- diesen Benutzer ausgeblendet, solange sein Inhalt gleich bleibt (stand = Prüfsumme aus Titel, Text, Datum, Betrag und
-- Unterpunkten). Ändert sich der Eintrag, erscheint er wieder. Markierungen zu Einträgen, die es nicht mehr gibt, räumt
-- das Lesen des Arbeitsvorrats ab (server/src/lib/arbeitsvorrat.ts).
-- Kein Änderungsbeleg: persönliche Anzeigeeinstellung des Benutzers, keine fachliche Erledigung.
create table if not exists core.arbeitsvorrat_gelesen (
  user_id    uuid not null references core.users(id) on delete cascade,
  key        text not null,
  stand      text not null,
  gelesen_am timestamptz not null default now(),
  primary key (user_id, key)
);
comment on table core.arbeitsvorrat_gelesen is 'Arbeitsvorrat: je Benutzer als gelesen markierte Einträge der Startseite';
