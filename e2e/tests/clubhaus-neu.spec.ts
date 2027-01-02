import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, auswaehlen, seiteFertig } from './hilfen';

/**
 * Clubhaus, neue Ansicht (Torsten, 24.12.2026): umschalten, Aufgabenleiste, Abrechnung mit der Wirtin, Geldeingang mit SumUp
 * und Einkauf mit „Geprüft, nächste“. Die Antworten des Servers sind nachgestellt – die Testdatenbank ist leer.
 */
const C = '**/api/m/tco/clubhaus';
const monat = {
  jahr: 2027, monat: 5, wirt: 'Frau Kopp', konto: '8005', rechnungen: 4, montage: 5, reinigungJe: 26, provisionProz: 20,
  vk: 2743.4, reinigung: -130, provision: -548.68, forderung: 2064.72, eingang: { gesamt: 1366, karte: 1046, bar: 320, sonst: 0 },
  offenMonat: 698.72, vortrag: 148.3, offen: 847.02, abgelegt: null,
  sumup: { da: true, hinweis: null, anzahl: 37, summe: 1184.5, ausgezahlt: 1046, gebucht: 1046, gebuehren: 16.47, nurSumup: { anzahl: 1, summe: 18 }, nurPortal: { anzahl: 1, summe: 7.5 } },
  kasse: { letzter: { id: 7, datum: '2027-05-30', differenz: 0, abgabe: 280, bestaetigt: false }, offen: 1 },
  aufgaben: { klaeren: 2, pruefen: 1, abgaben: 1 },
};
const karte = (id: string, tag: string, betrag: number, mehr: object = {}) => ({
  id, tag, zeitpunkt: `${tag}T17:42:00Z`, betrag, beleg: 'VZG-2027-0412', wofuer: 'Theke · Laufkundschaft', karte: 'VISA', code: id.toUpperCase(),
  abgleich: 'ZUGEORDNET', abgleich_text: 'zugeordnet', hinweis: null, gebuehr: 0.34, ausgezahlt: '2027-05-26', internenr: '0000036698', ...mehr,
});
const geldeingang = {
  jahr: 2027, monat: 5, konto: '8005', hinweis: null,
  klaeren: [karte('t1', '2027-05-30', 18, { beleg: null, wofuer: null, abgleich: 'NUR_SUMUP', abgleich_text: 'nur bei SumUp', hinweis: 'Kartenzahlung ohne Thekenbeleg gleichen Betrags an diesem Tag', gebuehr: null, ausgezahlt: null, internenr: null })],
  karten: [karte('t2', '2027-05-29', 24.5, { ausgezahlt: null, gebuehr: null, internenr: null }), karte('t3', '2027-05-24', 31, { internenr: '0000036690' }), karte('t4', '2027-05-23', 12.5, { internenr: '0000036689' })],
  auszahlungen: [{ tag: '2027-05-26', anzahl: 2, brutto: 43.5, gebuehr: 0.68, internenr: '0000036698' }],
  bar: [{ id: 7, datum: '2027-05-30', abgabe: 280, differenz: 0, bestaetigt_von: null, bestaetigt_am: null }],
  buchungen: [{ datum: '2027-05-24', text: 'TCO-KL-000412 Kartenzahlung Theke', betrag: 31, gkonto: '1360', internenr: '0000036690', bar: false, sumup: true, belege: [] },
    { datum: '2027-05-23', text: 'TCO-KL-000411 Kartenzahlung Theke', betrag: 12.5, gkonto: '1360', internenr: '0000036689', bar: false, sumup: true, belege: [] },
    { datum: '2027-05-16', text: 'Einzahlung Wirtin', betrag: 320, gkonto: '1000', internenr: '0000036588', bar: true, sumup: false, belege: ['3402'] }],
};
const rechnung = (rgnr: string, datum: string, brutto: number, mehr: object = {}) => ({ rgnr, datum, brutto, positionen: 5, belege: ['3348'], pruefen: false, vk: 612, hinweis: '', bezahlt: { datum: '2027-05-21', internenr: '0000036612' }, ...mehr });

async function vorbereiten(page: Page) {
  const gesendet: { url: string; body: any }[] = [];
  await alsAdminAnmelden(page);
  let geprueft = false;
  await page.route(`${C}/monat*`, (r) => r.fulfill({ json: monat }));
  await page.route(`${C}/geldeingang*`, (r) => r.fulfill({ json: geldeingang }));
  await page.route(`${C}/einkauf?*`, (r) => r.fulfill({ json: { jahr: 2027, paperless: true, rechnungen: [
    rechnung('55213', '2027-05-18', 283.35, { pruefen: !geprueft, hinweis: '1 Belegzeile(n) nicht zugeordnet' }), rechnung('55102', '2027-05-04', 412.8, { bezahlt: null }), rechnung('54977', '2027-04-22', 198.4, { belege: [] })] } }));
  await page.route(`${C}/einkauf/paperless*`, (r) => r.fulfill({ json: { lieferant: { 55213: 'Getränke Huber', 55102: 'Getränke Huber' },
    nichtAngelegt: [{ doknr: '3361', titel: 'Rechnung ohne Nummer', datum: '2027-05-20', betrag: 164.2, lieferant: 'Getränke Huber', grund: 'ohne Auftragsnummer – Rechnung von Hand anlegen und den Beleg zuordnen', neu: false }] } }));
  await page.route(`${C}/rechnung?*`, (r) => r.fulfill({ json: { rgnr: '55213', datum: '2027-05-18', plUrl: null, info: { pruefen: true, hinweis: '', quelle: [], doknr: '3348' },
    pos: [{ produkt: 'TESTBIER', anzahl: 6, ekpreis: 16.9, ekpreis_vor: 16.9, pospreis: 101.4, brutto: 120.67 }],
    belege: [{ doknr: '3348', titel: 'Rechnung 55213', belegdatum: '2027-05-18', betrag: 120.67, zuord_art: 'J', erdat: '2027-05-19' }] } }));
  await page.route(`${C}/belege/kandidaten*`, (r) => r.fulfill({ json: { kandidaten: [], offline: false } }));
  await page.route(`${C}/belege/*/pdf`, (r) => r.fulfill({ status: 404, json: { message: 'im Test ohne Vorschau' } }));
  await page.route(`${C}/rechnung`, (r) => { gesendet.push({ url: 'rechnung', body: r.request().postDataJSON() }); geprueft = true; return r.fulfill({ json: { text: 'Rechnung 55213 gespeichert.' } }); });
  return gesendet;
}
async function ansicht(page: Page, nach: 'neu' | 'bisher') {
  const r = await page.request.put('/api/auth/einstellungen/clubhaus.ansicht', { data: { wert: nach }, headers: { 'x-portal-request': '1' } });
  expect(r.ok()).toBeTruthy();
}
test.afterEach(async ({ page }) => { await ansicht(page, 'bisher'); });

test('Vorgabe ist die bisherige Clubhausabrechnung; der Knopf schaltet um und wieder zurück', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  await ansicht(page, 'bisher');
  await page.goto('/tco/clubhaus');
  await seiteFertig(page);
  await expect(page.locator('.portal-chn')).toHaveCount(0);
  await page.locator('ui5-button', { hasText: 'Neue Ansicht' }).first().click();
  await expect(page.locator('.portal-chn__aufgabe')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.portal-chn__aufgabe')).toHaveCount(3, { timeout: 20_000 });
  await page.locator('ui5-button', { hasText: 'Bisherige Ansicht' }).first().click();
  await expect(page.locator('.portal-chn')).toHaveCount(0);
});

test('Monat: Abrechnung mit Herkunft, SumUp und Barkasse; Aufgabe führt in den Geldeingang mit Klärfall', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus');
  const tab = page.locator('.portal-chn__tab');
  await expect(tab).toContainText('2.743,40', { timeout: 20_000 });
  await expect(tab.locator('tr', { hasText: 'Karte am SumUp-Leser' })).toContainText('-1.046,00');
  await expect(tab.locator('tr.portal-chn__ende')).toContainText('847,02');
  await expect(tab.locator('tr.portal-chn__ende')).toContainText('noch nicht gebucht: 138,50');
  await expect(page.locator('section[aria-label="SumUp im Monat"]')).toContainText('2 zu klären');
  await expect(page.locator('section[aria-label="Barkasse"]')).toContainText('noch nicht bestätigt');
  await page.screenshot({ path: 'test-results/clubhaus-neu-monat.png' });
  await page.locator('.portal-chn__aufgabe', { hasText: 'Kartenzahlungen zu klären' }).click();
  await expect(page).toHaveURL(/reiter=geldeingang/);
  await expect(page.locator('section[aria-label="Zu klären"]')).toContainText('nur bei SumUp');
  await expect(page.locator('section[aria-label="Kartenzahlungen der Theke"]')).toContainText(/Kartenzahlungen der Theke im .+ \(3\)/);
  await expect(page.locator('section[aria-label="Kartenzahlungen der Theke"]')).toContainText('Noch nicht gebucht (1)');
  await expect(page.locator('section[aria-label="Auszahlungen von SumUp"]')).toContainText('0000036698');
  await expect(page.locator('section[aria-label="Kassenabgaben"] ui5-button', { hasText: 'Erhalten' })).toBeVisible();
  await page.screenshot({ path: 'test-results/clubhaus-neu-geldeingang.png', fullPage: true });
});

test('Neu berechnen: Hinweis zum Vortrag rechnet beide Jahre, der Knopf im Kopf das angezeigte', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  const jahre: { jahr: number; monat: number }[] = [];
  await page.route(`${C}/monat*`, (r) => r.fulfill({ json: { ...monat, vorjahrFehlt: jahre.length ? 0 : 120 } }));
  await page.route(`${C}/berechnen`, (r) => { jahre.push(r.request().postDataJSON()); return r.fulfill({ json: { text: 'ok' } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus');
  const hinweis = page.locator('ui5-message-strip', { hasText: 'Der Vortrag aus 2026 passt nicht zu FI' });
  await expect(hinweis).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: 'test-results/clubhaus-neu-berechnen.png' });
  await hinweis.locator('ui5-button', { hasText: '2026 und 2027 neu berechnen' }).click();
  await expect(hinweis).toHaveCount(0);
  expect(jahre).toEqual([{ jahr: 2026, monat: 1 }, { jahr: 2027, monat: 1 }]);
  await page.locator('ui5-button:visible', { hasText: /^Neu berechnen$/ }).first().click();
  await expect.poll(() => jahre.length).toBe(3);
  expect(jahre[2].monat).toBe(1);
});

test('Belege aus Paperless öffnen sich aus Monat, Geldeingang und Einkauf', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  await page.route(`${C}/monat*`, (r) => r.fulfill({ json: { ...monat, abgelegt: 3399 } }));
  await ansicht(page, 'neu');
  const pruefen = async (nr: string) => {
    const geholt = page.waitForRequest((r) => r.url().endsWith(`/clubhaus/belege/${nr}/pdf`));
    await page.locator('ui5-link:visible', { hasText: nr }).first().click();
    await geholt;
    const dialog = page.locator('ui5-dialog[open]');
    await expect(dialog).toHaveCount(1); // die Zeile darunter öffnet nicht zusätzlich die Rechnung
    await expect(dialog).toHaveAttribute('header-text', `Paperless-Dokument ${nr}`);
    await dialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.goto('/tco/clubhaus');
  await expect(page.locator('.portal-chn__tab')).toContainText('abgelegt als Dokument', { timeout: 20_000 });
  await pruefen('3399');
  await page.goto('/tco/clubhaus?reiter=geldeingang');
  await pruefen('3402');
  await page.goto('/tco/clubhaus?reiter=einkauf');
  await pruefen('3348');
  await pruefen('3361');
});

test('Einkauf: Filter, Lieferant aus Paperless, Beleg ohne Rechnung; „Geprüft, nächste“ sichert', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus');
  await page.locator('.portal-chn__aufgabe', { hasText: 'Getränkerechnung prüfen' }).click();
  await expect(page).toHaveURL(/reiter=einkauf/);
  const liste = page.locator('section[aria-label="Rechnungen der Lieferanten"]');
  await expect(liste).toContainText('Zu prüfen (1)', { timeout: 20_000 });
  await expect(liste).toContainText('Getränke Huber');
  await expect(liste).toContainText('55213');
  await expect(liste).not.toContainText('55102');
  await expect(page.locator('section[aria-label="Nicht angelegte Getränkebelege"]')).toContainText('ohne Auftragsnummer');
  await page.screenshot({ path: 'test-results/clubhaus-neu-einkauf.png' });
  await liste.getByText('55213', { exact: true }).click();
  const dialog = page.locator('ui5-dialog[open]');
  await expect(dialog).toContainText('TESTBIER');
  await dialog.locator('ui5-button', { hasText: 'Geprüft, nächste' }).click();
  await expect.poll(() => gesendet.find((g) => g.url === 'rechnung')?.body.rgnr).toBe('55213');
  await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);
  await expect(liste).toContainText('Zu prüfen (0)');
});

test('Handy: nichts ragt über den Bildschirm', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus');
  await expect(page.locator('.portal-chn__tab')).toContainText('2.743,40', { timeout: 20_000 });
  const rechts = await page.locator('.portal-chn__karte').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  for (const r of rechts) expect(r).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/clubhaus-neu-handy.png', fullPage: true });
});

test('Auswertung: Diagramm beginnt mit dem Vortrag, die offenen Posten enden beim aktuellen Monat', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await vorbereiten(page);
  const h = new Date(), jahr = h.getFullYear();
  const zeile = (m: number) => ({ jahr, monat: m, ekbrutto: 0, vkbrutto: 0, reinigung: 0, provision: 0, forderung: 0, einzahlungen: 0, offene_posten: -420.5, doc_id: null });
  await page.route(`${C}/init*`, (r) => r.fulfill({ json: {
    jahr, jahre: [jahr], cfg: { konto_einnahmen: '8005', konto_ware: '3200', reinigung: 26, provision: 20, wirt: 'Frau Kopp', feld_json: 'JSON' }, paperless: true, rechnungen: [],
    forderungen: Array.from({ length: 13 }, (_, m) => zeile(m)), fehlend: { jahr: 0, vorjahr: 0 },
  } }));
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus?reiter=auswertung');
  const bild = page.locator('svg', { hasText: 'Einnahmen je Monat' });
  await expect(bild.getByText('Vortrag', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(bild.getByText('Dez', { exact: true })).toBeVisible();
  // Vortrag und die Monate bis heute, dazu der Punkt in der Legende
  await expect(bild.locator('circle')).toHaveCount(h.getMonth() + 3);
  await expect(page.getByText(`Vortrag = offener Posten am 31.12.${jahr - 1}.`)).toBeVisible();
  await page.screenshot({ path: 'test-results/clubhaus-neu-auswertung.png' });
});

test('Auswertung: das Jahr der Forderungsliste ist wählbar, das Diagramm folgt', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  const h = new Date().getFullYear();
  await page.route(`${C}/init*`, (r) => {
    const jahr = Number(new URL(r.request().url()).searchParams.get('jahr'));
    return r.fulfill({ json: {
      jahr, jahre: [h, h - 1, h - 2], cfg: { konto_einnahmen: '8005', konto_ware: '3200', reinigung: 26, provision: 20, wirt: 'Frau Kopp', feld_json: 'JSON' }, paperless: true, rechnungen: [],
      forderungen: Array.from({ length: 13 }, (_, m) => ({ jahr, monat: m, ekbrutto: 0, vkbrutto: 0, reinigung: 0, provision: 0, forderung: 0, einzahlungen: m ? -300 - m * 10 : 0, offene_posten: -420.5 + m * 50, doc_id: null })),
      fehlend: { jahr: 0, vorjahr: 0 },
    } });
  });
  await ansicht(page, 'neu');
  await page.goto('/tco/clubhaus?reiter=auswertung');
  await expect(page.getByText(`Vortrag = offener Posten am 31.12.${h - 1}.`)).toBeVisible({ timeout: 20_000 });
  await auswaehlen(page, page.locator('ui5-select[accessible-name="Jahr der Forderungsliste"]'), String(h - 1));
  await expect(page.getByText(`Vortrag = offener Posten am 31.12.${h - 2}.`)).toBeVisible();
  await expect(page.locator(`ui5-panel[header-text^="Einnahmen und offene Posten ${h - 1} "]`)).toBeVisible();
  // abgeschlossenes Jahr: Vortrag und alle zwölf Monate, dazu der Punkt in der Legende
  await expect(page.locator('svg', { hasText: 'Einnahmen je Monat' }).locator('circle')).toHaveCount(14);
  await page.screenshot({ path: 'test-results/clubhaus-neu-auswertung-jahr.png' });
});
