import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * FI-Belege, neue Ansicht (Torsten, 23.12.2026): umschalten, Aufgabenleiste, Suche, Seitenbereich, fehlende Belege mit der
 * Tastatur und Bankumsätze nach Handlungsbedarf. Die Antworten des Servers sind nachgestellt – die Testdatenbank ist leer.
 */
const F = '**/api/m/tco/fi';
const buchung = (nr: string, datum: string, text: string, betrag: number, mehr: object = {}) => ({
  key: `${nr}|1200|0`, internenr: nr, konto: '1200', posnr: 0, datum, text, betrag, gkonto: '4900', gkontoName: 'Aufwendungen', kontoName: 'Bank', belnr: nr.slice(-3), rgnr_txt: null, split: null,
  anhaenge: 0, notizen: 0, letzteNotiz: null, storniert: null, stornoZu: null, sammel: 0, rechnungMoeglich: false, rechnungen: [], rechnungFrei: false, gegen: 1, projekt: null, keinBeleg: null, ...mehr,
});
const huber = { internenr: '36712', konto: '1200', kontoName: 'Volksbank', datum: '2026-12-21', text: 'Getränke Huber RE 55213', betrag: -243.18, gkonto: '4900', gkontoName: 'Aufwendungen', belnr: '712', ziele: ['36712'],
  vorschlaege: [{ id: 3348, titel: 'Rechnung 55213', korrespondent: 'Getränke Huber', datum: '2026-12-18', betrag: 243.18, genau: true, grund: 'Betrag, Absender und Rechnungsnummer stimmen' },
    { id: 3340, titel: 'Lieferschein 8841', korrespondent: 'Getränke Huber', datum: '2026-12-17', betrag: null, genau: false, grund: 'nur der Absender stimmt, Beleg ohne Betrag' }] };
const umbuchung = { ...huber, internenr: '36710', datum: '2026-12-18', text: 'Umbuchung vom Darlehen', betrag: 500, gkonto: '654', gkontoName: 'Darlehen', ziele: ['36710'], vorschlaege: [] };
const umsatz = (id: number, name: string, zweck: string, betrag: number, mehr: object = {}) => ({
  id, datum: '2026-12-23', valuta: null, name, zweck, buchungstext: '', betrag, saldo: null, status: 'neu', statusText: 'neu', positionen: [], herkunft: '', art: 'keine', belegVorschlag: null,
  buchungsText: `${name} ${zweck}`, laufid: null, rueck: null, zahlerIban: null, zahler: null, zahlerText: null, quelle: null, sicher: false, sicherGrund: null, schluessel: String(id).padStart(32, '0'), entwurf: null, ...mehr,
});

async function vorbereiten(page: Page) {
  const gesendet: { url: string; body: any }[] = [];
  await alsAdminAnmelden(page);
  await page.route(`${F}/init*`, (r) => r.fulfill({ json: {
    konten: [{ konto: '1200', name: 'Volksbank', kennzahl: 'BA', gruppe: '1 · Bank', aktiv: true }, { konto: '4900', name: 'Aufwendungen', kennzahl: null, gruppe: '2 · Aufwand', aktiv: true }, { konto: '8003', name: 'Hallenmiete', kennzahl: null, gruppe: '3 · Erlös', aktiv: true }],
    bankkonten: ['1200'], manuellKonten: [], paperless: true, abgeschlossenBis: '2026-11', projekte: [],
  } }));
  await page.route(`${F}/buchungen*`, (r) => r.fulfill({ json: {
    zeilen: [buchung('36714', '2026-12-22', 'Lena Brandt Rechnung 2026_131', 42, { gkonto: '8003', gkontoName: 'Hallenmiete', anhaenge: 1, rechnungMoeglich: true, rgnr_txt: '2026_131', rechnungen: ['2026_131'] }), buchung('36712', '2026-12-21', huber.text, -243.18),
      buchung('36711', '2026-12-21', 'Energie Saar Abschlag', -310, { anhaenge: 1, notizen: 1, letzteNotiz: 'Zähler geprüft' }), buchung('36710', '2026-12-18', umbuchung.text, 500, { gkonto: '654', gkontoName: 'Darlehen' }),
      buchung('36705', '2026-12-17', 'Jonas Keller 2026_128', 60, { gkonto: '8003', gkontoName: 'Hallenmiete', anhaenge: 1, rechnungMoeglich: true, rgnr_txt: '2026_128', rechnungen: ['2026_128'] })],
    salden: { art: 'bestand', jahresanfang: 1000, quelle: 'Vortrag', tag: { '2026-12-22': 8272.72, '2026-12-21': 8230.72, '2026-12-18': 8783.9, '2026-12-17': 8283.9 }, aktuell: 8272.72, aktuellDatum: '2026-12-22' },
    rechnungen: [{ rgnr_txt: '2026_133', kunde: 'Karin Theis', betrag: 76, gezahlt: 0, offen: 76, status: '3' }, { rgnr_txt: '2026_127', kunde: 'Karin Theis', betrag: 76, gezahlt: 0, offen: 76, status: '3' }],
    rgStand: { '2026_131': { betrag: 42, gezahlt: 42, offen: 0, zahlungen: 1, status: '4' }, '2026_128': { betrag: 84, gezahlt: 60, offen: 24, zahlungen: 1, status: '5' } },
  } }));
  await page.route(`${F}/buchung/*`, (r) => r.fulfill({ json: { internenr: '36712', zeilen: [], belege: [], notizen: [], storniertDurch: null, objekte: [], projekt: null } }));
  await page.route(`${F}/aufgaben`, (r) => r.fulfill({ json: { bank: [{ konto: '1200', neu: 3, sicher: 1 }], ohneBeleg: 2, automatik: { zahlungen: 2, belege: 0 } } }));
  await page.route(`${F}/aufgaben/ueberweisungen`, (r) => r.fulfill({ json: { anzahl: 1 } }));
  await page.route(`${F}/belege/fehlend*`, (r) => r.fulfill({ json: r.request().url().includes('internenr') ? { anzahl: 1, buchungen: [huber], hinweis: null } : { anzahl: 2, buchungen: [huber, umbuchung], hinweis: null } }));
  await page.route(`${F}/belege/*/pdf`, (r) => r.fulfill({ status: 404, json: { message: 'im Test ohne Vorschau' } }));
  await page.route(`${F}/bank/abrufkonten`, (r) => r.fulfill({ json: { konten: [{ konto: '1200', iban: 'DE00', ibanRoh: 'DE00', zugang: 'tco.bank1' }] } }));
  await page.route(`${F}/bank/eingang`, (r) => { gesendet.push({ url: 'eingang', body: r.request().postDataJSON() }); return r.fulfill({ json: {
    konto: '1200', info: 'Abruf per FinTS, zuletzt 23.12.2026 06:30', iban: 'DE00', von: '2026-12-22', bis: '2026-12-23', endsaldo: 8321.82, saldoFi: 8272.72, hinweise: [], laeufe: [], automatik: null,
    umsaetze: [umsatz(1, 'Gartencenter Lauer', 'Kartenzahlung Tannengrün', -64.9), umsatz(2, 'Karin Theis', 'Halle Dezember', 76, { positionen: [{ gkonto: '8003', betrag: 76 }], art: 'historie', herkunft: 'Historie (Name)' }),
      umsatz(3, 'Tim Schorr', '2026_135', 38, { positionen: [{ gkonto: '8003', betrag: 38, rgnr: '2026_135' }], art: 'regel', sicher: true, sicherGrund: 'Rechnungsnummer genannt' })],
  } }); });
  for (const p of ['belege/zuordnen', 'kein-beleg', 'bank/entwurf', 'buchen']) {
    await page.route(`${F}/${p}`, (r) => { gesendet.push({ url: p, body: r.request().postDataJSON() }); return r.fulfill({ json: { text: 'Gespeichert', warnungen: [] } }); });
  }
  return gesendet;
}
async function ansicht(page: Page, nach: 'neu' | 'bisher') {
  const r = await page.request.put('/api/auth/einstellungen/fi.ansicht', { data: { wert: nach }, headers: { 'x-portal-request': '1' } });
  expect(r.ok()).toBeTruthy();
}
test.afterEach(async ({ page }) => { await ansicht(page, 'bisher'); });

test('Vorgabe ist die bisherige Ansicht; der Knopf schaltet um und wieder zurück', async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 950 });
  await vorbereiten(page);
  await ansicht(page, 'bisher');
  await page.goto('/tco/fi');
  await seiteFertig(page);
  await expect(page.locator('.fi-n__aufgaben')).toHaveCount(0);
  await page.locator('ui5-button', { hasText: 'Neue Ansicht' }).first().click();
  await expect(page.locator('.fi-n__aufgabe')).toHaveCount(4);
  await page.reload();
  await expect(page.locator('.fi-n__aufgabe')).toHaveCount(4, { timeout: 20_000 });
  await page.locator('ui5-button', { hasText: 'Bisherige Ansicht' }).first().click();
  await expect(page.locator('.fi-n__aufgaben')).toHaveCount(0);
});

test('Liste: Suche, Filter, Vorzeichen und Beleg im Seitenbereich zuordnen', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(5, { timeout: 20_000 });
  await expect(page.locator('.fi-n__zeile').nth(1)).toContainText('−243,18');
  await page.locator('ui5-segmented-button-item', { hasText: 'Rechnung offen (1)' }).click();
  await expect(page.locator('.fi-n__zeile')).toHaveCount(1);
  await page.locator('ui5-segmented-button-item', { hasText: 'Alle (5)' }).click();
  await page.locator('ui5-input[accessible-name="Buchungen durchsuchen"]').locator('input').fill('243,18');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(1);
  await page.locator('.fi-n__haupt').first().click();
  await expect(page.locator('.fi-n__detail')).toContainText('Passender Beleg gefunden');
  await page.locator('.fi-n__detail ui5-button', { hasText: /^Zuordnen$/ }).click();
  await expect.poll(() => gesendet.find((g) => g.url === 'belege/zuordnen')?.body).toEqual({ internenr: ['36712'], doks: [3348], dauer: false });
});

test('Rechner: nur die Liste rollt, Kopf und Seitenbereich stehen; Belegnummer öffnet Paperless', async ({ page, context }) => {
  await page.setViewportSize({ width: 1300, height: 820 });
  await vorbereiten(page);
  await page.route(`${F}/init*`, (r) => r.fulfill({ json: { konten: [{ konto: '1200', name: 'Volksbank', kennzahl: 'BA', gruppe: '1 · Bank', aktiv: true }], bankkonten: ['1200'], manuellKonten: [],
    paperless: true, paperlessUrl: 'https://paperless.example.org', abgeschlossenBis: null, projekte: [] } }));
  await page.route(`${F}/buchungen*`, (r) => r.fulfill({ json: { zeilen: Array.from({ length: 60 }, (_, i) => buchung(String(37000 - i), `2026-12-${String(22 - Math.floor(i / 5)).padStart(2, '0')}`, `Zahlung ${i}`, 10, { anhaenge: 2 })),
    salden: null, rechnungen: [], rgStand: {} } }));
  await page.route(`${F}/buchung/*`, (r) => r.fulfill({ json: { internenr: '37000', zeilen: [], belege: [3440, 3441], notizen: [], storniertDurch: null, objekte: [], projekt: null } }));
  await context.route('https://paperless.example.org/**', (r) => r.fulfill({ contentType: 'text/html', body: 'Paperless' }));
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(60, { timeout: 20_000 });
  await page.locator('.fi-n__haupt').first().click();
  const detail = page.locator('.fi-n__detail');
  await expect(detail.locator('ui5-button', { hasText: 'Beleg 3440' })).toBeVisible();
  const oben = () => page.evaluate(() => ['ui5-dynamic-page-title', '.fi-n__aufgaben', '.fi-n__detail'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().top)));
  const vorher = await oben();
  await page.locator('.fi-n__liste').hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.locator('.fi-n__liste').evaluate((e) => e.scrollTop)).toBeGreaterThan(500);
  expect(await oben()).toEqual(vorher);
  // die Seite selbst rollt nicht, der Seitenbereich endet im Bild
  expect(await page.evaluate(() => { const c = document.querySelector('ui5-dynamic-page')!.shadowRoot!.querySelector('.ui5-dynamic-page-scroll-container')!; return c.scrollHeight - c.clientHeight; })).toBeLessThanOrEqual(1);
  expect(await detail.evaluate((e) => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(820);
  await page.screenshot({ path: 'test-results/fi-neu-fest.png' });
  const [neu] = await Promise.all([context.waitForEvent('page'), detail.locator('ui5-button', { hasText: 'Beleg 3441' }).click()]);
  await expect.poll(() => neu.url()).toBe('https://paperless.example.org/documents/3441/details');
});

test('Fehlende Belege: Enter ordnet den eindeutigen Treffer zu, danach „Kein Beleg nötig“ mit Grund', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=belege');
  await expect(page.locator('.fi-n__reihe .fi-n__wahl')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator('input[name="fi-n-beleg"]').first()).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(page.locator('.fi-n__reihe .fi-n__wahl')).toHaveCount(1);
  expect(gesendet.at(-1)).toEqual({ url: 'belege/zuordnen', body: { internenr: ['36712'], doks: [3348], dauer: false } });
  // ohne Treffer tut Enter nichts
  await page.keyboard.press('Enter');
  expect(gesendet.filter((g) => g.url === 'belege/zuordnen')).toHaveLength(1);
  await page.locator('ui5-button', { hasText: /^Kein Beleg nötig$/ }).click();
  await page.locator('#fi-n-grund').locator('input').fill('Umbuchung vom Darlehen');
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Übernehmen' }).click();
  await expect(page.getByText('Alles erledigt')).toBeVisible();
  expect(gesendet.at(-1)).toEqual({ url: 'kein-beleg', body: { internenr: ['36710'], grund: 'Umbuchung vom Darlehen' } });
});

test('Fehlende Belege: Rechnung der Buchung ist ausgewählt und wird beim Zuordnen abgelegt', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const gesendet = await vorbereiten(page);
  const vorkasse = { ...huber, internenr: '36737', konto: '1360', kontoName: 'Geldtransit', text: 'Online SumUp: Vorkasse Halle Philipp Muster', betrag: 18, gkonto: '8003', gkontoName: 'Hallenmiete', ziele: ['36737'], rechnungen: ['2026_167'],
    vorschlaege: [{ id: -1, titel: 'Rechnung 2026_167', korrespondent: 'Philipp Muster', datum: '2026-12-27', betrag: 18, genau: true, rgnr: '2026_167', grund: 'Rechnung zu dieser Buchung – wird beim Zuordnen in Paperless abgelegt' }] };
  await page.route(`${F}/belege/fehlend*`, (r) => r.fulfill({ json: { anzahl: 1, buchungen: [vorkasse], hinweis: null } }));
  await page.route(`${F}/belege/rechnung`, (r) => { gesendet.push({ url: 'belege/rechnung', body: r.request().postDataJSON() }); return r.fulfill({ json: { text: 'Rechnung 2026_167 als Beleg zugeordnet', doks: [3470], warnungen: [] } }); });
  await ansicht(page, 'neu');
  const pdf = page.waitForRequest((r) => r.url().includes('/belege/rechnung/2026_167/pdf'));
  await page.goto('/tco/fi?seite=belege');
  await pdf;
  await expect(page.locator('input[name="fi-n-beleg"]')).toBeChecked();
  await expect(page.getByText('Dokument -1')).toHaveCount(0);
  await page.locator('ui5-button', { hasText: 'Zuordnen und weiter' }).click();
  await expect(page.getByText('Alles erledigt')).toBeVisible();
  expect(gesendet.at(-1)).toEqual({ url: 'belege/rechnung', body: { internenr: '36737' } });
});

test('Fehlende Belege: Textfilter wirkt beim Tippen, Konten über die Auswahl', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=belege');
  const zeilen = page.locator('.fi-n__reihe .fi-n__wahl');
  await expect(zeilen).toHaveCount(2, { timeout: 20_000 });
  const suche = page.locator('ui5-input[accessible-name="Buchungen suchen"]').locator('input');
  await suche.pressSequentially('umbuch');
  await expect(zeilen).toHaveCount(1);
  await expect(zeilen).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('1 von 2')).toBeVisible();
  await suche.fill('gibt es nicht');
  await expect(page.getByText('Keine Buchung passt zum Filter.')).toBeVisible();
  await page.locator('ui5-button', { hasText: 'Filter zurücksetzen' }).click();
  await expect(zeilen).toHaveCount(2);
  const konten = page.locator('ui5-multi-combobox[accessible-name="Konten"]');
  await konten.locator('ui5-icon').last().click();
  await konten.locator('ui5-mcb-item[data-k="654"]').click();
  await expect(zeilen).toHaveCount(1);
  await expect(zeilen).toContainText('Umbuchung vom Darlehen');
  await page.screenshot({ path: 'test-results/fi-neu-belege-filter.png' });
  expect(gesendet.filter((g) => g.url === 'belege/zuordnen')).toHaveLength(0);
});

test('Fehlende Belege: mehrere anhaken und einen Grund gesammelt zuweisen', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=belege');
  await expect(page.locator('.fi-n__reihe .fi-n__wahl')).toHaveCount(2, { timeout: 20_000 });
  await page.locator('ui5-button', { hasText: 'Alle ohne Treffer (1)' }).click();
  await expect(page.locator('ui5-button', { hasText: 'Kein Beleg nötig (1)' })).toBeVisible();
  await page.locator('.fi-n__hakenzeile ui5-checkbox').first().click();
  await page.screenshot({ path: 'test-results/fi-neu-gesammelt.png' });
  await page.locator('ui5-button', { hasText: 'Kein Beleg nötig (2)' }).click();
  await expect(page.locator('.fi-n__auswahl li')).toHaveCount(2);
  await page.locator('#fi-n-grund').locator('input').fill('Kein Beleg erhalten');
  await page.screenshot({ path: 'test-results/fi-neu-gesammelt-dialog.png' });
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Übernehmen' }).click();
  await expect(page.getByText('Alles erledigt')).toBeVisible();
  expect(gesendet.at(-1)).toEqual({ url: 'kein-beleg', body: { internenr: ['36712', '36710'], grund: 'Kein Beleg erhalten' } });
});

test('Bankumsätze: ohne Automatik geladen, nach Handlungsbedarf sortiert, gebucht wird nur Bereites', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=bank');
  await expect(page.locator('.fi-n__umsatz')).toHaveCount(3, { timeout: 20_000 });
  expect(gesendet.find((g) => g.url === 'eingang')!.body.automatik).toBe(false);
  await expect(page.locator('.fi-n__gruppe')).toHaveText([/Gegenkonto fehlt \(1\)/, /Bitte prüfen \(1\)/, /Bereit zum Buchen \(1\)/]);
  await page.locator('.fi-n__umsatz', { hasText: 'Karin Theis' }).click();
  await page.screenshot({ path: 'test-results/fi-neu-bankumsaetze.png' });
  // Kontoauszug der Bank gleich hier ablegen; die begonnene Kontierung bleibt stehen
  await page.route(`${F}/auszuege`, (r) => r.fulfill({ json: { hinweise: [], auszuege: [] } }));
  await page.locator('ui5-button:visible', { hasText: 'Kontoauszüge' }).click();
  const auszuege = page.locator('ui5-dialog[open][header-text="Kontoauszüge"]');
  await expect(auszuege.locator('ui5-button', { hasText: 'Aus Paperless wählen' })).toBeVisible();
  await auszuege.locator('ui5-button', { hasText: 'Schließen' }).click();
  await expect(auszuege).toHaveCount(0);
  await page.locator('.fi-n__detail label', { hasText: '2026_127' }).click();
  await page.locator('.fi-n__detail ui5-button', { hasText: 'Passt, weiter' }).click();
  await expect(page.locator('.fi-n__gruppe').last()).toContainText('Bereit zum Buchen (2)');
  await expect.poll(() => gesendet.filter((g) => g.url === 'bank/entwurf').at(-1)?.body.daten).toMatchObject({ stand: 'bereit', positionen: [{ gkonto: '8003', rgnr: '2026_127' }] });
  await page.locator('ui5-button', { hasText: '2 Umsätze buchen' }).click();
  await expect.poll(() => gesendet.find((g) => g.url === 'buchen')?.body.umsaetze.map((u: any) => u.positionen[0].rgnr)).toEqual(['2026_127', '2026_135']);
  await expect(page.locator('.fi-n__umsatz')).toHaveCount(1);
});

test('Bankumsätze: ist alles gebucht, verschwindet der Knopf und die Umsätze stehen unter „Schon gebucht“', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  const gesendet = await vorbereiten(page);
  const sicher = { positionen: [{ gkonto: '8003', betrag: 38 }], art: 'regel', sicher: true, sicherGrund: 'Rechnungsnummer genannt' };
  await page.route(`${F}/bank/eingang`, (r) => r.fulfill({ json: {
    konto: '1200', info: 'Abruf per FinTS', iban: 'DE00', von: '2026-12-22', bis: '2026-12-23', endsaldo: 176, saldoFi: 100, hinweise: [], laeufe: [],
    automatik: { modus: 'PROBE', gebucht: 0, text: 'Probelauf: 2 sichere Treffer wären automatisch gebucht worden', warnungen: [] },
    umsaetze: [umsatz(1, 'Tim Schorr', '2026_135', 38, sicher), umsatz(2, 'Karin Theis', '2026_136', 38, sicher), umsatz(3, 'Alt', 'gebucht', 5, { status: 'gebucht', statusText: 'bereits gebucht' })],
  } }));
  await page.route(`${F}/buchen`, async (r) => {
    gesendet.push({ url: 'buchen', body: r.request().postDataJSON() });
    await new Promise((ok) => setTimeout(ok, 600));
    await r.fulfill({ json: { text: '2 Buchung(en) erstellt', warnungen: [] } });
  });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=bank');
  const knopf = page.locator('ui5-button', { hasText: '2 Umsätze buchen' });
  await expect(knopf).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Probelauf: 2 sichere')).toBeVisible();
  // Doppelklick: es geht nur ein Auftrag hinaus
  await knopf.dblclick();
  await expect(knopf).toHaveAttribute('disabled', '');
  await expect(page.getByText('Alle Umsätze sind gebucht.')).toBeVisible();
  await expect(knopf).toHaveCount(0);
  await expect(page.locator('.fi-n__gruppe')).toHaveText([/Schon gebucht \(3\)/]);
  await expect(page.getByText('stimmt mit der Bank überein')).toBeVisible();
  await expect(page.getByText('Probelauf: 2 sichere')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/fi-neu-alles-gebucht.png' });
  expect(gesendet.filter((g) => g.url === 'buchen')).toHaveLength(1);
});

test('Bankumsätze: auffällig hohe SumUp-Gebühr wird erst nach Korrektur oder Bestätigung bereit', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  const gesendet = await vorbereiten(page);
  await page.route(`${F}/bank/eingang`, (r) => r.fulfill({ json: {
    konto: '1200', info: 'Abruf per FinTS', iban: 'DE00', von: '2026-12-23', bis: '2026-12-23', endsaldo: null, saldoFi: 100, hinweise: [], laeufe: [], automatik: null,
    umsaetze: [umsatz(1, 'SUMUP LIMITED', 'PAYOUT 231226', 10.85, { art: 'regel', herkunft: 'Regel: SumUp-Auszahlung', positionen: [{ gkonto: '8003', betrag: 10.85 }, { gkonto: '4900', betrag: 0, text: 'SumUp Gebühren', abzug: true }] })],
  } }));
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=bank');
  await seiteFertig(page);
  const detail = page.locator('.fi-n__detail');
  const betrag = detail.locator('ui5-input[accessible-name="Betrag Position 2"]').locator('input');
  await betrag.fill('11');
  await expect(detail.getByText('ungewöhnlich hoch für 21,85 €')).toBeVisible();
  const passt = detail.locator('ui5-button', { hasText: 'Passt, weiter' });
  await expect(passt).toHaveAttribute('disabled', '');
  await detail.locator('ui5-checkbox', { hasText: '' }).first().click();
  await expect(passt).not.toHaveAttribute('disabled', '');
  await betrag.fill('0,15');
  await expect(detail.getByText('ungewöhnlich hoch')).toHaveCount(0);
  await passt.click();
  await page.locator('ui5-button', { hasText: '1 Umsatz buchen' }).click();
  await expect.poll(() => gesendet.find((g) => g.url === 'buchen')?.body.umsaetze[0]).toMatchObject({ gebuehrGeprueft: false, positionen: [{ betrag: 11 }, { betrag: -0.15 }] });
});

test('Handy: nichts ragt über den Bildschirm, die Buchung öffnet als Dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await vorbereiten(page);
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(5, { timeout: 20_000 });
  const rechts = await page.locator('.fi-n__zeile, .fi-n__aufgabe').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  for (const r of rechts) expect(r).toBeLessThanOrEqual(390);
  await page.locator('.fi-n__haupt').nth(1).click();
  await expect(page.locator('ui5-dialog[open]')).toContainText('Passender Beleg gefunden');
});

test('Mehrere Gegenkonten: Unterzeilen mit Teilbetrag in Liste und Seitenbereich, ab sechs aufklappbar, auch am Handy', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  const teil = (konto: string, name: string, betrag: number) => ({ konto, name, betrag });
  await page.route(`${F}/buchungen*`, (r) => r.fulfill({ json: { salden: null, rechnungen: [], rgStand: {}, zeilen: [
    buchung('36720', '2026-12-21', 'Bareinzahlung', 50, { anhaenge: 1, gkonto: '1000', gkontoName: 'Kasse' }),
    buchung('36719', '2026-12-21', 'Anna Beispiel Rechnung 2026129', 55.92, { anhaenge: 1, gegen: 3, gkonto: null, gkontoName: '', rechnungen: ['2026_129'], aufteilung: [teil('8003', 'HALLENMIETE', 48), teil('8009', 'SONST. ERLÖSE', 7.92)] }),
    buchung('36718', '2026-12-21', 'SumUp Auszahlung', 66, { anhaenge: 1, gegen: 7, gkonto: null, gkontoName: '', aufteilung: [...[1, 2, 3, 4, 5, 6].map((n) => teil(`80${n}0`, `Erlös ${n}`, 12)), teil('4970', 'Gebühren', -6)] }),
  ] } }));
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  const zeilen = page.locator('.fi-n__zeile');
  await expect(zeilen).toHaveCount(3, { timeout: 20_000 });
  await expect(zeilen.nth(0).locator('.fi-n__teil')).toHaveCount(0);
  await expect(zeilen.nth(1)).toContainText('2 Gegenkonten');
  await expect(zeilen.nth(1).locator('.fi-n__teil')).toHaveText(['8003 HALLENMIETE', '8009 SONST. ERLÖSE']);
  await expect(zeilen.nth(1).locator('.fi-n__teilbetrag')).toHaveText([/^48,00/, /^7,92/]);
  const mehr = zeilen.nth(2).locator('.fi-n__teilmehr');
  await expect(zeilen.nth(2).locator('.fi-n__teilbetrag')).toHaveCount(5);
  await expect(mehr).toHaveText('+ 2 weitere');
  await mehr.click();
  await expect(zeilen.nth(2).locator('.fi-n__teilbetrag').last()).toHaveText(/^−6,00/);
  await expect(page.locator('.fi-n__detail')).toHaveCount(0);
  await zeilen.nth(1).locator('.fi-n__teil').first().click();
  await expect(page.locator('.fi-n__detail')).toContainText('Gegenkonten');
  await expect(page.locator('.fi-n__detail .fi-n__angabe-teil')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/fi-neu-gegenkonten.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Schließen' }).click();
  for (const r of await page.locator('.fi-n__zeile, .fi-n__teilbetrag').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right))) expect(r).toBeLessThanOrEqual(390);
  await zeilen.nth(1).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/fi-neu-gegenkonten-handy.png' });
});

test('Kontoauszüge: auf eine Buchung gezogen, erkannt, geprüft und abgelegt; Entgelt mit Posten der Anlage', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await vorbereiten(page);
  const gesendet: { url: string; body: any }[] = [];
  const auszug = { id: 1, konto: '1200', nummer: 3, jahr: 2026, blatt: 2, seite: 2, doc_id: 3500, datum: '2026-12-21', anlage: 1, posten: [{ text: 'Kontoführung Grundpreis', anzahl: null, betrag: -1 }, { text: 'Gutschrift Überweis.', anzahl: 40, betrag: -8 }] };
  await page.route(`${F}/buchung/*`, (r) => r.fulfill({ json: { internenr: '36712', zeilen: [], belege: [], notizen: [], storniertDurch: null, objekte: [], projekt: null, auszuege: [auszug] } }));
  await page.route(`${F}/belege/hochladen`, (r) => { gesendet.push({ url: 'hochladen', body: r.request().postDataJSON() }); return r.fulfill({ json: { id: null, auszug: true, text: 'Kontoauszug erkannt', warnungen: [], zugeordnet: [] } }); });
  const zeile = (pos: number, betrag: number, text: string, treffer: object | null, alsBeleg = false) => ({ pos, datum: '2026-11-12', betrag, text, blatt: 1, alsBeleg, treffer });
  const t = (nr: string, stand: string, datum = '2026-11-12') => ({ internenr: [nr], datum, text: 'Sammelbeleg mit 69 Buchungen', stand, tage: stand === 'sicher' ? 0 : 6 });
  await page.route(`${F}/auszuege/pruefen`, (r) => r.fulfill({ json: { paperless: true, konten: ['1200'], auszuege: [{ datei: 'auszug.pdf', erkannt: true, nummer: 3, jahr: 2026, iban: 'DE02', konto: '1200', kontoBekannt: true, von: '2026-10-30', bis: '2026-11-30', endsaldo: 1200.5, fehler: null, vorhanden: false,
    zeilen: [zeile(1, -24.4, 'Abschluss lt. Anlage 1', t('11', 'sicher'), true), zeile(2, 2760.5, 'Sammellastschrift', t('12', 'pruefen', '2026-11-06')), zeile(3, 15, 'Gerda Beispiel', null)] }] } }));
  await page.route(`${F}/auszuege/ablegen`, (r) => { gesendet.push({ url: 'ablegen', body: r.request().postDataJSON() }); return r.fulfill({ json: { text: 'Auszug 3/2026: 2 von 3 Zeilen zugeordnet', warnungen: [] } }); });
  await page.route(`${F}/auszuege`, (r) => r.fulfill({ json: { hinweise: ['Konto 1200: Auszug 1, 2/2026 fehlen noch.'], auszuege: [{ id: 2, konto: '654', kontoName: 'Darlehen', nummer: 1, jahr: 2026, von: '2025-12-30', bis: '2026-12-30', endsaldo: -500, doc_id: 3502, zeilen: 2, offen: [] }, { id: 1, konto: '1200', kontoName: 'Volksbank', nummer: 3, jahr: 2026, von: '2026-10-30', bis: '2026-11-30', endsaldo: 1200.5, doc_id: 3500, zeilen: 3, offen: [{ pos: 3, datum: '2026-11-12', betrag: 15, text: 'Gerda Beispiel', treffer: { internenr: ['13'], datum: '2026-11-20', text: 'Gerda Beispiel Halle', stand: 'pruefen', tage: 8 } }] }] } }));
  await page.route(`${F}/auszuege/1/zuordnen`, (r) => { gesendet.push({ url: 'zuordnen', body: r.request().postDataJSON() }); return r.fulfill({ json: { text: 'ok' } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(5, { timeout: 20_000 });
  const ziehen = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['%PDF-1.4'], 'auszug.pdf', { type: 'application/pdf' })); return d; });
  await page.locator('.fi-n__zeile').nth(1).dispatchEvent('drop', { dataTransfer: ziehen });
  const dlg = page.locator('ui5-dialog[open]');
  await expect(dlg).toContainText('3/2026');
  expect(gesendet[0]).toMatchObject({ url: 'hochladen', body: { auszugErkennen: true } });
  await expect(dlg.locator('.fi-n__auszug')).toContainText('1 von 3 zugeordnet');
  await expect(dlg).toContainText('Für 1 Zeile (Entgelt, Abschluss, Darlehensrate) gilt der Auszug zugleich als Beleg.');
  await expect(dlg.locator('.fi-n__auszugzeile', { hasText: 'Gerda Beispiel' })).toContainText('noch nicht gebucht');
  await dlg.locator('ui5-checkbox').click();
  await expect(dlg.locator('.fi-n__auszug')).toContainText('2 von 3 zugeordnet');
  await page.screenshot({ path: 'test-results/fi-auszug-pruefen.png' });
  await dlg.locator('ui5-button', { hasText: 'Auszug ablegen und zuordnen' }).click();
  await expect(dlg).toContainText('Auszug 3/2026: 2 von 3 Zeilen zugeordnet');
  expect(gesendet.at(-1)).toMatchObject({ url: 'ablegen', body: { konto: '1200', auszuege: [{ jahr: 2026, nummer: 3, zuordnung: [{ pos: 1, internenr: ['11'] }, { pos: 2, internenr: ['12'] }] }] } });
  await expect(dlg).toContainText('Auszug 1, 2/2026 fehlen noch');
  // je Konto ein eigener Abschnitt mit seinen Hinweisen
  await expect(dlg.locator('.fi-n__auszugkonto')).toHaveCount(2);
  await expect(dlg.locator('.fi-n__auszugkonto', { hasText: '654 Darlehen' })).not.toContainText('fehlen noch');
  await expect(dlg.locator('.fi-n__auszugkonto', { hasText: '1200 Volksbank' })).toContainText('1 Zeile offen');
  await page.screenshot({ path: 'test-results/fi-auszug-liste.png' });
  await dlg.locator('ui5-button', { hasText: /^Passt$/ }).click();
  await expect.poll(() => gesendet.at(-1)).toMatchObject({ url: 'zuordnen', body: { pos: 3, internenr: ['13'] } });
  await dlg.locator('ui5-button', { hasText: 'Schließen' }).click();
  await page.locator('.fi-n__haupt').nth(1).click();
  await expect(page.locator('.fi-n__detail ui5-link', { hasText: '3/2026, Blatt 2' })).toHaveAttribute('href', '/api/m/tco/fi/belege/3500/pdf#page=2');
  await expect(page.locator('.fi-n__detail')).toContainText('Gutschrift Überweis. (40)');
  await expect(page.locator('.fi-n__detail ui5-button', { hasText: 'Kontoauszug genügt' })).toBeVisible();
});

test('Kontoauszüge: Dokument aus Paperless wählen, Fotos im Hintergrund lesen, zwei Auszüge gemeinsam ablegen', async ({ page }) => {
  await vorbereiten(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  let gefragt = 0; let abgelegt: any = null;
  const zeile = (pos: number, datum: string, betrag: number, text: string, alsBeleg = false) => ({ pos, datum, betrag, text, blatt: 1, alsBeleg, treffer: { internenr: [`${pos}`], datum, text, stand: 'sicher', tage: 0 } });
  const kopf = { datei: 'Dokument 3500', erkannt: true, jahr: 2026, iban: 'DE02', konto: '1210', kontoBekannt: false, fehler: null, vorhanden: false };
  await page.route(`${F}/auszuege`, (r) => r.fulfill({ json: { hinweise: [], auszuege: [] } }));
  await page.route(`${F}/belege/3500`, (r) => r.fulfill({ json: { id: 3500, titel: 'Kontoauszüge 2026', korrespondent: '', datum: '2026-12-31', betrag: null, zugeordnet: [] } }));
  await page.route(`${F}/auszuege/lesen?*`, (r) => r.fulfill({ json: { fertig: true, text: '' } }));
  await page.route(`${F}/auszuege/pruefen`, (r) => {
    expect(r.request().postDataJSON().dateien).toEqual([{ datei: 'Dokument 3500', dok: 3500 }]);
    if (!gefragt++) return r.fulfill({ json: { paperless: true, konten: [], auszuege: [], laeuft: ['a'.repeat(64)] } });
    return r.fulfill({ json: { paperless: true, konten: ['1200', '1210'], auszuege: [
      { ...kopf, nummer: 1, von: '2025-12-30', bis: '2026-03-31', endsaldo: 507.5, zeilen: [zeile(1, '2026-01-05', 10, 'Spende Beispiel'), zeile(2, '2026-03-31', -2.5, 'Entgeltabrechnung', true)] },
      { ...kopf, nummer: 2, von: '2026-03-31', bis: '2026-06-30', endsaldo: 505, zeilen: [zeile(1, '2026-06-30', -2.5, 'Entgeltabrechnung', true)] }] } });
  });
  await page.route(`${F}/auszuege/ablegen`, (r) => { abgelegt = r.request().postDataJSON(); return r.fulfill({ json: { text: 'Auszug 1/2026 und 2/2026 abgelegt', warnungen: [] } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await page.locator('ui5-button:visible', { hasText: /^Mehr$/ }).first().click();
  await page.locator('ui5-menu-item[text="Kontoauszüge"]').click();
  const dlg = page.locator('ui5-dialog[open][header-text="Kontoauszüge"]');
  await dlg.locator('ui5-button', { hasText: 'Aus Paperless wählen' }).click();
  const wahl = page.locator('ui5-dialog[open][header-text="Kontoauszug aus Paperless wählen"]');
  await wahl.locator('ui5-input[placeholder="Paperless-Dokument-ID"] input').fill('3500');
  await wahl.locator('ui5-button', { hasText: 'Übernehmen' }).click();
  await expect(dlg.locator('.fi-n__auszug')).toHaveCount(2, { timeout: 15_000 });
  await expect(dlg).toContainText('Für 2 Zeilen (Entgelt, Abschluss, Darlehensrate) gilt der Auszug zugleich als Beleg.');
  await page.screenshot({ path: 'test-results/fi-auszug-foto.png' });
  await dlg.locator('ui5-button', { hasText: '2 Auszüge ablegen und zuordnen' }).click();
  await expect(dlg).toContainText('Auszug 1/2026 und 2/2026 abgelegt');
  expect(abgelegt).toMatchObject({ dok: 3500, konto: '1210', auszuege: [{ nummer: 1, zuordnung: [{ pos: 1 }, { pos: 2 }] }, { nummer: 2, zuordnung: [{ pos: 1 }] }] });
});

test('Kontoauszüge: Fotos eines Auszugs ablegen, sie kommen als ein PDF an', async ({ page }) => {
  await vorbereiten(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  let gesendet: any = null;
  const zeile = (pos: number, datum: string, betrag: number, text: string, alsBeleg = false) => ({ pos, datum, betrag, text, blatt: 1, alsBeleg, treffer: { internenr: [`${pos}`], datum, text, stand: 'sicher', tage: 0 } });
  await page.route(`${F}/auszuege`, (r) => r.fulfill({ json: { hinweise: [], auszuege: [] } }));
  await page.route(`${F}/auszuege/pruefen`, (r) => { gesendet = r.request().postDataJSON(); return r.fulfill({ json: { paperless: true, konten: ['1200'], auszuege: [{ datei: gesendet.dateien[0].datei, erkannt: true, nummer: 2, jahr: 2026, iban: 'DE02', konto: '1200', kontoBekannt: true, von: '2026-01-30', bis: '2026-03-31', endsaldo: 1530.2, fehler: null, vorhanden: false,
    zeilen: [zeile(1, '2026-02-02', 24, 'Anna Beispiel Hallenmiete'), zeile(2, '2026-02-10', -89.9, 'Muster Gartenbau GmbH'), zeile(3, '2026-02-27', -4.3, 'Abschluss lt. Anlage 1', true)] }] } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await page.locator('ui5-button:visible', { hasText: /^Mehr$/ }).first().click();
  await page.locator('ui5-menu-item[text="Kontoauszüge"]').click();
  const dlg = page.locator('ui5-dialog[open][header-text="Kontoauszüge"]');
  await expect(dlg.locator('ui5-button', { hasText: 'Scannen' })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/fi-auszug-ablegen.png' });
  const foto = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 80; c.getContext('2d')!.fillRect(0, 0, 60, 80); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await dlg.locator('input[type=file]').first().setInputFiles([{ name: 'IMG_1.png', mimeType: 'image/png', buffer: foto }, { name: 'IMG_2.png', mimeType: 'image/png', buffer: foto }]);
  await expect(dlg.locator('.fi-n__auszug')).toContainText('3 von 3 zugeordnet', { timeout: 15_000 });
  expect(gesendet.dateien).toHaveLength(1);
  expect(gesendet.dateien[0].datei).toMatch(/^Scan .*\.pdf$/);
  expect(Buffer.from(gesendet.dateien[0].inhalt.split(',').pop(), 'base64').toString('latin1')).toMatch(/^%PDF-/);
});

test('Kontoauszüge: offene Zeilen eines Kontos ohne Bankdatei mit Buchungsvorschlag buchen', async ({ page }) => {
  const gesendet = await vorbereiten(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  const konto = (nr: string, name: string, gruppe: string) => ({ konto: nr, name, kennzahl: gruppe === '1 · Bank' ? 'BA' : null, gruppe, aktiv: true });
  await page.route(`${F}/init*`, (r) => r.fulfill({ json: {
    konten: [konto('1200', 'Volksbank', '1 · Bank'), konto('1210', 'Sparkasse', '1 · Bank'), konto('4970', 'Nebenkosten Geldverkehr', '2 · Aufwand'), konto('8003', 'Hallenmiete', '3 · Erlös')],
    bankkonten: ['1200'], manuellKonten: ['1210'], auszugKonten: ['1200', '1210'], paperless: true, abgeschlossenBis: '2026-11', projekte: [],
  } }));
  await page.route(`${F}/auszuege/offen`, (r) => r.fulfill({ json: { konten: [{ konto: '1200', anzahl: 1 }, { konto: '1210', anzahl: 3 }] } }));
  await page.route(`${F}/auszuege`, (r) => r.fulfill({ json: { hinweise: [], auszuege: [{ id: 7, konto: '1210', nummer: 4, jahr: 2026, von: '2026-10-01', bis: '2026-12-21', endsaldo: 541.5, doc_id: 3501, zeilen: 5,
    offen: [{ pos: 1, datum: '2026-12-01', betrag: -2.5, text: 'Entgeltabrechnung', treffer: null }, { pos: 2, datum: '2026-12-08', betrag: 50, text: 'Anna Beispiel Hallenmiete', treffer: null }, { pos: 3, datum: '2026-12-15', betrag: -20, text: 'Ganz Unbekannt', treffer: null }] }] } }));
  const geladen: string[] = [];
  const pos = (n: number) => ({ auszug: { id: 7, pos: n } });
  await page.route(`${F}/bank/auszug`, (r) => { const { konto } = r.request().postDataJSON(); geladen.push(konto); return r.fulfill({ json: {
    konto, info: 'Kontoauszug 4/2026', iban: null, von: '2026-12-01', bis: '2026-12-21', endsaldo: 541.5, saldoFi: 514, hinweise: [], laeufe: [],
    umsaetze: [umsatz(1, 'Entgeltabrechnung', '', -2.5, { ...pos(1), positionen: [{ gkonto: '4970', betrag: -2.5 }], art: 'regel', herkunft: 'Regel: Entgelt der Bank, der Kontoauszug ist der Beleg' }),
      umsatz(2, 'Anna Beispiel Hallenmiete', 'Zahlungseingang', 50, { ...pos(2), positionen: [{ gkonto: '8003', betrag: 50 }], art: 'historie', herkunft: 'Historie: 2× auf 8003 gebucht' }),
      umsatz(3, 'Ganz Unbekannt', 'Lastschrift', -20, pos(3))] } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi?seite=bank');
  // Konto mit Bankabruf: der Abruf bleibt, die Auszugszeile meldet ein Hinweis
  await expect(page.locator('.fi-n__umsatz')).toHaveCount(3, { timeout: 20_000 });
  await expect(page.getByText('1 Zeile aus einem Kontoauszug ist noch nicht gebucht.')).toBeVisible();
  expect(geladen).toEqual([]);
  await page.locator('ui5-button:visible', { hasText: 'Kontoauszüge' }).click();
  await page.locator('ui5-dialog[open] ui5-button', { hasText: '3 offene Zeilen buchen' }).click();
  await expect(page.locator('.fi-n__umsatz', { hasText: 'Ganz Unbekannt' })).toBeVisible();
  await expect(page.locator('#fi-n-konto')).toContainText('1210 Sparkasse');
  expect(geladen).toEqual(['1210']);
  await expect(page.locator('ui5-button', { hasText: 'Von der Bank abrufen' })).toHaveCount(0);
  await page.locator('.fi-n__umsatz', { hasText: 'Entgeltabrechnung' }).click();
  await expect(page.locator('.fi-n__detail')).toContainText('der Kontoauszug ist der Beleg');
  await page.screenshot({ path: 'test-results/fi-auszug-buchen.png' });
  await page.locator('.fi-n__detail ui5-button', { hasText: 'Passt, weiter' }).click();
  await page.locator('ui5-button', { hasText: '1 Umsatz buchen' }).click();
  await expect.poll(() => gesendet.find((g) => g.url === 'buchen')?.body).toMatchObject({ konto: '1210', modus: 'bank', umsaetze: [{ betrag: -2.5, auszug: { id: 7, pos: 1 } }] });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: 'test-results/fi-auszug-buchen-handy.png' });
});

test('Kontoblätter: Zeitraum und Konten wählen, PDF öffnet sich und führt zurück zur Auswahl', async ({ page }) => {
  await vorbereiten(page);
  await ansicht(page, 'bisher');
  await page.route('**/api/m/tco/fi/kontoblaetter?*', (r) => r.fulfill({ json: { jahre: [2026], konten: [
    { konto: '1200', name: 'Volksbank', gruppe: '1 · Bank-, Kassen- und Kreditkonten', posten: 4 }, { konto: '8003', name: 'Hallenmiete', gruppe: '3 · Erlöskonten', posten: 3 }] } }));
  await page.setViewportSize({ width: 1900, height: 950 });
  await page.goto('/tco/fi');
  await page.getByRole('button', { name: 'Kontoblätter' }).first().click();
  const dialog = page.locator('ui5-dialog[header-text="Kontoblätter als PDF"]');
  await expect(dialog.locator('#fi-kb-konten')).toBeVisible();
  await dialog.getByRole('radio', { name: /Ausführlich/ }).click();
  const anfrage = page.waitForRequest((r) => r.url().includes('/fi/kontoblaetter/pdf'));
  await dialog.getByRole('button', { name: 'PDF anzeigen' }).click();
  expect((await anfrage).url()).toMatch(/konten=1200&fassung=ausfuehrlich/);
  const pdf = page.locator('ui5-dialog[open]').filter({ has: page.getByRole('button', { name: 'Herunterladen' }) });
  await expect(pdf).toBeVisible();
  await pdf.getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog.getByRole('button', { name: 'PDF anzeigen' })).toBeVisible();
});

test('Kontierung ändern: Filter, Rest und Speichern erst bei Soll = Haben mit Grund', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  const gesendet = await vorbereiten(page);
  await page.route(`${F}/buchungen*`, (r) => r.fulfill({ json: { zeilen: [buchung('36712', '2026-12-21', 'Sommerfest Auslagen', -300, { anhaenge: 2, rest: -80 }), buchung('36711', '2026-12-21', 'Energie Saar Abschlag', -310, { anhaenge: 1, rest: 0 })],
    salden: null, rechnungen: [], rgStand: {} } }));
  await page.route(`${F}/kontierung/*`, (r) => r.fulfill({ json: {
    internenr: '36712', datum: '2026-12-21', text: 'Sommerfest Auslagen', belnr: '712', konto: '1200', konto_name: 'Volksbank', eingang: false, betrag: 300, rest: 80, gesperrt: null, stand: 'a'.repeat(64), belege: [3348, 3349],
    positionen: [{ konto: '4900', posnr: 1, betrag: 220, text: 'Getränke', fest: null }],
    konten: [{ konto: '4900', name: 'Aufwendungen', kennzahl: null, gruppe: '2 · Aufwand', aktiv: true }, { konto: '4650', name: 'Bewirtung', kennzahl: null, gruppe: '2 · Aufwand', aktiv: true }],
  } }));
  await page.route(`${F}/kontierung`, (r) => { gesendet.push({ url: 'kontierung', body: r.request().postDataJSON() }); return r.fulfill({ json: { text: 'Kontierung geändert' } }); });
  await ansicht(page, 'neu');
  await page.goto('/tco/fi');
  await expect(page.locator('.fi-n__zeile')).toHaveCount(2, { timeout: 20_000 });
  await page.locator('ui5-segmented-button-item', { hasText: 'Kontierung unvollständig (1)' }).click();
  await expect(page.locator('.fi-n__zeile')).toHaveCount(1);
  await page.locator('.fi-n__haupt').first().click();
  await page.locator('.fi-n__detail ui5-button', { hasText: 'Kontierung ergänzen' }).click();
  const dialog = page.locator('ui5-dialog[open]');
  await expect(dialog).toContainText('80,00');
  const speichern = dialog.locator('ui5-button', { hasText: /^Speichern$/ });
  await expect(speichern).toHaveAttribute('disabled', '');
  await dialog.locator('ui5-button', { hasText: 'Weitere Position über' }).click();
  await expect(dialog).toContainText('Soll = Haben');
  // Rest 0 allein genügt nicht: Konto und Grund fehlen noch
  await expect(speichern).toHaveAttribute('disabled', '');
  await dialog.locator('ui5-combobox').nth(1).locator('input').fill('4650');
  await page.keyboard.press('Enter');
  await dialog.locator('#fi-kontierung-grund').locator('input').fill('Beleg fehlte');
  await expect(speichern).not.toHaveAttribute('disabled', '');
  await speichern.click();
  await expect.poll(() => gesendet.find((g) => g.url === 'kontierung')?.body).toMatchObject({ internenr: '36712', grund: 'Beleg fehlte', positionen: [{ gkonto: '4900', betrag: 220 }, { gkonto: '4650', betrag: 80 }] });
});
