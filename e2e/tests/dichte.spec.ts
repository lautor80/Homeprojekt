import { test, expect, devices, type Page } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Dichte der Oberfläche (web/src/dichte.ts): Mit Maus gilt die kompakte Fiori-Dichte (niedrigere Felder, Knöpfe und
 * Tabellenzeilen), auf Touch-Geräten bleibt die große Dichte. Geprüft an den Änderungsbelegen (Tabelle mit Zeilen aus
 * der Einrichtung) am Rechner (1440 px, Maus) und auf einem Handy (Pixel 7, Finger). Läuft mit leerer Datenbank.
 */

async function anmelden(page: Page) {
  await alsAdminAnmelden(page);
}

/** Höhe des ersten Eingabefelds der Seite (px) */
async function feldHoehe(page: Page) {
  const feld = page.locator('ui5-input:visible, ui5-select:visible').first();
  await expect(feld).toBeVisible();
  return (await feld.boundingBox())!.height;
}

test.describe('am Rechner mit Maus', () => {
  test('kompakte Dichte: Attribut gesetzt, Felder und Tabellenzeilen niedrig', async ({ page }) => {
    await anmelden(page);
    await page.goto('/admin/aenderungsbelege');
    await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('body')).toHaveAttribute('data-ui5-compact-size', '');
    expect(await feldHoehe(page)).toBeLessThan(30);
    const zeile = page.locator('[role="row"]').nth(1);
    await expect(zeile).toBeVisible();
    expect((await zeile.boundingBox())!.height).toBeLessThan(36);
  });
});

test.describe('auf dem Handy', () => {
  const { defaultBrowserType: _b, ...pixel } = devices['Pixel 7'];
  test.use(pixel);
  test('Touch-Dichte: kein Kompakt-Attribut, Felder groß', async ({ page }) => {
    await anmelden(page);
    await page.goto('/admin/aenderungsbelege');
    await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('body')).not.toHaveAttribute('data-ui5-compact-size');
    expect(await feldHoehe(page)).toBeGreaterThanOrEqual(34);
  });
});
