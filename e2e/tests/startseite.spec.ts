import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, kopf, seiteFertig } from './hilfen';

/**
 * Startseite und Navigation (#646):
 *   - persönliche Einstellung „Navigation“: automatisch (Handy/Tablet nur Kacheln), immer Kacheln, immer Seitenleiste,
 *   - ohne Seitenleiste führt der Knopf „Start“ in der Kopfzeile zurück zu den Kacheln,
 *   - Suche (Apps, Hilfe, Fachobjekte nach Rechten), Enter öffnet den ersten Treffer: auf dem Handy auf der Startseite,
 *     am Rechner in der Kopfzeile links der Glocke auf jeder Seite (#671).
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
    await expect(page.locator('ui5-shellbar .portal-suche'), 'auf dem Handy keine Suche in der Kopfzeile').toHaveCount(0);
    const feld = page.locator('.portal-suche--start .portal-suche__feld input');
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

test('Rechner (1440 px): Suche in der Kopfzeile links der Glocke, auf jeder Seite, Strg+K', async ({ page }) => {
  await alsAdminAnmelden(page);
  await page.goto('/hilfe');
  await seiteFertig(page);
  await expect(page.locator('.portal-suche--start'), 'kein zweites Suchfeld auf der Seite').toHaveCount(0);
  const feld = page.locator('ui5-shellbar .portal-suche__feld');
  await expect(feld).toBeVisible();
  // links neben der Glocke
  const glocke = await page.evaluate(() => document.querySelector('ui5-shellbar')!.shadowRoot!.querySelector('.ui5-shellbar-bell-button')!.getBoundingClientRect().left);
  const box = (await feld.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(glocke);
  // Strg+K springt ins Feld, Treffer klappen auf, Enter öffnet den ersten, die Liste schließt sich
  await page.locator('body').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('benutzer');
  await expect(page.locator('body > .portal-suche__ergebnis .portal-suche__treffer', { hasText: 'Benutzer' }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/benutzer/);
  await expect(page.locator('.portal-suche__ergebnis')).toHaveCount(0);
  await expect(feld, 'auch auf der App-Seite da').toBeVisible();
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

/**
 * Kacheln selbst anordnen (Wunsch Torsten 16.12.2026): Kachel auf eine andere ziehen legt einen Ordner an, der Name wird
 * gleich eingegeben; Klick öffnet den Ordner; Rechtsklick → Ausblenden; „Standardordnung“ stellt alles wieder her.
 */
test('Rechner: Kachel auf Kachel ziehen ergibt einen Ordner, Ausblenden per Rechtsklick', async ({ page }) => {
  await alsAdminAnmelden(page);
  const anordnung = (wert: object) => page.request.put('/api/auth/einstellungen/startseite.anordnung', { data: { wert }, headers: kopf });
  expect((await anordnung({})).status()).toBe(200);
  // Abrufe der Kacheln zurückhalten und mitten im Tippen freigeben: Das Neuzeichnen darf den getippten Namen nicht markieren (31.12.2026)
  let frei = () => {};
  const tor = new Promise<void>((r) => { frei = r; });
  await page.route('**/api/m/**', async (r) => { await tor; await r.continue().catch(() => undefined); });
  await page.goto('/');
  await expect(page.locator('.portal-home__greeting')).toBeVisible();
  const V = 'TC Oberthal/Vorstand';
  const kachel = (pfad: string) => page.locator(`[data-zieh-behaelter="${V}"][data-zieh-schluessel="${pfad}"]`);
  await kachel('/tco/checklisten').scrollIntoViewIfNeeded();
  const q = (await kachel('/tco/checklisten').boundingBox())!;
  const z = (await kachel('/tco/prozesslandschaft').boundingBox())!;
  await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(q.x + q.width / 2 + (z.x - q.x) * i / 12, q.y + q.height / 2 + (z.y - q.y) * i / 12);
  await expect(page.locator('.portal-zieh--ordner')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.portal-ordner__name-feld')).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Plan');
  frei();
  await page.keyboard.type('ung', { delay: 80 });
  await page.keyboard.press('Enter');
  const ordner = page.locator('.portal-ordner', { hasText: 'Planung' });
  await expect(ordner).toContainText('2 Apps');
  const me = await (await page.request.get('/api/auth/me')).json();
  expect(me.einstellungen['startseite.anordnung'][V].reihe).toContainEqual({ ordner: 'o1', name: 'Planung', apps: ['/tco/prozesslandschaft', '/tco/checklisten'] });

  await ordner.click();
  await expect(page.locator('.portal-ordner-dialog [data-zieh-schluessel="/tco/checklisten"]')).toBeVisible();
  await page.keyboard.press('Escape');

  await kachel('/tco/praesentationen').click({ button: 'right' });
  await page.locator('ui5-menu-item[text="Ausblenden"]').click();
  await expect(kachel('/tco/praesentationen')).toHaveCount(0);
  await expect(page.locator('.portal-anordnung-fuss')).toContainText('Eine ausgeblendete App');

  await page.locator('.portal-anordnung-fuss ui5-button', { hasText: 'Standardordnung' }).click();
  await expect(kachel('/tco/praesentationen')).toHaveCount(1);
  await expect(page.locator('.portal-ordner')).toHaveCount(0);
});
