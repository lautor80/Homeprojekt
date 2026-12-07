# Auftrag: Dokumente bei langsamer Verarbeitung

Braucht Paperless für eine Datei zum Auftrag länger (große Fotos, OCR), wartet das Portal erst bis zu **60 s** und danach **im Hintergrund bis zu 15 Minuten** weiter: Feld **„Auftrag“**, Notiz, Berechtigungen und die Zuordnung im Portal werden dann automatisch nachgetragen (Meldung „… verarbeitet es noch …“; Liste kurz darauf aktualisieren). Vorher blieb das Dokument nach 30 s ohne Feld „Auftrag“ und ohne Zuordnung in Paperless. Allgemein: `kontextAblegen(…, { nachlauf })` in `paperless-mapping.ts`.
