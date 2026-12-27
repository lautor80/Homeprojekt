-- LSVS-Bestandsmeldung: Bestätigung des LSVS (und weitere Dokumente oder Links) am Lauf.
-- Wie die Anlagen der Vorstands-App und der Checklisten (Migrationen 180, 187, 191): die Datei liegt in Paperless, das Portal
-- speichert nur die Verknüpfung (paperless_id). inhalt hält die Datei nur vorübergehend, bis Paperless sie angenommen hat.
-- Der gemeinsame Ablagelauf (vorstand/anlagen-ablage.ts) liest in allen Anlagentabellen auch immich_id und art.
create table if not exists tco.lsvs_anlagen (
  id             serial primary key,
  lauf_id        int  not null references tco.lsvs_laeufe (id) on delete cascade,
  dateiname      text not null,
  mime           text not null,
  groesse        int  not null,
  inhalt         bytea,
  url            text,
  paperless_id   int,
  immich_id      text,
  art            text,
  ablage_fehler  text,
  ablage_versuch int  not null default 0,
  ablage_am      timestamptz,
  erstellt_am    timestamptz not null default now(),
  erstellt_von   text,
  constraint lsvs_anlagen_datei_oder_link check ((url is null) <> (inhalt is null and paperless_id is null and immich_id is null)),
  constraint lsvs_anlagen_url_chk check (url is null or url ~* '^https?://')
);
create index if not exists lsvs_anlagen_idx on tco.lsvs_anlagen (lauf_id, id);
create index if not exists lsvs_anlagen_ablage_offen_idx on tco.lsvs_anlagen (id) where paperless_id is null and inhalt is not null;
select core.enable_audit('tco.lsvs_anlagen', 'LSVS_LAUF', 'lauf_id,id', 'inhalt', 'ablage_fehler,ablage_versuch,ablage_am');
