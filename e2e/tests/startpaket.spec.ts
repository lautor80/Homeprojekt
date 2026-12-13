import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Startpaket der Oberfläche (Geräte-Prüfung 08.12.2026): Seiten, Kapitel der Einstellungen, Abschnitte der Schnittstellen
 * und öffentliche Seiten werden erst bei Bedarf geladen (web/src/nachladen.ts). Geprüft wird,
 *   - dass das Hauptskript klein bleibt (vorher 1,58 MB, jetzt rund 0,8 MB) – eine neue App, die wieder fest eingebunden
 *     wird, fällt hier auf,
 *   - dass jedes Kapitel der Einstellungen und jeder Reiter der Schnittstellen nachgeladen ohne Fehler aufgeht,
 *   - dass eine öffentliche Seite (Beitritt) ohne Anmeldung aufgeht.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */
const GRENZE = 1_000_000; // Bytes, ungepackt

async function anmelden(page: Page) {
  await alsAdminAnmelden(page);
}

async function fertig(page: Page, was: string, fehler: string[]) {
  await expect(page.locator('.portal-seite-laedt'), `${was}: lädt nicht zu Ende`).toHaveCount(0, { timeout: 20_000 });
  const seitenfehler = page.locator('.portal-seitenfehler');
  if (await seitenfehler.count()) fehler.push(`${was}: ${await seitenfehler.first().getAttribute('data-fehler')}`);
}

test('Hauptskript bleibt unter 1 MB', async ({ page }) => {
  const groessen: number[] = [];
  page.on('response', async (r) => {
    if (/\/assets\/index-.*\.js$/.test(new URL(r.url()).pathname)) groessen.push((await r.body()).length);
  });
  await page.goto('/');
  await expect(page.locator('ui5-input[name="username"]')).toBeVisible();
  expect(groessen.length, 'Hauptskript nicht geladen').toBeGreaterThan(0);
  expect(Math.max(...groessen), 'Hauptskript (Bytes) – steckt eine App wieder fest im Startpaket?').toBeLessThan(GRENZE);
});

test('jedes Kapitel der Einstellungen lädt nach und geht ohne Fehler auf', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(`Fehler im Browser – ${e.message.split('\n')[0]}`));
  await anmelden(page);
  await page.goto('/admin/einstellungen');
  await fertig(page, 'Einstellungen', fehler);
  const eintraege = page.locator('.portal-einst__eintrag');
  await expect(eintraege.first()).toBeVisible({ timeout: 20_000 });
  const n = await eintraege.count();
  expect(n, 'Kapitel').toBeGreaterThan(10);
  for (let i = 0; i < n; i++) {
    const text = (await eintraege.nth(i).textContent())?.trim() ?? String(i);
    await eintraege.nth(i).click();
    await expect(eintraege.nth(i)).toHaveAttribute('aria-current', 'page');
    await fertig(page, `Kapitel „${text}“`, fehler);
  }
  expect(fehler).toEqual([]);
});

test('jeder Reiter der Schnittstellen lädt nach und geht ohne Fehler auf', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(`Fehler im Browser – ${e.message.split('\n')[0]}`));
  await anmelden(page);
  await page.goto('/admin/schnittstellen');
  await fertig(page, 'Schnittstellen', fehler);
  await expect(page.locator('ui5-tab').first()).toBeAttached({ timeout: 20_000 });
  const namen = await page.locator('ui5-tab').evaluateAll((t) => t.map((x) => x.getAttribute('text') ?? ''));
  expect(namen.length, 'Reiter').toBeGreaterThan(1);
  for (const name of namen) {
    // passen nicht alle Reiter in die Zeile, stehen die übrigen im Menü „Weitere“
    const reiter = page.getByRole('tab', { name, exact: true }).first();
    if (await reiter.isVisible()) await reiter.click();
    else {
      await page.locator('ui5-tabcontainer .ui5-tc__overflow--end').first().click();
      await page.locator('.ui5-tab-overflow-itemContent-wrapper').filter({ has: page.getByText(name, { exact: true }) }).first().click();
    }
    await expect(page.locator('ui5-tab[selected]')).toHaveAttribute('text', name);
    await fertig(page, `Reiter „${name}“`, fehler);
  }
  expect(fehler).toEqual([]);
});

test('öffentliche Seite lädt ohne Anmeldung nach', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  await page.goto('/beitritt');
  await fertig(page, 'Beitritt', fehler);
  await expect(page.locator('ui5-input, ui5-illustrated-message, ui5-message-strip').first()).toBeVisible();
  expect(fehler).toEqual([]);
  await ctx.close();
});
