import { test, expect } from '@playwright/test';
import { kopf, alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Wochenplan (Platzverwaltung → Training & Sperrzeiten): Antippen öffnet das Training – auch auf dem iPhone, wo der Klick keine
 * Zeigerart mitliefert (26.12.2026) –, Ziehen mit der Maus öffnet es mit der neuen Zeit und nicht ein zweites Mal.
 */
test('Wochenplan: Training antippen, anklicken und ziehen', async ({ page, browser }) => {
  await alsAdminAnmelden(page);
  const platz = await page.request.post('/api/m/tco/platz/admin/plaetze', {
    headers: kopf,
    data: {
      name: 'Planhalle', art: 'HALLE', aliase: '', sort: 80, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567', zeit_von: '08:00', zeit_bis: '22:00',
      raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 0, vorlauf_max: 14, storno_frist: 24, max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
    },
  });
  expect(platz.status(), await platz.text()).toBe(200);
  const plan = await (await page.request.get('/api/m/tco/platz/admin/planer')).json();
  const r = await page.request.post('/api/m/tco/platz/admin/planer/training', {
    headers: kopf,
    data: {
      ids: [], bezeichnung: 'Jugendtraining', art: 'TRAINING', gruppe: 'Plantest', hinweis: null, ferien_frei: true, status: 'AKTIV',
      zeitraeume: [{ id: null, datum_von: plan.saison.von, datum_bis: plan.saison.bis, wochentage: '1234567', zeit_von: '10:00', zeit_bis: '12:00', plaetze: [(await platz.json()).id], trainer: [] }],
    },
  });
  expect(r.status(), await r.text()).toBe(200);
  const adresse = '/tco/platzverwaltung?tab=feste&ansicht=plan';
  const dialog = (p: typeof page) => p.locator('ui5-dialog[open]').filter({ hasText: 'Weiterer Zeitraum' });

  await page.goto(adresse);
  await seiteFertig(page);
  const block = page.locator('.portal-tp__block', { hasText: 'Plantest' }).first();
  await block.click();
  await expect(dialog(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  // Safari am iPhone: Klick ohne Zeigerart
  await block.evaluate((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
  await expect(dialog(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await block.scrollIntoViewIfNeeded();
  const k = (await block.boundingBox())!;
  await page.mouse.move(k.x + 20, k.y + 20);
  await page.mouse.down();
  await page.mouse.move(k.x + 20, k.y + 66, { steps: 6 });
  await page.mouse.up();
  await expect(dialog(page)).toHaveCount(1);
  await expect(dialog(page)).toContainText('Neu: Montag 11:00–13:00 Uhr');

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  // Einzelbuchungen einer Woche einblenden (26.12.2026): ein einzelner Tag kommt dazu, Klick öffnet den Termin wie in der Belegung
  const tag = plan.heute;
  const e = await page.request.post('/api/m/tco/platz/admin/planer/training', {
    headers: kopf,
    data: {
      ids: [], bezeichnung: 'Einzeltag', art: 'VERANSTALTUNG', gruppe: null, hinweis: null, ferien_frei: false, status: 'AKTIV',
      zeitraeume: [{ id: null, datum_von: tag, datum_bis: tag, wochentage: '1234567', zeit_von: '18:00', zeit_bis: '20:00', plaetze: [(await platz.json()).id], trainer: [] }],
    },
  });
  expect(e.status(), await e.text()).toBe(200);
  await page.reload();
  await seiteFertig(page);
  const einzeln = page.locator('button.portal-tp__block--einzel', { hasText: 'Einzeltag' });
  await expect(page.locator('.portal-tp__block', { hasText: 'Plantest' }).first()).toBeVisible();
  await expect(einzeln).toHaveCount(0);
  await page.locator('ui5-checkbox[text="Einzelbuchungen zeigen"]').click();
  await expect(einzeln).toHaveCount(1);
  await einzeln.click();
  await expect(page.locator('ui5-dialog[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);
  await page.locator('ui5-button[tooltip="Woche weiter"]').click();
  await expect(einzeln).toHaveCount(0);
  await page.locator('ui5-checkbox[text="Einzelbuchungen zeigen"]').click();

  // Handy mit Touch
  const handy = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await page.context().storageState(), baseURL: new URL(page.url()).origin });
  const h = await handy.newPage();
  await h.goto(adresse);
  await seiteFertig(h);
  await h.locator('.portal-tp__block', { hasText: 'Plantest' }).first().tap();
  await expect(dialog(h)).toHaveCount(1);
  await expect(dialog(h)).toContainText('Trainer hinzufügen');
  await handy.close();
});
