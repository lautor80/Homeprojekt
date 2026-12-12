# PDF-Vorschau auf Handy und Tablet

**Stand:** 12.12.2026

Alle PDF-Vorschauen im Portal laufen über eine gemeinsame Anzeige (`web/src/components/PdfAnzeige.tsx`):

- **Am Rechner** zeigt der Browser das PDF wie bisher selbst im Rahmen – mit Suchen, Drucken und Zoom des Browsers.
- **Auf Handy und Tablet** zeichnet das Portal die Seiten mit pdf.js selbst untereinander, in der Breite des Bereichs. Chrome
  auf Android kann eingebettete PDFs nicht anzeigen (nur Dateiname und „Öffnen“), Safari auf iPhone/iPad zeigt nur die erste
  Seite. Oben gibt es Verkleinern, Vergrößern und „Im Gerät öffnen“ (Betrachter des Geräts).

Erkannt wird das Gerät am Browser: `navigator.pdfViewerEnabled === false` oder reine Touch-Bedienung ohne Maus.
pdf.js wird erst geladen, wenn eine Vorschau auf einem solchen Gerät aufgeht; Seiten werden erst gezeichnet, wenn sie in Sicht
kommen.

Betroffene Stellen: PDF-Dialog (Drucken/Teilen/Herunterladen), FI-Belege (Belege zu Buchung, Belege zuordnen),
Überweisungen, Kündigungsbestätigung, Transport (PDF-Dialog, Dokument-Popup, Beleg-Ansicht).

Die Content-Security-Policy erlaubt dafür `connect-src blob:` – pdf.js liest die schon geladene Datei aus der Blob-Adresse
(ebenso „Teilen“ im PDF-Dialog).
