import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * WhatsApp öffnen (web/src/whatsapp.ts, 24.12.2026): am Rechner startet die installierte App ohne Browserfenster, der Browser
 * ist der Ausweichweg und wird je Gerät gemerkt. Die Antworten des Servers sind nachgestellt; der Start der App wird abgefangen.
 */
const H = '**/api/m/tco/halle';
const WA = 'https://wa.me/491711234567?text=Hallo%20Lena%0ARechnung%202026_131';
const APP = 'whatsapp://send?phone=491711234567&text=Hallo%20Lena%0ARechnung%202026_131';
const rechnung = { rgnr_txt: '2026_131', kunde: 'BRANDT', adrnr: '1', betrag: 42, status: '2', angelegt_am: '2026-12-20', gedruckt: '2026-12-20', versendet: null, bezahlt: null, doknr: '4711', anzahl: 1, gezahlt: 0, offen: 42, aenderbar: false, wiedereroeffnet: false };

async function vorbereiten(page: Page) {
  await alsAdminAnmelden(page);
  // Start der App abfangen: der Testbrowser kennt kein WhatsApp
  await page.addInitScript(() => {
    (window as any).appStarts = [];
    document.addEventListener('click', (e) => {
      const a = e.target as HTMLAnchorElement;
      if (a?.tagName === 'A' && a.href.startsWith('whatsapp:')) { e.preventDefault(); (window as any).appStarts.push(a.href); }
    }, true);
  });
  await page.context().route('https://wa.me/**', (r) => r.fulfill({ contentType: 'text/html', body: 'WhatsApp im Browser' }));
  await page.route(`${H}/import/**`, (r) => r.fulfill({ json: { pruefbar: true, text: '', fehlend: [], stichtag: '2026-12-01' } }));
  await page.route(`${H}/personen*`, (r) => r.fulfill({ json: { gesamtOffen: 42, personen: [{ kunde: 'BRANDT', name: 'Lena Brandt', offeneBuchungen: 0, betragBuchungen: 0, rechnungen: [{ rgnr_txt: '2026_131', status: '2', betrag: 42, offen: 42, versendet: null }], offenRechnungen: 42, betrag: 42, gruppe: '2 Gedruckt', probleme: [] }] } }));
  await page.route(`${H}/person?*`, (r) => r.fulfill({ json: { kunde: 'BRANDT', name: 'Lena Brandt', adrnr: '1', kanal: 'W', rechnungen: [rechnung], buchungen: [], offeneRechnungen: 1, gezahlt: 0, offenRechnungen: 42, betragBuchungen: 0, probleme: [],
    kontakt: { adrnr: '1', anrede: 'Frau', vorname: 'Lena', nachname: 'Brandt', strasse: 'Musterweg 1', plz: '66649', ort: 'Oberthal', email: '', telefon: '', mobil: '491711234567', geschlecht: 'W' } } }));
  await page.route(`${H}/rechnungen/2026_131`, (r) => r.fulfill({ json: { positionen: [] } }));
  await page.route(`${H}/rechnungen/2026_131/paperless`, (r) => r.fulfill({ json: { doknr: '4711', link: null, notizen: [], versionen: [], ansicht: null } }));
  await page.route(`${H}/rechnungen/2026_131/mailtext*`, (r) => r.fulfill({ json: { an: '', mobil: '491711234567', link: null, betreff: '', text: '', whatsapp: 'Hallo Lena,\n\nhier ist deine Hallenrechnung:\n[LINKS]\n\nViele Grüße\nTC Oberthal' } }));
  await page.route(`${H}/whatsapp`, (r) => r.fulfill({ json: { url: WA, links: [{ rgnr: '2026_131', link: 'https://dokumente.example.org/share/2026_131', docId: 4711 }] } }));
}
const appStarts = (page: Page) => page.evaluate(() => (window as any).appStarts as string[]);
const bild = async (page: Page, name: string) => { if (process.env.BILDER) await page.screenshot({ path: `${process.env.BILDER}/${name}.png` }); };

async function rechnungSenden(page: Page) {
  await page.goto('/tco/halle?kunde=BRANDT&rgnr=2026_131');
  await seiteFertig(page);
  await page.getByRole('button', { name: 'Per WhatsApp senden' }).first().click();
  const dialog = page.locator('ui5-dialog[open]');
  await expect(dialog.getByText('2026_131').first()).toBeVisible();
  await dialog.locator('ui5-button', { hasText: 'WhatsApp öffnen' }).click();
  await expect(dialog.getByText('Hast du sie dort gesendet?')).toBeVisible();
  return dialog;
}

test('Hallenrechnung: erst die App ohne Browserfenster, sonst der Browser – die Wahl gilt weiter', async ({ page, context }) => {
  await vorbereiten(page);
  const dialog = await rechnungSenden(page);
  expect(await appStarts(page)).toEqual([APP]);
  expect(context.pages(), 'kein Browserfenster').toHaveLength(1);
  await bild(page, 'halle-whatsapp');

  let [fenster] = await Promise.all([context.waitForEvent('page'), dialog.locator('ui5-button', { hasText: 'Im Browser öffnen' }).click()]);
  await fenster.waitForURL(WA);
  await fenster.close();

  // nächste Rechnung: gleich der Browser
  [fenster] = await Promise.all([context.waitForEvent('page'), rechnungSenden(page)]);
  await fenster.waitForURL(WA);
  await fenster.close();
  expect(await appStarts(page), 'die App bleibt zu').toEqual([]);

  // und wieder zurück zur App
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'In der App öffnen' }).click();
  await expect.poll(() => appStarts(page)).toEqual([APP]);
});

test('Links ohne Dialog: Hinweisleiste mit „Im Browser öffnen“ und zurück', async ({ page, context }) => {
  await vorbereiten(page);
  const zeile = { adrnr: '9900000001', nummer: '1', status: 'NEU', status_txt: 'neu', eingang: '2026-12-20T10:00:00.000Z', vorname: 'Mia', nachname: 'Beispiel', email: '', mobil: '+491711234567', whatsapp: '491711234567',
    alter: 9, gespielt: false, stufe: '1', stufe_txt: 'Anfänger', termine: { tage: ['Mo'], zeiten: ['Nachmittag'] }, erziehungsberechtigt: 'Jana Beispiel', mitteilung: null, einheit1: null, einheit2: null, trainer: null, notiz: null,
    antrag: null, bearbeitet_am: null, bearbeitet_von: null, mitglnrn: '', einheiten: 0, angefangen: null, angefangen_am: null, angebot: null, antrag_nr: null, antrag_status: null, prozess: [] };
  await page.route('**/api/m/tco/schnuppertraining?*', (r) => r.fulfill({ json: { status: { NEU: 'neu' }, stufen: { 1: 'Anfänger' }, einheiten: 2, zeilen: [zeile] } }));
  await page.goto('/tco/schnuppertraining');
  await seiteFertig(page);
  await page.locator('ui5-link', { hasText: 'WhatsApp' }).click();
  await expect.poll(() => appStarts(page)).toEqual(['whatsapp://send?phone=491711234567']);
  expect(context.pages(), 'kein Browserfenster').toHaveLength(1);
  const leiste = page.locator('.portal-whatsapp-leiste');
  await expect(leiste).toContainText('Passiert nichts?');
  await bild(page, 'whatsapp-oeffnen');

  const [fenster] = await Promise.all([context.waitForEvent('page'), leiste.locator('ui5-button', { hasText: 'Im Browser öffnen' }).click()]);
  await fenster.waitForURL('https://wa.me/491711234567');
  await fenster.close();
  await leiste.locator('ui5-button', { hasText: 'Wieder die App verwenden' }).click();
  await expect.poll(() => appStarts(page)).toHaveLength(2);
  await expect(leiste).toHaveCount(0);
});
