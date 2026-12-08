# Dialoge: Breiten am Rechner, Vollbild auf dem Handy

**Stand:** 08.12.2026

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
