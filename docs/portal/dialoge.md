# Dialoge: Breiten am Rechner, Vollbild auf dem Handy

**Stand:** 02.01.2027

## Breiten am Rechner

Jeder Dialog nimmt eine von fünf Größen aus `DIALOG_BREITE` (`web/src/geraet.ts`, in Modulen `@core/geraet`):

| Größe | Breite | wofür |
|---|---|---|
| `S` | 34 rem | kurze Eingaben, ein bis drei Felder |
| `M` | 40 rem | übliches Formular |
| `L` | 52 rem | Formular mit zwei Spalten oder kleiner Tabelle |
| `XL` | 64 rem | Tabelle oder Vorschau |
| `XXL` | 84 rem | breite Tabellen (Bankimport, Belege, PDF) |

```tsx
<Dialog open headerText="…" style={{ width: DIALOG_BREITE.M }}>
```

Vorher hatte jede App eigene Werte (rund 60 verschiedene, z. B. `min(36rem, 96vw)`, `min(760px, 95vw)`, `92vw`). Beim
Umstellen kam jeder Wert auf die nächstgrößere Stufe (bis 34 → S, bis 40 → M, bis 52 → L), breite Dialoge auf die nächste
(bis 74 → XL, darüber und reine `vw`-Angaben → XXL). Der Prüftest `server/test/dialog_breiten.test.ts` lässt keine eigenen Breiten an `<Dialog>` mehr zu.

## Vollbild auf dem Handy

Bis 600 px Breite füllt jeder Dialog den Bildschirm (Fiori-Verhalten auf dem Telefon) – zentral in `web/src/styles.css`,
Abschnitt „Dialoge auf dem Handy“, für alle Dialoge des Portals. Vorher schwebten sie mit schmalem Rand, Felder und Knöpfe
wurden eng.

- Die Breite am Rechner (`DIALOG_BREITE`) gilt auf dem Handy nicht.
- `stretch={klein()}` ist dafür nicht mehr nötig.
- Kurze Rückfragen bleiben ein Fenster: Klasse `portal-dialog--klein` (setzt `ConfirmDialog` selbst).
- Browser-Test: `e2e/tests/dialoge.spec.ts` (360 px Vollbild, 1440 px Fenster und Breite M).

## Auswahllisten auf dem Handy

UI5 öffnet ComboBox, MultiComboBox und Eingaben mit Vorschlägen am Handy als eigenes Vollbild mit Suchfeld. `web/src/auswahlHandy.ts`
sorgt zentral dafür, dass es passt – in den Apps ist nichts zu tun:

- **Schrift im Suchfeld 16 px** (auch in Datums-, Zeit- und Zahlenfeldern): Unter 16 px vergrößert das iPhone die Seite, Titel, linker Rand
  und Knöpfe lagen außerhalb des Bilds.
- **OK und Abbrechen über der Tastatur:** Das Vollbild richtet sich nach dem sichtbaren Ausschnitt (`visualViewport`).
- **Abbrechen verwirft wirklich** (am Rechner Esc): UI5 setzt den alten Wert nur im Feld zurück und meldet das nicht. Apps mit `onInput`
  sicherten deshalb das Getippte. Jetzt folgt ein `input` mit dem alten Wert.
- Steht am Label `for` mit der Id des Felds, trägt die Liste den Feldnamen als Titel, sonst einen allgemeinen Text.
- Browser-Test: `e2e/tests/auswahl-handy.spec.ts`. Die Vergrößerung selbst macht nur ein echtes iPhone, der Test prüft die Schriftgröße.

## Fotos und PDFs in der installierten App

Liegt das Portal als App auf dem Home-Bildschirm, hat ein neues Fenster dort weder Zurück noch Schließen. Wer ein Foto öffnete,
musste die App beenden (25.12.2026, Torsten). Deshalb zeigt das Portal seine Dateien dort selbst, mit **Schließen**,
**Herunterladen** und, wo das Gerät es kann, **Teilen** (dort steht auch Drucken).

![Foto in der installierten App mit Herunterladen und Schließen (Testdaten)](bilder/datei-ansicht-handy.png)

- `dateiAnsehen(url, titel)` (`web/src/dateiAnsicht.ts`, in Modulen `@core/dateiAnsicht`) öffnet Foto, PDF, Text oder gespeicherte Mail im
  Dialog, am Rechner wie am Handy. Für neue Stellen bitte diesen Weg nehmen statt `window.open`. Für PDFs mit eigenen Knöpfen bleibt `PdfDialog`.
- Bestehende Links mit `target="_blank"` und `window.open` auf `/api/…` oder `blob:` lenkt `neueFensterAbfangen` in der installierten App
  von selbst in diese Ansicht. Im Browser öffnen sie wie bisher einen neuen Tab.
- Fremde Seiten (Google Maps, Paperless, Fanshop) öffnen weiter außerhalb; das iPhone zeigt dort selbst „Fertig“.
- Eigene Druckseiten (QR-Code, Notfallblatt) laufen über `druckFenster`: in der App ein unsichtbarer Rahmen statt eines Fensters.
- Tests: `server/test/datei_ansicht.test.ts`, `e2e/tests/datei-ansicht.spec.ts`.
