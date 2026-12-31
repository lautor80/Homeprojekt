import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Manuelle Buchung → „Aus Zetteln übernehmen“ = Clubhausabrechnung (30.12.2026): gelesene Belege prüfen, Rückfragen klären, buchen, am
 * Rechner und am Handy. Kontenstamm, Antwort der KI und Buchung sind nachgestellt (erfundene Zettel), der Server hat keinen KI-Schlüssel.
 */
const konto = (nr: string, name: string, kennzahl: string | null = null) => ({ konto: nr, name, kennzahl, gruppe: 'Konten', aktiv: true });
const position = (id: string, block: string, text: string, betrag: number, mehr: object = {}) => ({
  id, block, datum: '2026-10-03', text, berechnung: '', betrag, bonGesamt: null, pfand: null, konto: '4650', status: 'verrechnen', statusGrund: '', fiBelegAlt: '',
  nachweis: 'bon', nachweisText: '', belegt: betrag, seiten: [1], vermerk: '', sicher: true, hinweis: '', ...mehr });
const abrechnung = {
  positionen: [
    position('P1', 'Sammelzettel', 'Testsitzung', 3000, { berechnung: '10 x 3,00', seiten: [1, 2] }),
    position('P2', 'Sammelzettel', 'Testfest', 5000, { status: 'doppelt', statusGrund: 'schon abgerechnet', fiBelegAlt: 'Frühere Abrechnung 1, Seite 2' }),
    position('P3', 'Sammelzettel', 'Limonade zum Verkauf', 2050, { konto: '3200', bonGesamt: 4100, seiten: [2] }),
    position('P4', 'Einzelbelege', 'Putzmittel', 750, { konto: '', status: 'unklar', statusGrund: 'Bon fehlt', nachweis: 'keiner', belegt: 0 }),
  ],
  summenzettel: [{ name: 'Sammelzettel', seite: 1, notiert: 10250, enthaelt: ['P1', 'P2', 'P3'], zuPosition: null }],
  unterpositionen: [], widersprueche: [], rueckfragen: [{ position: 'P4', frage: 'Gibt es den Bon noch?', auswirkung: 750, erledigt: false }],
};

async function oeffnen(page: Page, ki: boolean) {
  await alsAdminAnmelden(page);
  await page.route('**/api/m/tco/fi/init*', (r) => r.fulfill({ json: { konten: [konto('1000', 'Kasse', 'BK'), konto('1200', 'Bank', 'BA'), konto('3200', 'Wareneingang'), konto('4650', 'Bewirtung'), konto('4980', 'Betriebsbedarf'), konto('8005', 'Clubheimerträge')],
    bankkonten: [], manuellKonten: ['1000'], paperless: true, paperlessUrl: null, abgeschlossenBis: null, projekte: [] } }));
  await page.route('**/api/m/tco/fi/kontostand*', (r) => r.fulfill({ json: { betrag: 100, letzteBuchung: null } }));
  await page.route('**/api/m/tco/fi/zettel?*', (r) => r.fulfill({ json: { ki, paperless: true, einnahmenKonto: '8005', bankKonto: '1200', vorbilder: [],
    zaehlung: { stichtag: '2026-11-01', bestand: 5000, seit: -90000 }, einzahlungen: [{ nr: '0000036769', beleg: '9', datum: '2026-11-20', betrag: 90000 }], fruehere: [{ dok: 700, datum: '2026-08-01', betrag: 500 }] } }));
  await page.route('**/api/m/tco/fi/belege/offen*', (r) => r.fulfill({ json: [{ id: 801, titel: 'Auslagenzettel', korrespondent: '', datum: null, betrag: null }] }));
  await page.route('**/api/m/tco/fi/belege/801/pdf*', (r) => r.fulfill({ status: 404, json: { error: 'im Test ohne Datei' } }));
  await page.route('**/api/m/tco/fi/zettel/lesen', (r) => r.fulfill({ json: { abrechnung, seiten: [{ dok: 801, von: 1, bis: 2 }], fruehere: [700], schonGebucht: [] } }));
  await page.goto('/tco/fi');
  await seiteFertig(page);
  // am Handy steckt der Knopf im Menü „…“ des Kopfes
  if ((page.viewportSize()?.width ?? 0) < 700) await page.locator('.ui5-tb-overflow-btn:visible').first().click();
  await page.locator('ui5-button:visible', { hasText: 'Manuelle Buchung' }).first().click();
  await page.locator('ui5-button:visible', { hasText: 'Aus Zetteln übernehmen' }).click();
}
const dialog = (page: Page) => page.locator('ui5-dialog[header-text^="Aus Zetteln übernehmen"]');
const buchen = (page: Page) => dialog(page).locator('ui5-button', { hasText: /^Abrechnung buchen$/ });
const feld = (page: Page, name: string) => dialog(page).locator(`ui5-input[accessible-name="${name}"] input`);

async function ausPaperless(page: Page) {
  await dialog(page).locator('ui5-button', { hasText: 'Aus Paperless wählen' }).click();
  const wahl = page.locator('ui5-dialog[header-text^="Auslagenzettel aus Paperless"]');
  await wahl.locator('ui5-checkbox:visible').first().click();
  await wahl.locator('ui5-button', { hasText: 'Übernehmen' }).click();
  await expect(dialog(page)).toContainText('Stellen sind noch zu klären');
}

test('Belege aus Paperless: erst klären und bestätigen, dann buchen', async ({ page }) => {
  await oeffnen(page, true);
  let gesendet: any = null, gelesen: any = null;
  page.on('request', (r) => { if (r.url().endsWith('/fi/zettel/lesen')) gelesen = r.postDataJSON(); });
  await page.route('**/api/m/tco/fi/zettel/buchen', (r) => { gesendet = r.request().postDataJSON(); return r.fulfill({ json: { gebucht: [], notiz: '', warnungen: [], text: 'Clubhausabrechnung gebucht: 2 Belege (10 bis 11)' } }); });
  await ausPaperless(page);
  expect(gelesen).toMatchObject({ konto: '1000', doks: [801], fruehere: [700] });
  await expect(buchen(page)).toHaveAttribute('disabled');

  const sammel = dialog(page).locator('section[aria-label="Sammelzettel"]');
  await expect(sammel).toContainText('Auf dem Zettel steht 102,50 €, richtig ist 100,50 €');
  await expect(sammel).toContainText('schon abgerechnet · Frühere Abrechnung 1, Seite 2');
  const putz = dialog(page).locator('#fi-zettel-P4');
  await expect(putz).toContainText('Gibt es den Bon noch?');
  await putz.locator('ui5-select').click();
  await page.locator('ui5-option:visible, ui5-li:visible', { hasText: /^verrechnen$/ }).first().click();
  await putz.locator('ui5-button', { hasText: /^Geklärt$/ }).click();

  await feld(page, 'Bar übergeben').fill('1.000,00');
  await dialog(page).locator('ui5-radio-button[text^="Ja,"]').click();
  await dialog(page).locator('ui5-select[accessible-name="Bankeinzahlung"]').click();
  await page.locator('ui5-option:visible', { hasText: 'FI-Beleg 9' }).first().click();
  // Konto zuletzt: Die schließende Liste holt den Fokus kurz nach dem Tab ins Kontofeld zurück, ein gleich danach getippter Betrag landete dort
  await putz.locator('ui5-combobox input').fill('4980');
  await page.keyboard.press('Tab');
  await expect(dialog(page)).not.toContainText('Konto fehlt');
  const ergebnis = dialog(page).locator('section[aria-label="Ergebnis"]');
  for (const t of ['108,00 €', '58,00 €', '1.058,00 €', '150,00 €', 'wird nicht noch einmal gebucht']) await expect(ergebnis).toContainText(t);
  await expect(buchen(page)).toHaveAttribute('disabled');
  await ergebnis.locator('ui5-checkbox').click();
  await expect(dialog(page)).toContainText('Alles geklärt');
  await buchen(page).click();
  await expect(page.getByText('Clubhausabrechnung gebucht: 2 Belege (10 bis 11)').first()).toBeVisible();
  expect(gesendet).toMatchObject({ konto: '1000', doks: [801], fruehere: [700], eingaben: { bar: 100000, verrechnet: true, bestaetigt: true, bank: { nr: '0000036769' } } });
  expect(gesendet.abrechnung.positionen[3]).toMatchObject({ konto: '4980', status: 'verrechnen' });
});

test('Ohne KI-Schlüssel: Hinweis und „Text einfügen“', async ({ page }) => {
  await oeffnen(page, false);
  await expect(dialog(page)).toContainText('noch nicht eingerichtet');
  await expect(dialog(page).locator('ui5-button', { hasText: 'Aus Paperless wählen' })).toHaveCount(0);
  await dialog(page).locator('ui5-button', { hasText: 'Text einfügen' }).click();
  await dialog(page).locator('ui5-textarea textarea').fill('Brötchen 12,50\nMilch 3,20\nSumme 15,70');
  await dialog(page).locator('ui5-button', { hasText: 'Zeilen prüfen' }).click();
  await expect(dialog(page)).toContainText('stimmt mit dem Zettel');
  await expect(dialog(page)).toContainText('Zu verrechnen');
});

test.describe('Handy', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test('Abrechnung prüfen ohne seitliches Rollen', async ({ page }) => {
    await oeffnen(page, true);
    await ausPaperless(page);
    const rechts = await dialog(page).locator('.fi-zettel__karte, .fi-zettel__zeile > *, .fi-zettel__summe > *, .fi-zettel__wert > *, .fi-zettel__felder > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
    expect(rechts.length).toBeGreaterThan(20);
    for (const r of rechts) expect(r).toBeLessThanOrEqual(360);
  });
});
