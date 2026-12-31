import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Onlinezahlungen (Torsten, 29.12.2026): eine App statt „Zahlungen“ und „Zahlungsauswertung“ – Kacheln, nächster Schritt mit
 * Zuordnen, alte Verweise, Umschalter. Die Liste ist nachgestellt – die Testdatenbank ist leer.
 */
const Z = '**/api/m/tco/zahlung';
const weg = (beleg: 'ok' | 'fehlt') => [
  { stand: 'ok', titel: 'Bezahlt', text: '19.12.2026, 20:42 Uhr, Kartenterminal' }, { stand: beleg, titel: 'Beleg im Portal', text: beleg === 'ok' ? 'Theke (VZG-7)' : 'fehlt' },
  { stand: 'offen', titel: 'Auf dem Vereinskonto', text: 'noch kein Auszahlungstag bekannt' }, { stand: 'offen', titel: 'In FI gebucht', text: 'offen' },
];
const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const vorgang = (id: string, mehr: object = {}) => ({
  id, stand: 'KLAEREN', stand_text: 'Beleg fehlt', gruppe: 'theke', tag: heute, zeitpunkt: null, titel: 'Kartenleser', info: 'VISA, ohne Beleg', weg: 'Kartenterminal', betrag: 23.5,
  schritt: 'Passt vermutlich zusammen', schritt_text: 'Gleicher Betrag, anderer Tag.', geldweg: weg('fehlt'), beleg: null, fi: null, gebuehr: null, ausgezahlt: null, karte: 'VISA', code: 'T1',
  benutzer: 'theke', oz: null, vorkasse: null, kandidaten: [{ zeile: id, beleg: 'VZG-7', text: 'VZG-7 vom 21.12.2026' }], abhaken: true, klaerung: null, ...mehr,
});

async function vorbereiten(page: Page) {
  await alsAdminAnmelden(page);
  const gesendet: object[] = [];
  await page.route(`${Z}/vorgaenge?*`, (r) => r.fulfill({ json: {
    von: heute, bis: heute, heute, eingerichtet: true, hinweis: null, admin: true, abholung: null,
    summen: { eingang: 0, halle: 0, theke: 0, sonstige: 0, erstattet: 0, gebuehren: 0, anzahl: 0, offen: 0 },
    vorgaenge: [
      gesendet.length ? vorgang('su-1', { stand: 'FERTIG', stand_text: 'Erledigt', geldweg: weg('ok'), kandidaten: [], abhaken: false }) : vorgang('su-1'),
      vorgang('vk-9', { stand: 'WARTET', stand_text: 'Wartet auf Zahlung', gruppe: 'halle', titel: 'Jonas Fuchs · Halle 02.01.2027', schritt: 'Wartet auf den Kunden', kandidaten: [], abhaken: false }),
    ],
  } }));
  await page.route(`${Z}/klaerung/zuordnen`, (r) => { gesendet.push(r.request().postDataJSON()); return r.fulfill({ json: { text: 'Zugeordnet.' } }); });
  return gesendet;
}

test('Zu klären: Vorschlag zuordnen, danach ist die Kachel leer', async ({ page }) => {
  const gesendet = await vorbereiten(page);
  await page.goto('/tco/zahlungen');
  const klaeren = page.locator('.portal-rv__kachel--klaeren');
  await expect(klaeren.locator('b')).toHaveText('1', { timeout: 20_000 });
  await expect(page.locator('.portal-rv__naechster')).toContainText('Passt vermutlich zusammen');
  await page.locator('ui5-button', { hasText: 'Zuordnen' }).click();
  await expect(klaeren.locator('b')).toHaveText('0');
  expect(gesendet).toEqual([{ zeile: 'su-1', beleg: 'VZG-7' }]);
});

test('Alte Verweise: Vorkasse führt zu „Wartet auf Zahlung“, die frühere Auswertung in den Reiter', async ({ page }) => {
  await vorbereiten(page);
  await page.goto('/tco/zahlungen?tab=vorkasse');
  await expect(page.locator('.portal-rv__kachel--wartet')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.portal-oz')).toContainText('Jonas Fuchs', { timeout: 20_000 });
  await page.goto('/tco/zahlungsauswertung');
  await expect(page).toHaveURL(/zahlungen\?tab=auswertung/);
  await expect(page.locator('.portal-oz__kpis')).toBeVisible({ timeout: 20_000 });
});

test('Handy: erst die Liste, nach dem Antippen die Einzelheiten und zurück', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await vorbereiten(page);
  await page.goto('/tco/zahlungen');
  await expect(page.locator('.portal-rt__karte')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('.portal-rv__naechster')).toHaveCount(0);
  await page.locator('.portal-rt__karte').click();
  await expect(page.locator('.portal-rv__naechster')).toBeVisible();
  await page.locator('ui5-button', { hasText: 'Zur Liste' }).click();
  await expect(page.locator('.portal-rt__karte')).toBeVisible();
});

test('Umschalter: bisherige Ansicht und wieder zurück', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 950 });
  await vorbereiten(page);
  await page.goto('/tco/zahlungen');
  await page.locator('ui5-button', { hasText: 'Bisherige Ansicht' }).first().click();
  await expect(page.locator('.portal-oz')).toHaveCount(0);
  await seiteFertig(page);
  await page.locator('ui5-button', { hasText: 'Neue Ansicht' }).first().click();
  await expect(page.locator('.portal-oz')).toHaveCount(1);
});

test('Kontakt: Telefon und E-Mail sehen, WhatsApp anbieten und die Daten im vorhandenen Dialog ändern', async ({ page }) => {
  await vorbereiten(page);
  const gesichert: object[] = [];
  const kontakt = () => ({ adrnr: '9990000001', firma: '', anrede: '', vorname: 'Jonas', nachname: 'Fuchs', strasse: 'Waldweg 3', plz: '66649', ort: 'Oberthal', email: 'jonas@example.org',
    telefon: gesichert.length ? '0171 9999999' : '0171 2345678', mobil: '491712345678', geschlecht: '' });
  await page.route(`${Z}/vorgaenge?*`, (r) => r.fulfill({ json: {
    von: heute, bis: heute, heute, eingerichtet: true, hinweis: null, admin: true, abholung: null,
    summen: { eingang: 0, halle: 0, theke: 0, sonstige: 0, erstattet: 0, gebuehren: 0, anzahl: 0, offen: 0 },
    vorgaenge: [vorgang('vk-9', { stand: 'WARTET', stand_text: 'Wartet auf Zahlung', gruppe: 'halle', titel: 'Jonas Fuchs · Halle 02.01.2027', schritt: 'Wartet auf den Kunden', kandidaten: [], abhaken: false, adrnr: '9990000001' })],
  } }));
  await page.route(`${Z}/kontakt/*`, (r) => r.fulfill({ json: { art: 'KUNDE', name: 'Jonas Fuchs', unzustellbar: false, kontakt: kontakt() } }));
  await page.route('**/api/m/tco/halle/kunde/*', (r) => { gesichert.push(r.request().postDataJSON()); return r.fulfill({ json: { text: 'Gesichert.' } }); });
  await page.goto('/tco/zahlungen?tab=vorkasse');
  const block = page.locator('.portal-oz__kontakt');
  await expect(block).toContainText('jonas@example.org', { timeout: 20_000 });
  await block.locator('ui5-button', { hasText: 'Ändern' }).click();
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Sichern' }).click();
  await expect(block).toContainText('0171 9999999');
  expect(gesichert).toMatchObject([{ nachname: 'Fuchs', email: 'jonas@example.org' }]);
  // zuletzt: Direkt nach dem Start einer fremden App nimmt der Browser kurz keine Klicks an
  await block.locator('ui5-button', { hasText: 'WhatsApp' }).click();
  await expect(page.locator('.portal-whatsapp-leiste')).toContainText('WhatsApp');
});
