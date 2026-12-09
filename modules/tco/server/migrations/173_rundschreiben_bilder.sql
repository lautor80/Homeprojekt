-- Rundschreiben mit Bildern im Text (09.12.2026): Ein Bild-Anhang, der im Text steht ({Bild:<id>}), geht nicht als Anhang mit,
-- sondern erscheint in der HTML-Mail an seiner Stelle. Der Mailclient des Empfängers lädt es ohne Anmeldung über einen
-- nicht erratbaren Schlüssel (GET /api/m/tco/rundschreiben/bild/<schluessel>) – nur Bilder, nie PDF-Anhänge.
alter table tco.rundschreiben_anhaenge add column if not exists schluessel text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists rundschreiben_anhaenge_schluessel_uq on tco.rundschreiben_anhaenge (schluessel);
