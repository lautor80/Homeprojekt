-- Einmalige Korrektur (Torsten, 30.12.2026): In der SumUp-Auszahlung 0000036762 stand der Ausgleich der schon am 27.12. gebuchten
-- Vorkasse (18,00 €) auf dem Erlöskonto 8003 statt auf dem Geldtransit 1360 – als Verrechnungskonto war 8003 eingestellt. Die
-- Hallenmiete war dadurch doppelt gebucht. Greift nur auf genau diese Zeile, sonst passiert nichts.
do $$
begin
  if exists (select 1 from tco.fibuchungen where internenr = '0000036762' and konto = '8003' and posnr = 1 and haben = 18
                and text = 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)' and coalesce(trim(rgnr_txt), '') = '' and storno_zu is null)
     and not exists (select 1 from tco.fibuchungen where storno_zu = '0000036762')
     and not exists (select 1 from tco.fibuchungen where internenr = '0000036762' and konto = '1360') then
    perform set_config('app.fi_kontierung', '0000036762', true);
    insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, erfasst_von, erfasst_am)
      select internenr, '1360', 0, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, erfasst_von, erfasst_am
        from tco.fibuchungen where internenr = '0000036762' and konto = '8003' and posnr = 1;
    delete from tco.fibuchungen where internenr = '0000036762' and konto = '8003' and posnr = 1;
    perform set_config('app.fi_kontierung', '', true);
  end if;
end $$;
