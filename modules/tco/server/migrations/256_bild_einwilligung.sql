-- Foto-Einwilligung nachholen (23.12.2026): Der Mitgliedsantrag fragt sie ab, Mitglieder von früher haben nie geantwortet.
-- Es gilt weiter das Feld „Verwendung Bild/Name“ im Mitgliedsstamm (checkbox2); hier steht, wann und wie zuletzt geantwortet
-- wurde. Ohne Eintrag und ohne „J“ im Stamm gilt die Frage als offen.
create table if not exists tco.bild_einwilligung (
  adrnr   text primary key,
  antwort boolean not null,
  quelle  text not null check (quelle in ('PORTAL', 'LINK', 'STAMM')),   -- im Portal gefragt, Link aus der E-Mail, Änderung im Stamm
  am      timestamptz not null default now(),
  von     text not null
);
select core.enable_audit('tco.bild_einwilligung', 'MITGLIED', 'adrnr', '', 'am');

-- Anfrage per E-Mail: letzter Versand je Mitglied und persönliche Links (gespeichert wird nur der Hash)
create table if not exists tco.bild_einwilligung_anfrage (
  adrnr        text primary key,
  angefragt_am timestamptz,
  fehler       text
);
create table if not exists tco.bild_einwilligung_link (
  hash        text primary key,
  adrnr       text not null,
  gueltig_bis timestamptz not null default now() + interval '90 days'
);
create index if not exists bild_einwilligung_link_adrnr on tco.bild_einwilligung_link (adrnr);
