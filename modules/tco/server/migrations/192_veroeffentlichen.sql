-- Veröffentlichen (Issue 697, docs/tco/veroeffentlichen.md): Beiträge einmal im Portal schreiben, Bildrechte prüfen, im
-- Vier-Augen-Prinzip freigeben und auf der Homepage (WordPress) veröffentlichen – Facebook und Instagram folgen (#698, #699).
--
-- Ablauf: ENTWURF → ZUR_FREIGABE → (freigeben) GEPLANT bzw. VEROEFFENTLICHT; zurückgeben → ENTWURF (mit Kommentar).
-- Wer den Beitrag verfasst oder zuletzt bearbeitet hat, gibt ihn nicht selbst frei (Pflicht, keine Einstellung).
-- Je Kanal ein Eintrag mit Status, Nummer und Link des Beitrags dort – so lässt er sich später ändern oder zurücknehmen.

create table if not exists tco.pub_cfg (
  id            int primary key default 1 check (id = 1),
  -- Homepage: neue Beiträge als Entwurf in WordPress anlegen (sicherer Start) oder gleich veröffentlichen
  wp_status     text not null default 'draft' check (wp_status in ('draft', 'publish')),
  -- Kategorie in WordPress, wenn der Beitrag keine eigene hat (Nummer der Kategorie, leer = keine)
  wp_kategorie  int,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
insert into tco.pub_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.pub_cfg', 'PUB_CFG', 'id', '', 'geaendert_am,geaendert_von');

create table if not exists tco.pub_beitraege (
  id               serial primary key,
  titel            text not null default '',
  text             text not null default '',                 -- Editor-Format wie Rundschreiben/Vorstand (vorstand/format.ts)
  link             text,                                      -- optional: Anmeldung, Formular, mehr Infos
  herkunft         text not null default 'FREI' check (herkunft in ('FREI', 'TERMIN', 'SPIELBERICHT')),
  herkunft_id      int,
  status           text not null default 'ENTWURF' check (status in ('ENTWURF', 'ZUR_FREIGABE', 'GEPLANT', 'VEROEFFENTLICHT')),
  geplant_am       timestamptz,                               -- gewünschter Zeitpunkt; leer = sofort nach der Freigabe
  rueckgabe_text   text,
  rueckgabe_am     timestamptz,
  rueckgabe_von    text,
  eingereicht_am   timestamptz,
  eingereicht_von  text,
  freigegeben_am   timestamptz,
  freigegeben_von  text,
  freigegeben_user uuid,
  veroeffentlicht_am timestamptz,
  erstellt_am      timestamptz not null default now(),
  erstellt_von     text,
  erstellt_user    uuid,                                      -- Vier-Augen-Prinzip: verfasst von
  geaendert_am     timestamptz not null default now(),
  geaendert_von    text,
  geaendert_user   uuid                                       -- Vier-Augen-Prinzip: zuletzt inhaltlich bearbeitet von
);
create index if not exists pub_beitraege_status_idx on tco.pub_beitraege (status, geplant_am);
select core.enable_audit('tco.pub_beitraege', 'PUB_BEITRAG', 'id', '', 'geaendert_am');

-- Bilder (im Browser verkleinert, als JPEG ohne Kamera- und Ortsdaten); Reihenfolge = pos, das erste ist das Beitragsbild
create table if not exists tco.pub_bilder (
  id          serial primary key,
  beitrag_id  int  not null references tco.pub_beitraege (id) on delete cascade,
  pos         int  not null default 0,
  dateiname   text not null,
  mime        text not null check (mime in ('image/jpeg', 'image/png')),
  groesse     int  not null,
  inhalt      bytea not null,
  -- Bildrechte: null = noch nicht beantwortet, false = keine Personen erkennbar, true = Personen erkennbar
  personen    boolean,
  -- erkennbare Personen ohne Mitgliedschaft (Gäste): Einwilligung liegt dem Verfasser vor
  extern_ok   boolean not null default false,
  erstellt_am timestamptz not null default now()
);
create index if not exists pub_bilder_beitrag_idx on tco.pub_bilder (beitrag_id, pos);
select core.enable_audit('tco.pub_bilder', 'PUB_BEITRAG', 'beitrag_id', '', 'inhalt,erstellt_am');

-- markierte Mitglieder je Bild (Einwilligung „Verwendung Bild/Name“ aus dem Mitgliedsstamm, checkbox2)
create table if not exists tco.pub_bild_personen (
  bild_id int  not null references tco.pub_bilder (id) on delete cascade,
  adrnr   text not null,
  primary key (bild_id, adrnr)
);
select core.enable_audit('tco.pub_bild_personen', 'PUB_BEITRAG', 'bild_id,adrnr');

create table if not exists tco.pub_kanaele (
  beitrag_id        int  not null references tco.pub_beitraege (id) on delete cascade,
  kanal             text not null check (kanal in ('WORDPRESS', 'FACEBOOK', 'INSTAGRAM')),
  aktiv             boolean not null default true,
  text              text,                                     -- eigene Textfassung (Facebook, Instagram); leer = Haupttext
  kategorie         int,                                      -- WordPress-Kategorie (leer = Vorgabe aus pub_cfg)
  status            text not null default 'OFFEN' check (status in ('OFFEN', 'OK', 'FEHLER', 'ZURUECKGENOMMEN')),
  extern_id         text,                                     -- Nummer des Beitrags im Kanal (für Ändern und Zurücknehmen)
  extern_link       text,
  extern_status     text,                                     -- z. B. draft/publish bei WordPress
  medien            jsonb not null default '{}'::jsonb,       -- {"<bild_id>": {"id": 12, "url": "…"}} – schon hochgeladene Bilder
  fehler            text,
  veroeffentlicht_am timestamptz,
  geaendert_am      timestamptz not null default now(),
  primary key (beitrag_id, kanal)
);
select core.enable_audit('tco.pub_kanaele', 'PUB_BEITRAG', 'beitrag_id,kanal', '', 'geaendert_am,medien');

-- Rechte: Vorstand (wer die Vorstandssitzungen sieht) schreibt und gibt frei; neue Rolle Pressewart schreibt
insert into core.role_permissions (role_id, permission)
select distinct role_id, p.recht
  from core.role_permissions, (values ('tco.veroeffentlichen:display'), ('tco.veroeffentlichen:edit'), ('tco.veroeffentlichen:freigeben')) p (recht)
 where permission = 'tco.vorstand:display'
on conflict do nothing;
insert into core.roles (id, name, description, system)
values ('PRESSEWART', 'Pressewart',
        'Pressewart: Beiträge für Homepage und Social Media schreiben und zur Freigabe einreichen (App Veröffentlichen). Freigeben darf nur, wer den Beitrag nicht selbst geschrieben hat.', false)
on conflict (id) do nothing;
insert into core.role_permissions (role_id, permission)
values ('PRESSEWART', 'tco.veroeffentlichen:display'), ('PRESSEWART', 'tco.veroeffentlichen:edit')
on conflict do nothing;
