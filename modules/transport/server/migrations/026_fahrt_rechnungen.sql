-- Mehrere Fahrten in einem Auftrag: Rechnung des Unternehmers je Fahrt abhaken (Zeile vorhanden = Rechnung ist da).
-- Eigene Tabelle statt Spalten, weil Fahrt 1 im Auftrag steht und die weiteren Fahrten in transport.fahrten.
create table transport.fahrt_rechnungen (
  auftragsnr      text not null references transport.auftraege(auftragsnr) on delete cascade,
  pos             smallint not null check (pos >= 1),    -- Fahrt: 1 = Felder des Auftrags, ab 2 = transport.fahrten
  eingegangen_am  date not null default current_date,
  dokument        bigint,                                -- transport.eing_dokumente.id bei Ablage aus dem Posteingang; leer = von Hand abgehakt
  primary key (auftragsnr, pos)
);
select core.enable_audit('transport.fahrt_rechnungen', 'AUFTRAG', 'auftragsnr');
