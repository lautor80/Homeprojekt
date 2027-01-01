-- Kontoauszug als Beleg (Torsten, 01.01.2027, docs/tco/kontoauszuege.md): „Abschluss …“ wird im Auszug selbst abgerechnet, zur
-- „Teilzahlung Darlehen“ gibt es keine anderen Unterlagen. Neue Buchungen belegt fi/auszug.ts, hier die vorhandenen.
update tco.bank_auszug_zeile set gebuehr = true where not gebuehr and art ~* '^\s*Abschluss\M';

-- Nur Buchungen, die an einem abgelegten Auszug hängen und noch keinen Beleg haben; „Kein Beleg nötig“ bleibt, wie es ist.
-- Eine Rate steht auf zwei Auszügen: Es gilt der des Kontos, von dem das Geld abgeht.
insert into tco.fipapermap (internenr, konto, doknr)
select distinct on (v.internenr) v.internenr, '', a.doc_id::text
  from tco.bank_auszug_buchung v
  join tco.bank_auszug_zeile z on z.auszug_id = v.auszug_id and z.pos = v.pos
  join tco.bank_auszug a on a.id = v.auszug_id and a.doc_id is not null
 where (z.gebuehr or z.art ~* '^\s*Darlehen\M' or z.art ~* 'Teilzahlung\s+Darlehen' or z.text ~* '^\s*Abschluss\M|Teilzahlung\s+Darlehen'
        or exists (select 1 from tco.fibuchungen b where b.internenr = v.internenr and b.posnr = 0 and b.text ~* '^\s*Abschluss\M|Teilzahlung\s+Darlehen'))
   and not exists (select 1 from tco.fipapermap m where m.internenr = v.internenr)
   and not exists (select 1 from tco.fi_kein_beleg n where n.internenr = v.internenr)
   and not exists (select 1 from tco.fibuchungen s where s.storno_zu = v.internenr or (s.internenr = v.internenr and s.storno_zu is not null))
 order by v.internenr, z.betrag, a.id
on conflict do nothing;
