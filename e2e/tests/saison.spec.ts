import { test, expect, type Page } from '@playwright/test';
import { kopf, alsAdminAnmelden } from './hilfen';

/**
 * Saisonale Gestaltung (web/src/saison.ts, docs/portal/saisonale-gestaltung.md): Im Advent zeigt die Startseite das
 * Weihnachtsband mit Gruß, die Kopfzeile die Lichterkette – ohne seitliches Rollen. Eine feste Jahreszeit und das
 * Ausschalten wirken über die Einstellung `portal.saison`. Datum des Browsers fest (Uhr von Playwright).
 */

async function anmelden(page: Page) {
  await alsAdminAnmelden(page);
}

async function saison(page: Page, wert: unknown) {
  const r = await page.request.put('/api/settings', { data: { 'portal.saison': wert }, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
}

const kein_seitliches_rollen = (page: Page) =>
  page.locator('.portal-content').evaluate((el) => el.scrollWidth - el.clientWidth);

test('Advent: Band und Lichterkette, feste Jahreszeit, ausgeschaltet', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00+01:00'));
  await anmelden(page);
  await saison(page, null);
  await page.goto('/');
  const band = page.locator('.portal-saison-band');
  await expect(band).toHaveClass(/portal-saison--weihnachten/);
  await expect(band).toContainText('Eine schöne Adventszeit');
  await expect(band.locator('.portal-saison-motiv[data-bild]')).toHaveCount(1);
  await expect(page.locator('.portal-saison-kopf .portal-saison-kette')).toHaveCount(1);
  expect(await kein_seitliches_rollen(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/saison-weihnachten.png' });

  // Lichterkette auch über anderen Seiten, ohne Klicks abzufangen
  await page.goto('/admin/einstellungen?kapitel=core.erscheinungsbild');
  await expect(page.getByText('Saisonale Gestaltung').first()).toBeVisible();
  await expect(page.locator('.portal-saison-kopf')).toHaveCSS('pointer-events', 'none');

  const vorgabe = { an: true, fest: 'sommer', bewegung: false,
    saisons: { winter: { start: '12-01', gruss: 'Winter' }, fruehling: { start: '04-01', gruss: 'Frühling' }, sommer: { start: '06-01', gruss: 'Sommer!' }, herbst: { start: '10-01', gruss: 'Herbst' } },
    anlaesse: [{ id: 'weihnachten', an: true, von: '12-01', bis: '12-26', gruss: 'Frohe Weihnachten' }] };
  await saison(page, vorgabe);
  await page.goto('/');
  await expect(band).toHaveClass(/portal-saison--sommer/);
  await expect(band).toHaveClass(/portal-saison--ruhig/);
  await expect(band).toContainText('Sommer!');
  await expect(page.locator('.portal-saison-kopf .portal-saison-linie')).toHaveCount(1);

  await saison(page, { ...vorgabe, an: false });
  await page.goto('/');
  await expect(page.locator('.portal-home__greeting')).toBeVisible();
  await expect(band).toHaveCount(0);
  await expect(page.locator('.portal-saison-kopf')).toHaveCount(0);

  await saison(page, null);
});
