import { test, expect, type Page } from '@playwright/test';

/**
 * Jede Tabelle filter- und sortierbar, Stand in der Variante (web/src/components/tabellenSpeicher.ts): Die Rollen haben keine
 * eigenen Varianten – die Auswahl erscheint von selbst, sobald die Tabelle da ist. Filter und Sortierung im Spaltenkopf,
 * als Standard sichern, neu laden – beides ist wieder gesetzt –, Standardansicht, löschen.
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
});

const auswahl = (page: Page) => page.locator('ui5-select[accessible-name="Ansichtsvariante"]');
const spalte = (page: Page, text: string) => page.locator('[role="columnheader"]', { hasText: text }).first();
/** Inhalt der ersten Spalte (Rolle) aller Zeilen mit Daten */
const rollen = async (page: Page) => (await page.locator('[role="row"] [role="gridcell"]:first-child').allInnerTexts()).map((t) => t.trim()).filter(Boolean);

async function oeffnen(page: Page) {
  await page.goto('/admin/rollen');
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
  await expect(spalte(page, 'Rolle')).toBeVisible();
  await expect(auswahl(page)).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
}

test('Rollen: Filter und Sortierung im Spaltenkopf landen in der Variante (ohne eigene Varianten der App)', async ({ page }) => {
  for (const id of ['E2E_ALPHA', 'E2E_BETA']) {
    const r = await page.request.post('/api/admin/roles', { data: { id, name: `Rolle ${id}`, permissions: [] }, headers: kopf });
    expect([200, 400, 409], await r.text()).toContain(r.status());
  }
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await oeffnen(page);
  await expect.poll(() => rollen(page)).toContain('ADMIN');

  // Filter im Spaltenkopf
  await spalte(page, 'Rolle').click();
  const filter = page.locator('ui5-popover[open] ui5-input input, [ui5-popover][open] ui5-input input').first();
  await filter.fill('E2E');
  await filter.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => rollen(page)).toEqual(['E2E_ALPHA', 'E2E_BETA']);
  await expect(page.getByText('Filter: Rolle: E2E')).toBeVisible();
  // absteigend sortieren
  await spalte(page, 'Rolle').click();
  await page.getByText('Absteigend sortieren').click();
  await expect.poll(() => rollen(page)).toEqual(['E2E_BETA', 'E2E_ALPHA']);

  // als Standard sichern
  const gesichert = page.waitForResponse((r) => r.url().includes('/api/varianten/seite.admin.rollen') && r.request().method() === 'POST');
  await page.locator('ui5-button[accessible-name="Variante sichern"]').click();
  const dlg = page.locator('ui5-dialog[header-text="Variante sichern"]');
  await dlg.locator('ui5-input input').fill('E2E Rollen');
  await dlg.locator('ui5-checkbox[text="als Standard beim Öffnen laden"]').click();
  await dlg.locator('ui5-button', { hasText: 'Sichern' }).click();
  const antwort = await gesichert;
  expect(antwort.status()).toBe(200);
  expect((await antwort.json()).variante.ansicht.tabellen).toBeTruthy();

  // neu laden: Standardvariante setzt Filter und Sortierung wieder
  await page.reload();
  await oeffnen(page);
  await expect(auswahl(page).locator('ui5-option[selected]')).toContainText('E2E Rollen');
  await expect.poll(() => rollen(page)).toEqual(['E2E_BETA', 'E2E_ALPHA']);

  // Standardansicht: alles wieder da, ungefiltert
  await auswahl(page).click();
  await page.locator('ui5-option', { hasText: 'Standardansicht' }).click();
  await expect.poll(() => rollen(page)).toContain('ADMIN');
  await expect(page.getByText('Filter: Rolle: E2E')).toHaveCount(0);

  // löschen
  await auswahl(page).click();
  await page.locator('ui5-option', { hasText: 'E2E Rollen' }).click();
  const geloescht = page.waitForResponse((r) => r.url().includes('/api/varianten/') && r.request().method() === 'DELETE');
  await page.locator('ui5-button[accessible-name="Variante löschen"]').click();
  expect((await geloescht).status()).toBe(200);
  expect(fehler, 'Fehler im Browser').toEqual([]);
});
