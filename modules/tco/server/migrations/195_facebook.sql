-- Veröffentlichen, Kanal Facebook (Issue 698): Ergebnis der täglichen Prüfung des Seiten-Tokens.
-- Der Zugang selbst (Token, Kennung der Seite) steht in core.verbindungen (tco.facebook); Beiträge je Kanal in tco.pub_kanaele.

alter table tco.pub_cfg
  add column if not exists fb_fehler      text,          -- Meldung der letzten Prüfung, leer = in Ordnung
  add column if not exists fb_geprueft_am timestamptz,
  add column if not exists fb_token_stand text;          -- Kurzzeichen des geprüften Tokens: nach dem Erneuern gilt die alte Meldung nicht mehr
select core.enable_audit('tco.pub_cfg', 'PUB_CFG', 'id', '', 'geaendert_am,geaendert_von,fb_fehler,fb_geprueft_am,fb_token_stand');
