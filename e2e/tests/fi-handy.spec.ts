import { test, expect } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * FI-Belege auf dem Handy (Benutzer, 21.12.2026: „FI-Belege passen überhaupt nicht in die mobile Ansicht“): Statt der nach Tagen
 * gruppierten Tabelle, die nur mit seitlichem Rollen lesbar war, erscheinen Karten je Buchung unter einer Tageszeile mit Saldo.
 * Die Buchungen kommen aus einer nachgestellten Antwort des Servers – die Testdatenbank ist leer.
 */
test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

const zeile = (nr: string, datum: string, text: string, betrag: number) => ({
  key: nr, internenr: nr, konto: '1200', posnr: 0, datum, text, betrag, gkonto: '8100', gkontoName: 'Mitgliedsbeiträge', kontoName: 'Bank',
  belnr: nr.slice(-3), rgnr_txt: null, split: null, anhaenge: 0, notizen: 0, letzteNotiz: null, storniert: null, stornoZu: null, sammel: 0,
  rechnungMoeglich: false, rechnungen: [], rechnungFrei: false, gegen: 1, projekt: null,
});

test('FI-Belege: Handy zeigt Karten je Tag statt der breiten Tabelle', async ({ page }) => {
  await alsAdminAnmelden(page);
  await page.route('**/api/m/tco/fi/buchungen*', (route) => route.fulfill({
    json: {
      zeilen: [zeile('202600001', '2026-12-17', 'Mitgliedsbeitrag Anna Becker', 85), zeile('202600002', '2026-12-17', 'Stromabschlag Clubhaus Dezember', -96.4),
        zeile('202600003', '2026-12-15', 'Hallenabo Wintersaison Familie Schmitt', 320)],
      salden: { art: 'bestand', jahresanfang: 1000, quelle: 'Vortrag', tag: { '2026-12-17': 1308.6, '2026-12-15': 1320 }, aktuell: 1308.6, aktuellDatum: '2026-12-17' },
      rechnungen: [], rgStand: {},
    },
  }));
  await page.goto('/tco/fi');
  await seiteFertig(page);
  await expect(page.locator('.fi-karte')).toHaveCount(3, { timeout: 15_000 });
  await expect(page.locator('.fi-tag')).toHaveCount(2);
  await expect(page.locator('.fi-tag__kopf').first()).toContainText('17.12.2026');
  await expect(page.locator('.fi-tag__kopf').first()).toContainText('Saldo');
  await expect(page.locator('.fi-karte').first()).toContainText('Mitgliedsbeitrag Anna Becker');
  await expect(page.locator('[data-component-name="AnalyticalTableContainer"]:visible')).toHaveCount(0);
  // keine Karte ragt über den Bildschirm
  const breiten = await page.locator('.fi-karte').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  for (const r of breiten) expect(r).toBeLessThanOrEqual(360);
});
