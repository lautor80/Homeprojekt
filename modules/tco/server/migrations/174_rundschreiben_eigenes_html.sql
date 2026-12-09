-- Rundschreiben mit eigenem HTML (09.12.2026): Statt des Editors kann ein fertiges HTML (z. B. aus einem Newsletter-Tool)
-- hochgeladen werden; es ist dann die ganze E-Mail, nur die Platzhalter {Anrede} usw. werden je Empfänger ersetzt.
-- null = Editor-Text im Vereinslayout. Gespeichert wird das bereinigte HTML (ohne Skripte, Formulare, eingebettete Inhalte).
alter table tco.rundschreiben add column if not exists html text;
-- im Änderungsbeleg nur „geändert“, nicht das ganze HTML
select core.enable_audit('tco.rundschreiben', 'RUNDSCHREIBEN', 'id', 'html', 'geaendert_am,geaendert_von,fertig_am,paperless_am');
