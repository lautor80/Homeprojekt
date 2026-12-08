import { test, expect, type Page } from '@playwright/test';

/**
 * Dialoge auf dem Handy (web/src/styles.css „Dialoge auf dem Handy“): bis 600 px Breite füllt jeder Dialog den Bildschirm
 * (wie Fiori), am Rechner bleibt er ein Fenster in der Breite, die die App vorgibt. Geprüft an „Rolle anlegen“.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };

async function rolleAnlegen(page: Page) {
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
  await page.goto('/admin/rollen');
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
  await page.locator('ui5-button:visible', { hasText: /Neu|Anlegen/ }).first().click();
  const dialog = page.locator('ui5-dialog[open]').first();
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(300); // Dialog zentriert sich nach dem Öffnen
  return (await dialog.boundingBox())!;
}

test.describe('Handy (360 px)', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test('Dialog im Vollbild', async ({ page }) => {
    const b = await rolleAnlegen(page);
    expect(b).toEqual({ x: 0, y: 0, width: 360, height: 740 });
  });
});

test('Rechner (1440 px): Dialog bleibt ein Fenster', async ({ page }) => {
  const b = await rolleAnlegen(page);
  expect(b.width).toBeLessThan(1440 - 100);
  expect(b.x).toBeGreaterThan(40);
  expect(b.y).toBeGreaterThan(0);
});
