-- FI-Belege: Kontierung (Gegenzeilen) einer gebuchten Buchung ändern (Torsten, 27.12.2026, Anlass Beleg 0000035228).
-- Der Änderungsschutz bekommt eine enge Ausnahme: fi/kontierung.ts setzt app.fi_kontierung für die Dauer der Transaktion auf die
-- interne Nummer der einen Buchung. Nur deren Gegenzeilen (kein Geldkonto, keine Hallenrechnung) dürfen dann geändert oder gelöscht
-- werden; an der Zeile des Geldkontos nur der Verweis auf das Gegenkonto. Änderungsbeleg und Periodenschutz bleiben an.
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
