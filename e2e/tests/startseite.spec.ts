import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, kopf, seiteFertig } from './hilfen';

/**
 * Startseite und Navigation (#646):
 *   - persönliche Einstellung „Navigation“: automatisch (Handy/Tablet nur Kacheln), immer Kacheln, immer Seitenleiste,
 *   - ohne Seitenleiste führt der Knopf „Start“ in der Kopfzeile zurück zu den Kacheln,
 *   - Suche auf der Startseite (Apps, Hilfe, Fachobjekte nach Rechten), Enter öffnet den ersten Treffer.
 * Die Einstellung gilt für den Benutzer – jeder Test stellt am Ende „automatisch“ wieder her.
 */
const HANDY = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const navigation = (page: Page, wert: string) => page.request.put('/api/auth/einstellungen/navigation', { data: { wert }, headers: kopf });
const seitenleiste = (page: Page) => page.locator('ui5-side-navigation');
const startKnopf = (page: Page) => page.locator('ui5-shellbar-item[icon="home"]');

async function start(page: Page) {
  await alsAdminAnmelden(page);
  await page.goto('/');
  await expect(page.locator('.portal-home__greeting')).toBeVisible();
}

test.describe('Handy (360 px)', () => {
  test.use(HANDY);
  test.afterEach(async ({ page }) => { await navigation(page, 'auto'); });

  test('automatisch: nur Kacheln, „Start“ führt zurück', async ({ page }) => {
    await start(page);
    await expect(seitenleiste(page)).toBeHidden();
    await page.goto('/admin/benutzer');
    await seiteFertig(page);
    await expect(startKnopf(page)).toHaveCount(1);
    await startKnopf(page).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(startKnopf(page), 'auf der Startseite kein Knopf „Start“').toHaveCount(0);
  });

  test('Suche findet Apps, Enter öffnet den ersten Treffer', async ({ page }) => {
    await start(page);
    const feld = page.locator('.portal-suche__feld input');
    await feld.fill('benutzer');
    await expect(page.locator('.portal-suche__treffer', { hasText: 'Benutzer' }).first()).toBeVisible();
    await feld.press('Enter');
    await expect(page).toHaveURL(/\/admin\/benutzer/);
  });

  test('immer Seitenleiste: kein Knopf „Start“ in der Kopfzeile', async ({ page }) => {
    await alsAdminAnmelden(page);
    expect((await navigation(page, 'leiste')).status()).toBe(200);
    await page.goto('/admin/benutzer');
    await seiteFertig(page);
    await expect(startKnopf(page)).toHaveCount(0);
  });
});

test('Rechner (1440 px): automatisch mit Seitenleiste, „immer Kacheln“ ohne', async ({ page }) => {
  try {
    await start(page);
    await expect(seitenleiste(page)).toBeVisible();
    expect((await navigation(page, 'kacheln')).status()).toBe(200);
    await page.goto('/admin/benutzer');
    await seiteFertig(page);
    await expect(seitenleiste(page)).toBeHidden();
    await expect(startKnopf(page)).toHaveCount(1);
  } finally {
    await navigation(page, 'auto');
  }
});
