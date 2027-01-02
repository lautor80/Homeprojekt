import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Auswahllisten am Handy (web/src/auswahlHandy.ts, 02.01.2027), geprüft am Dialog „Ablegen“ des Dokumenteneingangs: UI5 öffnet ein
 * Auswahlfeld dort als eigenes Vollbild. Suchfeld mit mindestens 16 px Schrift (sonst vergrößert das iPhone die Seite, Liste und Knöpfe
 * ragen aus dem Bild), „Abbrechen“ über der Tastatur, und „Abbrechen“ verwirft das Getippte auch in den gesicherten Angaben.
 * Die Antworten des Servers sind nachgestellt (erfundene Namen).
 */
const vorgang = { id: 1, postfach: 'verein@example.org', von: 'post@example.org', von_name: 'Muster GmbH', betreff: 'Rechnung', datum: '2026-12-30 10:00', eingang_am: '2026-12-30 10:01',
  status: 'pruefen', hinweis: null, korrespondent: 'Muster GmbH', mitglied_adrnr: null, mail_aktion: null, mail_erledigt: false, regel_id: null, regel_name: null,
  dokumente: [{ id: 7, art: 'anhang', datei: 'Rechnung.pdf', mime: 'application/pdf', groesse: 1000, status: 'pruefen', hinweis: null, regel_id: null, regel_name: null, zuordnung: null,
    paperless_id: null, nextcloud_pfad: null, vorhanden: true, bearbeitet_am: null, bearbeitet_von: null }] };
const typen = ['Abrechnung Jugendtraining', 'Anhänge', 'Aufnahmeantrag', 'Clubhauseinnahmen', 'Eingangsrechnung', 'Hallenrechnung', 'Instandhaltungsnachweis', 'Kassensturz', 'Kontoauszug',
  'Kündigungsbestätigung', 'Mahnung', 'Mitgliedsbescheinigung', 'Protokoll Vorstandssitzung', 'Spendenbescheinigung', 'Vertrag'];

async function ablegenOeffnen(page: Page) {
  await alsAdminAnmelden(page);
  await page.route('**/api/m/tco/eingang/stamm*', (r) => r.fulfill({ json: { felder: {}, operatoren: {}, quellen: {}, platzhalter: [], nextcloud: { eingerichtet: false }, abruf: { eingerichtet: false },
    paperless: { eingerichtet: true, korrespondenten: ['Beispiel AG', 'Muster GmbH', 'Stadtwerke'], dokumenttypen: typen, speicherpfade: ['Finanzen', 'Verein'], tags: [], felder: [] } } }));
  await page.route('**/api/m/tco/eingang/regeln*', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/m/tco/eingang/vorgaenge?*', (r) => r.fulfill({ json: { vorgaenge: [vorgang], gekuerzt: false, offen: { pruefen: 1, fehler: 0 } } }));
  await page.goto('/tco/dokumenteneingang');
  await seiteFertig(page);
  await page.locator('ui5-button:visible', { hasText: 'Ablegen …' }).first().click();
  await expect(page.locator('ui5-dialog[header-text^="Ablegen"]')).toBeVisible();
}
const dialog = (page: Page) => page.locator('ui5-dialog[header-text^="Ablegen"]');
const feld = (page: Page, name: string) => dialog(page).locator(`ui5-combobox#ablage-${name.toLowerCase()}`);
const wert = (page: Page, name: string) => feld(page, name).evaluate((e) => (e as unknown as { value: string }).value);

/** Auswahlliste öffnen; gibt Suchfeld und Knöpfe des Vollbilds zurück */
async function listeOeffnen(page: Page, name: string) {
  await feld(page, name).click();
  const liste = feld(page, name).locator('ui5-responsive-popover ui5-dialog');
  await expect(liste).toBeVisible();
  return { liste, suche: feld(page, name).locator('ui5-responsive-popover ui5-input input'), abbrechen: feld(page, name).locator('.ui5-responsive-popover-close-btn') };
}

test.describe('Handy (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });

  test('Liste passt ins Bild, trägt den Namen des Felds und vergrößert die Seite nicht', async ({ page }) => {
    await ablegenOeffnen(page);
    for (const name of ['Korrespondent', 'Dokumenttyp', 'Speicherpfad']) {
      const { liste, suche, abbrechen } = await listeOeffnen(page, name);
      await page.waitForTimeout(300);
      expect(await liste.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
      expect(await suche.evaluate((i) => parseFloat(getComputedStyle(i).fontSize)), name).toBeGreaterThanOrEqual(16);
      await expect(feld(page, name).locator('.ui5-responsive-popover-header-text')).toHaveText(name);
      await abbrechen.click();
      await expect(liste).toBeHidden();
    }
    const datum = dialog(page).locator('ui5-date-picker input').first();
    expect(await datum.evaluate((i) => parseFloat(getComputedStyle(i).fontSize)), 'Dokumentdatum').toBeGreaterThanOrEqual(16);
  });

  test('Tastatur offen: Abbrechen bleibt darüber sichtbar', async ({ page }) => {
    await ablegenOeffnen(page);
    const { liste, abbrechen } = await listeOeffnen(page, 'Dokumenttyp');
    // Tastatur nachstellen: Nur der sichtbare Ausschnitt wird kleiner, das Fenster bleibt gleich hoch (wie auf dem iPhone)
    const tastatur = (hoehe: number) => page.evaluate((h) => {
      Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => window.innerHeight - h });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    }, hoehe);
    await tastatur(380);
    await expect.poll(async () => { const b = (await abbrechen.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(844 - 380);
    await tastatur(0);
    await expect.poll(async () => (await liste.boundingBox())!.height).toBe(844);
  });

  test('Abbrechen verwirft das Getippte, OK übernimmt es', async ({ page }) => {
    await ablegenOeffnen(page);
    let gesendet: { paperless: Record<string, string> } | null = null;
    await page.route('**/api/m/tco/eingang/dokumente/7/ablegen', (r) => { gesendet = r.request().postDataJSON(); return r.fulfill({ status: 500, json: { error: 'im Test nicht abgelegt' } }); });

    const k = await listeOeffnen(page, 'Korrespondent');
    await k.suche.fill('xyz');
    await k.abbrechen.click();
    await expect(k.liste).toBeHidden();
    expect(await wert(page, 'Korrespondent')).toBe('Muster GmbH');

    const d = await listeOeffnen(page, 'Dokumenttyp');
    await d.suche.fill('xyz');
    await d.abbrechen.click();
    await expect(d.liste).toBeHidden();
    expect(await wert(page, 'Dokumenttyp')).toBe('');

    const s = await listeOeffnen(page, 'Speicherpfad');
    await s.suche.fill('Neuer Pfad');
    await feld(page, 'Speicherpfad').locator('.ui5-responsive-popover-footer ui5-button', { hasText: 'OK' }).click();
    await expect(s.liste).toBeHidden();

    await dialog(page).locator('ui5-button', { hasText: /^Ablegen$/ }).click();
    await expect.poll(() => gesendet?.paperless).toMatchObject({ korrespondent: 'Muster GmbH', dokumenttyp: '', speicherpfad: 'Neuer Pfad' });
  });
});

test('Rechner: Esc verwirft das Getippte auch in den Angaben', async ({ page }) => {
  await ablegenOeffnen(page);
  let gesendet: { paperless: Record<string, string> } | null = null;
  await page.route('**/api/m/tco/eingang/dokumente/7/ablegen', (r) => { gesendet = r.request().postDataJSON(); return r.fulfill({ status: 500, json: { error: 'im Test nicht abgelegt' } }); });
  await feld(page, 'Korrespondent').locator('input').first().fill('xyz');
  await page.keyboard.press('Escape');
  expect(await wert(page, 'Korrespondent')).toBe('Muster GmbH');
  await dialog(page).locator('ui5-button', { hasText: /^Ablegen$/ }).click();
  await expect.poll(() => gesendet?.paperless).toMatchObject({ korrespondent: 'Muster GmbH', datum: '2026-12-30' });
});
