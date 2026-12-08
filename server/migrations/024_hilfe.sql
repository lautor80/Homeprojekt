-- Hilfe und Neuigkeiten (Erklärvideos und „Was ist neu“, 08.12.2026) – für alle angemeldeten Benutzer.
--
-- Erklärvideos: Ein Admin lädt sie im Portal hoch (Administration → Einstellungen → Hilfe und Neuigkeiten) und ordnet sie
-- einer oder mehreren Apps zu (pfade = Portalpfade wie /tco/platz). In jeder App zeigt der Knopf „Hilfe“ die passenden Videos,
-- die App „Hilfe und Videos“ alle, die man sehen darf: ein Video ohne App für alle, sonst nur für Benutzer mit diesen Apps.
-- Die Datei liegt in der Datenbank (wie Aushänge und Präsentationsvorlagen) und ist damit in jeder Sicherung.
create table if not exists core.hilfe_videos (
  id           bigserial primary key,
  titel        text not null,
  beschreibung text not null default '',
  pfade        text[] not null default '{}',
  reihenfolge  integer not null default 0,
  dateiname    text not null default '',
  mime         text not null default 'video/mp4',
  groesse      bigint not null default 0,
  inhalt       bytea,
  angelegt_am  timestamptz not null default now(),
  geaendert_am timestamptz not null default now()
);
-- Videos werden beim Abspielen stückweise gelesen (Range-Anfragen): ungepackt speichern, damit substring() nicht das ganze Video entpackt
alter table core.hilfe_videos alter column inhalt set storage external;
comment on table core.hilfe_videos is 'Hilfe: Erklärvideos je App (Datei in inhalt)';
-- Beleg nur für die Angaben zum Video, nicht für die Datei selbst
select core.enable_audit('core.hilfe_videos', 'HILFE_VIDEO', 'id', '', 'inhalt,geaendert_am');

-- Neuigkeiten („Was ist neu“): Neue Apps kommen automatisch aus der Versionsliste (web/src/versionen.json). Hier stehen
--   - zu einer automatischen Neuigkeit ein eigener Text in Alltagssprache oder „ausgeblendet“ (schluessel = 'app:<pfad>'),
--   - eigene Neuigkeiten eines Admins, etwa zu einer neuen Funktion in einer bestehenden App (schluessel = null).
-- pfad: App, zu der die Neuigkeit gehört – sie erscheint nur bei Benutzern, die diese App sehen; leer = für alle.
create table if not exists core.neuigkeiten (
  id           bigserial primary key,
  schluessel   text unique,
  titel        text not null default '',
  text         text not null default '',
  pfad         text not null default '',
  datum        date not null default current_date,
  ausgeblendet boolean not null default false,
  geaendert_am timestamptz not null default now()
);
comment on table core.neuigkeiten is 'Was ist neu: eigene Neuigkeiten und Texte zu automatisch erkannten neuen Apps';
select core.enable_audit('core.neuigkeiten', 'NEUIGKEIT', 'id', '', 'geaendert_am');

-- Gelesen je Benutzer (Schlüssel 'app:<pfad>' bzw. 'eigen:<id>'). Kein Änderungsbeleg: persönliche Anzeige wie beim Arbeitsvorrat.
create table if not exists core.neuigkeiten_gelesen (
  user_id    uuid not null references core.users(id) on delete cascade,
  schluessel text not null,
  gelesen_am timestamptz not null default now(),
  primary key (user_id, schluessel)
);
comment on table core.neuigkeiten_gelesen is 'Was ist neu: je Benutzer gelesene Neuigkeiten';
