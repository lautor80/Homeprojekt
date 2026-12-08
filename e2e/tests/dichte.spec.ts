import { test, expect, devices, type Page } from '@playwright/test';

/**
 * Dichte der Oberfläche (web/src/dichte.ts): Mit Maus gilt die kompakte Fiori-Dichte (niedrigere Felder, Knöpfe und
 * Tabellenzeilen), auf Touch-Geräten bleibt die große Dichte. Geprüft an den Änderungsbelegen (Tabelle mit Zeilen aus
 * der Einrichtung) am Rechner (1440 px, Maus) und auf einem Handy (Pixel 7, Finger). Läuft mit leerer Datenbank.
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };

async function anmelden(page: Page) {
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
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
