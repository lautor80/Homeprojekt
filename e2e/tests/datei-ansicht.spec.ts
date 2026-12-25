import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Dateien in der installierten App (web/src/dateiAnsicht.ts): Fotos und PDFs, die sonst ein neues Fenster öffnen, erscheinen
 * im Portal mit „Schließen“ – das neue Fenster hätte dort keinen Rückweg. Im Browser-Tab bleibt es beim neuen Tab.
 */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function vorbereiten(page: Page, app: boolean) {
  if (app) await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.context().route('**/api/test-foto', (r) => r.fulfill({ contentType: 'image/png', body: PNG, headers: { 'content-disposition': 'inline; filename="foto.png"' } }));
  await alsAdminAnmelden(page);
  await page.goto('/');
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
  // Link wie im Portal: ui5-link mit target="_blank", das <a> steckt im Shadow DOM
  await page.evaluate(() => {
    const l = document.createElement('ui5-link');
    Object.assign(l, { href: '/api/test-foto', target: '_blank', textContent: 'Testfoto' });
    l.style.cssText = 'position:fixed;top:40%;left:40%;z-index:9';
    document.body.appendChild(l);
  });
}

test.describe('installierte App am Handy', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  test('Link und window.open zeigen die Datei im Portal, „Schließen“ führt zurück', async ({ page, context }) => {
    await vorbereiten(page, true);
    const dialog = page.locator('ui5-dialog[open]');
    const wege: [string, () => Promise<unknown>][] = [
      ['Testfoto', () => page.locator('ui5-link', { hasText: 'Testfoto' }).click()],
      ['foto.png', () => page.evaluate(() => { window.open('/api/test-foto', '_blank'); })],
    ];
    for (const [titel, oeffnen] of wege) {
      await oeffnen();
      await expect(dialog.getByRole('img', { name: titel })).toBeVisible();
      await dialog.locator('ui5-button', { hasText: 'Schließen' }).click();
      await expect(dialog).toHaveCount(0);
    }
    expect(context.pages()).toHaveLength(1);
  });
});

test('Browser-Tab: die Datei öffnet wie bisher in einem neuen Tab', async ({ page, context }) => {
  await vorbereiten(page, false);
  const neu = context.waitForEvent('page');
  await page.locator('ui5-link', { hasText: 'Testfoto' }).click();
  await neu;
  await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);
});
