import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Dialoge auf dem Handy (web/src/styles.css „Dialoge auf dem Handy“): bis 600 px Breite füllt jeder Dialog den Bildschirm
 * (wie Fiori), am Rechner bleibt er ein Fenster in einer der Größen aus DIALOG_BREITE (web/src/geraet.ts).
 * Geprüft an „Rolle anlegen“ (Größe XL = 64 rem).
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */

async function rolleAnlegen(page: Page) {
  await alsAdminAnmelden(page);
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

test('Rechner (1440 px): Dialog bleibt ein Fenster in Größe XL (64 rem)', async ({ page }) => {
  const b = await rolleAnlegen(page);
  expect(Math.round(b.width)).toBe(64 * 16);
  expect(b.x).toBeGreaterThan(40);
  expect(b.y).toBeGreaterThan(0);
});

/**
 * „Rechnungen ohne Hallenbuchung“ (Rechnungen verwalten, 16.12.2026): Die UI5-Felder füllten ihre Rasterspalten nicht, Menge und
 * Preis liefen bei 1400 px über den Rand – der Dialog ließ sich seitlich verschieben. Der Inhalt muss in die Breite passen.
 */
for (const breite of [1400, 1024]) {
  test(`Rechnungen ohne Hallenbuchung (${breite} px): nichts zum seitlichen Verschieben`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 900 });
    await alsAdminAnmelden(page);
    await page.goto('/tco/halle');
    await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
    // Knopf steht je nach Breite in der Werkzeugleiste oder im Überlauf – direkt auslösen
    await page.locator('ui5-button[icon="create-form"]').first().evaluate((b) => (b as HTMLElement).click());
    const dialog = page.locator('ui5-dialog[open]').first();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.portal-sr__pos')).toBeVisible();
    await page.waitForTimeout(300);
    const m = await dialog.evaluate((d) => {
      const c = d.shadowRoot!.querySelector('.ui5-popup-content')!;
      return { scroll: c.scrollWidth, sichtbar: c.clientWidth };
    });
    expect(m.scroll).toBeLessThanOrEqual(m.sichtbar);
  });
}
