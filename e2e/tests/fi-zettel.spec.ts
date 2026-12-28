import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Manuelle Buchung → „Aus Zetteln übernehmen“ (28.12.2026): gelesene Zettel prüfen und als Buchungszeilen übernehmen, am Rechner und
 * am Handy. Kontenstamm und Antwort der KI sind nachgestellt (erfundene Zettel), der Server hat keinen KI-Schlüssel.
 */
const konto = (nr: string, name: string, kennzahl: string | null = null) => ({ konto: nr, name, kennzahl, gruppe: 'Konten', aktiv: true });
const zeile = (id: string, text: string, betrag: number, mehr: object = {}) => ({ id, text, datum: null, betrag, dabei: true, grund: '', offen: false, alternativen: [], hinweis: '', konto: '4650', ...mehr });
const zettel = (id: string, art: string, titel: string, summe: number, zeilen: object[]) => ({ id, art, titel, stelle: 'Seite 1', summe, zeilen, differenzOk: null });

async function oeffnen(page: Page, ki: boolean) {
  await alsAdminAnmelden(page);
  await page.route('**/api/m/tco/fi/init*', (r) => r.fulfill({ json: { konten: [konto('1000', 'Kasse', 'BK'), konto('4650', 'Bewirtung'), konto('8005', 'Clubheimerträge')], bankkonten: [], manuellKonten: ['1000'], paperless: true, paperlessUrl: null, abgeschlossenBis: null, projekte: [] } }));
  await page.route('**/api/m/tco/fi/kontostand*', (r) => r.fulfill({ json: { betrag: 100, letzteBuchung: null } }));
  await page.route('**/api/m/tco/fi/zettel?*', (r) => r.fulfill({ json: { ki, paperless: true, einnahmenKonto: '8005', vorbilder: [] } }));
  await page.route('**/api/m/tco/fi/belege/offen*', (r) => r.fulfill({ json: [{ id: 801, titel: 'Auslagenzettel', korrespondent: '', datum: null, betrag: null }] }));
  await page.route('**/api/m/tco/fi/belege/801/pdf*', (r) => r.fulfill({ status: 404, json: { error: 'im Test ohne Datei' } }));
  await page.route('**/api/m/tco/fi/zettel/lesen', (r) => r.fulfill({ json: { schonGebucht: [], zettel: [
    zettel('z1', 'einzel', 'Zettel 1', 30, [zeile('1-1', 'Frühstück', 20.5), zeile('1-2', 'Servietten', 9.9, { offen: true, alternativen: [9.5] })]),
    zettel('z2', 'summe', 'Zettel 2', 30, [zeile('2-1', '', 30)]),
  ] } }));
  await page.goto('/tco/fi');
  await seiteFertig(page);
  // am Handy steckt der Knopf im Menü „…“ des Kopfes
  if ((page.viewportSize()?.width ?? 0) < 700) await page.locator('.ui5-tb-overflow-btn:visible').first().click();
  await page.locator('ui5-button:visible', { hasText: 'Manuelle Buchung' }).first().click();
  await page.locator('ui5-button:visible', { hasText: 'Aus Zetteln übernehmen' }).click();
}
const dialog = (page: Page) => page.locator('ui5-dialog[header-text^="Aus Zetteln übernehmen"]');
const uebernehmen = (page: Page) => dialog(page).locator('ui5-button', { hasText: /^Übernehmen$/ });

async function ausPaperless(page: Page) {
  await dialog(page).locator('ui5-button', { hasText: 'Aus Paperless wählen' }).click();
  const wahl = page.locator('ui5-dialog[header-text^="Auslagenzettel aus Paperless"]');
  await wahl.locator('ui5-checkbox:visible').first().click();
  await wahl.locator('ui5-button', { hasText: 'Übernehmen' }).click();
  await expect(dialog(page)).toContainText('2 Stellen bitte prüfen');
}

test('Zettel aus Paperless: erst klären, dann als Buchungen samt Clubhauseinnahme übernehmen', async ({ page }) => {
  await oeffnen(page, true);
  await ausPaperless(page);
  await expect(uebernehmen(page)).toHaveAttribute('disabled');
  await dialog(page).locator('ui5-button', { hasText: '9,50 einsetzen, dann stimmt die Zettelsumme' }).click();
  await expect(dialog(page)).toContainText('Alles geklärt');
  await uebernehmen(page).click();
  const buchung = page.locator('ui5-dialog[header-text^="Manuelle Buchung"]');
  await expect(buchung).toContainText('2 Umsatz/Umsätze ausgewählt · 0,00 €');
  await expect(buchung).toContainText('-30,00 €');
  await expect(buchung.locator('ui5-button', { hasText: 'Beleg 801' })).toHaveCount(2);
});

test('Ohne KI-Schlüssel: Hinweis und „Text einfügen“', async ({ page }) => {
  await oeffnen(page, false);
  await expect(dialog(page)).toContainText('noch nicht eingerichtet');
  await expect(dialog(page).locator('ui5-button', { hasText: 'Aus Paperless wählen' })).toHaveCount(0);
  await dialog(page).locator('ui5-button', { hasText: 'Text einfügen' }).click();
  await dialog(page).locator('ui5-textarea textarea').fill('Brötchen 12,50\nMilch 3,20\nSumme 15,70');
  await dialog(page).locator('ui5-button', { hasText: 'Zeilen prüfen' }).click();
  await expect(dialog(page)).toContainText('15,70 € stimmt mit dem Zettel');
  await expect(uebernehmen(page)).not.toHaveAttribute('disabled');
});

test.describe('Handy', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test('Zettel prüfen ohne seitliches Rollen', async ({ page }) => {
    await oeffnen(page, true);
    await ausPaperless(page);
    const rechts = await dialog(page).locator('.fi-zettel__karte, .fi-zettel__zeile > *, .fi-zettel__summe > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
    for (const r of rechts) expect(r).toBeLessThanOrEqual(360);
  });
});
