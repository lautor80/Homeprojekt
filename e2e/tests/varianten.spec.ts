import { test, expect, type Page } from '@playwright/test';

/**
 * B1 (docs/aufbau-pruefung-2026-11-14.md): Mitglieder-Analyse, Schadensmeldungen (Instandhaltung) und Hallenschlüssel sichern ihre
 * Varianten wie alle Apps im Titel (core.varianten). Je App im Browser: Ansicht ändern, als Standard sichern, neu laden – die
 * Variante ist wieder aktiv –, zurück zur Standardansicht, Variante löschen. Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  // leere Datenbank: Einrichtung (falls dieser Test allein läuft), dann anmelden
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
});

const auswahl = (page: Page) => page.locator('ui5-select[accessible-name="Ansichtsvariante"]');

async function oeffnen(page: Page, pfad: string, fehler: string[]) {
  await page.goto(pfad);
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
  await expect(auswahl(page)).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
  expect(fehler, 'Fehler im Browser').toEqual([]);
}

/** aktuelle Ansicht unter `name` als Standard sichern (Dialog des Kerns) */
async function sichernAlsStandard(page: Page, name: string) {
  const antwort = page.waitForResponse((r) => r.url().includes('/api/varianten/') && r.request().method() === 'POST');
  await page.locator('ui5-button[accessible-name="Variante sichern"]').click();
  const dlg = page.locator('ui5-dialog[header-text="Variante sichern"]');
  await expect(dlg).toBeVisible();
  await dlg.locator('ui5-input input').fill(name);
  await dlg.locator('ui5-checkbox[text="als Standard beim Öffnen laden"]').click();
  await dlg.locator('ui5-button', { hasText: 'Sichern' }).click();
  expect((await antwort).status()).toBe(200);
  await expect(dlg).toBeHidden();
  await expect(auswahl(page).locator('ui5-option[selected]')).toContainText(name);
}

async function waehlen(page: Page, text: string) {
  await auswahl(page).click();
  await page.locator('ui5-option', { hasText: text }).first().click();
}

async function loeschen(page: Page, name: string) {
  await expect(auswahl(page).locator('ui5-option[selected]')).toContainText(name);
  const antwort = page.waitForResponse((r) => r.url().includes('/api/varianten/') && r.request().method() === 'DELETE');
  await page.locator('ui5-button[accessible-name="Variante löschen"]').click();
  expect((await antwort).status()).toBe(200);
  await expect(auswahl(page).locator('ui5-option', { hasText: name })).toHaveCount(0);
}

/** Suchfeld der Listen von Instandhaltung und Hallenschlüssel */
const suche = (page: Page) => page.locator('ui5-input[placeholder="Suchen …"]');

for (const app of [
  { titel: 'Schadensmeldungen', pfad: '/tco/instandhaltung', alle: 'Alle' },
  { titel: 'Hallenschlüssel', pfad: '/tco/hallenschluessel', alle: 'Alle Vorgänge' },
]) {
  test(`${app.titel}: Variante im Titel sichern, beim Öffnen laden, Standardansicht, löschen`, async ({ page }) => {
    const fehler: string[] = [];
    page.on('pageerror', (e) => fehler.push(e.message));
    await oeffnen(page, app.pfad, fehler);
    // die alte eigene Variantenleiste ist weg
    await expect(page.locator('ui5-select[accessible-name="Variante"]')).toHaveCount(0);

    await suche(page).locator('input').fill('Netz');
    await page.locator('ui5-segmented-button-item', { hasText: app.alle }).click();
    await sichernAlsStandard(page, 'E2E Alle');

    await page.reload();
    await oeffnen(page, app.pfad, fehler);
    await expect(auswahl(page).locator('ui5-option[selected]')).toContainText('E2E Alle');
    await expect(suche(page)).toHaveAttribute('value', 'Netz');
    await expect(page.locator('ui5-segmented-button-item', { hasText: app.alle })).toHaveAttribute('selected', '');

    await waehlen(page, 'Standardansicht');
    await expect(suche(page)).toHaveAttribute('value', '');
    await waehlen(page, 'E2E Alle');
    await expect(suche(page)).toHaveAttribute('value', 'Netz');
    await loeschen(page, 'E2E Alle');

    await page.reload();
    await oeffnen(page, app.pfad, fehler);
    await expect(suche(page)).toHaveAttribute('value', '');
    expect(fehler, 'Fehler im Browser').toEqual([]);
  });
}

test('Mitglieder-Analyse: ganze Auswertung als Variante im Titel, beim Öffnen laden, löschen', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await oeffnen(page, '/tco/analyse', fehler);
  // der eigene Variantendialog ist weg
  await expect(page.locator('ui5-button', { hasText: 'Varianten' })).toHaveCount(0);

  const gruppierung = page.locator('.portal-filters ui5-select').first();
  const details = page.locator('ui5-switch');
  await gruppierung.click();
  await page.locator('ui5-option', { hasText: 'Vertragsart' }).first().click();
  await details.click();
  await expect(details).not.toHaveAttribute('checked', '');
  await sichernAlsStandard(page, 'E2E Vertragsarten');

  await page.reload();
  await oeffnen(page, '/tco/analyse', fehler);
  await expect(auswahl(page).locator('ui5-option[selected]')).toContainText('E2E Vertragsarten');
  await expect(page.locator('.portal-filters ui5-select').first().locator('ui5-option[selected]')).toHaveText('Vertragsart');
  await expect(page.locator('ui5-switch')).not.toHaveAttribute('checked', '');

  await waehlen(page, 'Standardansicht');
  await expect(page.locator('.portal-filters ui5-select').first().locator('ui5-option[selected]')).toHaveText('Keine Gruppierung');
  await expect(page.locator('ui5-switch')).toHaveAttribute('checked', '');
  await waehlen(page, 'E2E Vertragsarten');
  await loeschen(page, 'E2E Vertragsarten');
  expect(fehler, 'Fehler im Browser').toEqual([]);
});
