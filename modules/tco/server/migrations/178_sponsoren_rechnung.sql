-- Sponsoren: Abrechnung mit Rechnung (Issue 645)
--  - Abrechnungsplan je Vertrag: jährlich fester Betrag (wie bisher), jährlich mit Betrag je Jahr (variabel) oder
--    einmalig der Gesamtbetrag im ersten Jahr. Die abweichenden Beträge je Jahr stehen in tco.spo_jahresbetraege.
--  - Abwicklung je Vertrag: RECHNUNG (Sponsoring mit Gegenleistung, Rechnung aus dem Portal) oder SPENDE (keine Rechnung,
--    die Zahlung kommt auf ein Spendenkonto und wird über die Zuwendungsbestätigungen bestätigt).
--  - Rechnungen entstehen als Hallenrechnung (normaler Nummernkreis JJJJ_nnn) mit dem Produkt „Sponsoring“ als manuelle
--    Position; Rechnungsempfänger ist ein Kunde, der aus den Daten des Sponsors angelegt wird (spo_sponsoren.kunde_zuid).
--  - Die Abrechnung je Vertrag und Jahr merkt sich die Rechnung, die Position den Vertrag; Stand „abgerechnet/bezahlt“ kommt dann aus der Rechnung.

alter table tco.spo_vertraege
  add column if not exists abrechnungsart text not null default 'JAEHRLICH',
  add column if not exists abwicklung text not null default 'RECHNUNG';
alter table tco.spo_vertraege drop constraint if exists spo_vertraege_abrechnungsart_check;
alter table tco.spo_vertraege add constraint spo_vertraege_abrechnungsart_check check (abrechnungsart in ('JAEHRLICH', 'VARIABEL', 'EINMALIG'));
alter table tco.spo_vertraege drop constraint if exists spo_vertraege_abwicklung_check;
alter table tco.spo_vertraege add constraint spo_vertraege_abwicklung_check check (abwicklung in ('RECHNUNG', 'SPENDE'));

create table if not exists tco.spo_jahresbetraege (
  vertrag_id bigint not null references tco.spo_vertraege (id) on delete cascade,
  jahr       integer not null check (jahr between 2000 and 2200),
  betrag     numeric(10,2) not null check (betrag >= 0),
  primary key (vertrag_id, jahr)
);
select core.enable_audit('tco.spo_jahresbetraege', 'SPO_JAHRESBETRAG', 'vertrag_id,jahr');

alter table tco.spo_sponsoren add column if not exists kunde_zuid text;

-- Verbindung Rechnung ↔ Vertrag: die Rechnung in der Abrechnung des Jahres, der Vertrag an der Position
-- (Positionen werden beim Löschen neu nummeriert – deshalb nicht über die Positionsnummer)
alter table tco.spo_abrechnung add column if not exists rgnr_txt text;
create index if not exists spo_abrechnung_rg on tco.spo_abrechnung (rgnr_txt) where rgnr_txt is not null;
alter table tco.rgpos add column if not exists spo_vertrag_id bigint;

-- Einstellung: Produkt der Rechnungsposition
create table if not exists tco.spo_cfg (
  id       integer primary key default 1 check (id = 1),
  prod_key text
);
insert into tco.spo_cfg (id) values (1) on conflict do nothing;

-- Produkt „Sponsoring“ mit dem nächsten freien Schlüssel ab 400 (Sonstige Produkte: Preis und Konto je Position möglich).
-- Erlöskonto: Sponsoring mit Gegenleistung ist Leistungsaustausch, keine Spende (Entscheidung 2026-12-11) – also NICHT das
-- Spendenkonto 8010. Vorbelegt wird ein Konto aus dem Kontenstamm, dessen Name nach Sponsoring/Werbung klingt; sonst bleibt
-- es leer und muss unter Produkte und Preise eingetragen werden (vorher erstellt die App keine Rechnung).
do $$
declare k text;
begin
  if (select prod_key from tco.spo_cfg where id = 1) is null then
    select lpad((coalesce(max(prod_key::int), 399) + 1)::text, 3, '0') into k
      from tco.produkte where prod_key ~ '^[0-9]{3}$' and prod_key::int between 400 and 999;
    insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge, erloeskonto)
    values (k, date '2000-01-01', '9999-12-31', 'Sponsoring', null, null, '1',
            (select konto from tco.fikonten where name ~* '(sponsor|werbung|werbe)'
              and konto not in (select trim(x) from tco.zuw_cfg, unnest(string_to_array(spendenkonten, ',')) x)
              order by konto limit 1));
    update tco.spo_cfg set prod_key = k where id = 1;
  end if;
end $$;

-- Recht: Rechnungen aus den Sponsorenverträgen erstellen – wer in FI bucht (Kassenwart) oder Hallenrechnungen bearbeitet
insert into core.role_permissions (role_id, permission)
select distinct rp.role_id, 'tco.sponsoren:abrechnen' from core.role_permissions rp
 where rp.permission in ('tco.fi:buchen', 'tco.halle:edit')
on conflict do nothing;
