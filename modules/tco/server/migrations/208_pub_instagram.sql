-- Veröffentlichen, Kanal Instagram (Issue 699): Instagram holt die Bilder eines Beitrags selbst über eine öffentliche Adresse
-- des Portals. Dafür liegen hier die für Instagram zugeschnittenen JPEG-Fassungen unter einem nicht erratbaren Schlüssel –
-- nur für freigegebene Beiträge, nur bis zur Übertragung (danach gelöscht), spätestens nach 7 Tagen nicht mehr abrufbar.
-- Der Zugang selbst ist der der Facebook-Seite (core.verbindungen tco.facebook, Einstellung „instagram“ optional).

create table if not exists tco.pub_ig_bilder (
  schluessel  text primary key check (schluessel ~ '^[0-9a-f]{48}$'),
  beitrag_id  int  not null references tco.pub_beitraege (id) on delete cascade,
  bild_id     int  not null references tco.pub_bilder (id) on delete cascade,
  inhalt      bytea not null,
  gueltig_bis timestamptz not null default now() + interval '7 days',
  erstellt_am timestamptz not null default now()
);
create index if not exists pub_ig_bilder_beitrag_idx on tco.pub_ig_bilder (beitrag_id);
