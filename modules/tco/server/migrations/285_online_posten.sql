-- Online-Zahlungen als einzelne Posten auf dem Verrechnungskonto (Torsten, 30.12.2026): Jede Zahlung über SumUp oder PayPal steht je
-- Rechnung einmal als Einbuchung (ZAHLUNG) und einmal als Ausgleich (AUSZAHLUNG) auf dem Verrechnungskonto (1360). ERSTATTUNG ist die
-- Rücknahme des Erlöses, die mit der Auszahlung ausgeglichen wird. Die Zuordnung steht an der Zeile, nicht im Betrag.
alter table tco.fibuchungen add column if not exists oz_id bigint references tco.oz_zahlungen (id) on delete set null;
alter table tco.fibuchungen add column if not exists oz_art text check (oz_art in ('ZAHLUNG', 'AUSZAHLUNG', 'ERSTATTUNG'));
create index if not exists fibuchungen_oz on tco.fibuchungen (oz_id) where oz_id is not null;

-- bisherige Buchungen auf dem Verrechnungskonto kennzeichnen (auch stornierte; nie eine Auszahlung)
update tco.fibuchungen b set oz_id = z.id, oz_art = 'ZAHLUNG'
  from tco.oz_zahlungen z
 where b.internenr = z.internenr and b.posnr = 0 and b.soll = z.betrag and b.konto !~ '^8' and b.oz_id is null and b.storno_zu is null
   and not exists (select 1 from tco.su_auszahlungen a where a.internenr = b.internenr)
   and not exists (select 1 from tco.oz_vormerkung v where v.internenr = b.internenr);

-- Der Weg über das Verrechnungskonto gilt immer: Die Wahl „sofort“ oder „erst mit der Auszahlung“ entfällt, Vorgabe ist 1360.
alter table tco.oz_cfg drop column if exists sumup_buchung;
update tco.oz_cfg set konto_sumup = '1360'
 where id = 1 and coalesce(trim(konto_sumup), '') in ('', '8003') and exists (select 1 from tco.fikonten where konto = '1360');
update tco.oz_cfg set konto_paypal = '1360'
 where id = 1 and coalesce(trim(konto_paypal), '') in ('', '8003') and exists (select 1 from tco.fikonten where konto = '1360');

-- Änderungsschutz wie in Migration 279, dazu eine zweite enge Ausnahme für die Umstellung der bisherigen Auszahlungen
-- (fi/online-umstellung.ts setzt app.fi_online_ausgleich auf die interne Nummer): Nur in einer Buchung, die mit einer SumUp-Auszahlung
-- verknüpft ist, dürfen die Ausgleichszeile auf dem Verrechnungskonto und die Erlöszeilen „TCO-OZ-…“ entfallen; an der Zeile
-- der Bank ändert sich höchstens der Verweis auf das Gegenkonto. Änderungsbeleg und Periodenschutz bleiben an.
create or replace function tco.fibuchungen_schutz() returns trigger
language plpgsql as $$
declare
  geld boolean;
begin
  if coalesce(current_setting('app.action', true), '') = 'SAP_IMPORT' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if coalesce(current_setting('app.fi_kontierung', true), '') = old.internenr and old.storno_zu is null then
    geld := exists (select 1 from tco.fikonten k where k.konto = old.konto and k.kennzahl in ('BA', 'BK'));
    if tg_op = 'DELETE' then
      if not geld and coalesce(trim(old.rgnr_txt), '') = '' then return old; end if;
    elsif (new.internenr, new.konto, new.posnr, new.jahr, new.monat, new.datum, new.belnr, new.storno_zu, new.erfasst_am, new.erfasst_von)
          is not distinct from
          (old.internenr, old.konto, old.posnr, old.jahr, old.monat, old.datum, old.belnr, old.storno_zu, old.erfasst_am, old.erfasst_von)
      and ((not geld and coalesce(trim(old.rgnr_txt), '') = '')
           or (new.text, new.betrag, new.soll, new.haben) is not distinct from (old.text, old.betrag, old.soll, old.haben)) then
      return new;
    end if;
  end if;
  if coalesce(current_setting('app.fi_online_ausgleich', true), '') = old.internenr and old.storno_zu is null and old.oz_id is null
     and exists (select 1 from tco.su_auszahlungen a where a.internenr = old.internenr) then
    if tg_op = 'DELETE' then
      if old.text like 'SumUp Online-Zahlungen (Ausgleich%' or old.text ~ '^TCO-OZ-[0-9]{6}'
         or (old.haben > 0 and old.konto in (select unnest(array['1360', trim(c.konto_sumup)]) from tco.oz_cfg c where c.id = 1)) then
        return old;
      end if;
    elsif (new.internenr, new.konto, new.posnr, new.jahr, new.monat, new.datum, new.text, new.betrag, new.belnr, new.soll, new.haben, new.storno_zu, new.erfasst_am, new.erfasst_von)
          is not distinct from
          (old.internenr, old.konto, old.posnr, old.jahr, old.monat, old.datum, old.text, old.betrag, old.belnr, old.soll, old.haben, old.storno_zu, old.erfasst_am, old.erfasst_von) then
      return new;
    end if;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'FI-Belege können nicht gelöscht werden – bitte stornieren (Beleg %).', old.internenr
      using errcode = 'P0001';
  end if;
  if (new.internenr, new.konto, new.posnr, new.jahr, new.monat, new.datum, new.text, new.betrag, new.belnr,
      new.gkonto, new.soll, new.haben, new.storno_zu, new.erfasst_am, new.erfasst_von)
     is distinct from
     (old.internenr, old.konto, old.posnr, old.jahr, old.monat, old.datum, old.text, old.betrag, old.belnr,
      old.gkonto, old.soll, old.haben, old.storno_zu, old.erfasst_am, old.erfasst_von) then
    raise exception 'FI-Belege können nicht geändert werden – bitte stornieren und neu buchen (Beleg %).', old.internenr
      using errcode = 'P0001';
  end if;
  return new;
end $$;
