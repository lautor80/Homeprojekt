-- Spielbericht an den Gegner: nach Spielende E-Mail-Adresse des Gegners (meist der Gast auf unserer Anlage) eintragen;
-- beim Einreichen geht der Bericht als PDF dorthin. Eigene Spalten statt im Berichtsinhalt, damit das Eintragen die
-- Freigaben nicht zurücksetzt. Die letzte Adresse je Gegnermannschaft wird beim nächsten Spiel vorgeschlagen.
alter table tco.sb_berichte
  add column if not exists gegner_email   text,
  add column if not exists versand_am     timestamptz,
  add column if not exists versand_an     text,
  add column if not exists versand_von    text,
  add column if not exists versand_fehler text;

create table if not exists tco.sb_gegner_kontakte (
  team       text primary key,          -- Mannschaftsname wie im Spielplan, z. B. „TV Scheidt , Abt. Tennis 1“
  email      text not null,
  updated_at timestamptz not null default now()
);
create trigger sb_gegner_kontakte_touch before update on tco.sb_gegner_kontakte for each row execute function core.touch_updated_at();
select core.enable_audit('tco.sb_gegner_kontakte', 'SPIELBERICHT', 'team', '', 'updated_at');
