# Dialoge auf dem Handy

**Stand:** 08.12.2026

Bis 600 px Breite füllt jeder Dialog den Bildschirm (Fiori-Verhalten auf dem Telefon) – zentral in `web/src/styles.css`,
Abschnitt „Dialoge auf dem Handy“, für alle Dialoge des Portals. Vorher schwebten sie mit schmalem Rand, Felder und Knöpfe
wurden eng.

- Die Breite am Rechner gibt die App weiter vor (`style={{ width: 'min(…rem, 96vw)' }}`); auf dem Handy gilt sie nicht.
- `stretch={klein()}` ist dafür nicht mehr nötig.
- Kurze Rückfragen bleiben ein Fenster: Klasse `portal-dialog--klein` (setzt `ConfirmDialog` selbst).
- Browser-Test: `e2e/tests/dialoge.spec.ts` (360 px Vollbild, 1440 px Fenster).
