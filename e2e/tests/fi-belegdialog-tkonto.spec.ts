import { test, expect } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * T-Konto im Dialog „Belege zu Buchung“ (Benutzer, 31.12.2026: „Zeige hier auch das T-Konto“): Unter den Buchungsdaten steht der
 * Buchungssatz mit Soll und Haben. Die Antworten des Servers sind nachgestellt – die Testdatenbank ist leer.
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const NR = '0000036781';
const TEXT = 'TCO-OZ-000010 Online SumUp: Vorkasse Halle Anna Becker';

test('Belegdialog: Handy zeigt das T-Konto der Buchung', async ({ page }) => {
  await alsAdminAnmelden(page);
  await page.route('**/api/m/tco/fi/buchungen*', (route) => route.fulfill({
    json: {
      zeilen: [{
        key: NR, internenr: NR, konto: '1360', posnr: 0, datum: '2026-12-31', text: TEXT, betrag: 24, gkonto: '8003', gkontoName: 'HALLENMIETE', kontoName: 'GELDTRANSIT',
        belnr: '816', rgnr_txt: null, split: null, anhaenge: 1, notizen: 0, letzteNotiz: null, storniert: null, stornoZu: null, sammel: 0,
        rechnungMoeglich: false, rechnungen: [], rechnungFrei: false, gegen: 2, projekt: null,
      }],
      salden: null, rechnungen: [], rgStand: {},
    },
  }));
  await page.route(`**/api/m/tco/fi/buchung/${NR}`, (route) => route.fulfill({
    json: {
      internenr: NR, belege: [3501], storniertDurch: null, rechnungen: [], notizen: [], objekte: [], projekt: null, keinBeleg: null, auszuege: [],
      zeilen: [{ konto: '1360', konto_name: 'GELDTRANSIT', posnr: 0, datum: '2026-12-31', text: TEXT, betrag: 24, gkonto: '8003', belnr: '816', rgnr_txt: null }],
    },
  }));
  await page.route(`**/api/m/tco/fi/tkonten?internenr=${NR}`, (route) => route.fulfill({
    json: {
      konten: [],
      satz: {
        internenr: NR, datum: '2026-12-31', belnr: '816', anhaenge: 1, storniert: null, stornoZu: null, summeSoll: 24, summeHaben: 24, ausgeglichen: true,
        soll: [{ konto: '1360', name: 'GELDTRANSIT', posnr: 0, text: TEXT, betrag: 24 }],
        haben: [{ konto: '8003', name: 'HALLENMIETE', posnr: 0, text: TEXT, betrag: 20 }, { konto: '8009', name: 'WINTERRUNDE', posnr: 1, text: 'Winterhallenrunde Rest', betrag: 4 }],
      },
    },
  }));
  await page.route('**/api/m/tco/fi/belege/3501/notizen', (route) => route.fulfill({ json: { notizen: [], url: 'https://paperless.example' } }));
  await page.goto('/tco/fi');
  await seiteFertig(page);
  await page.locator('.fi-karte ui5-button').filter({ hasText: 'Beleg' }).first().click();
  const t = page.getByTestId('beleg-tkonto');
  await expect(t).toContainText('1360 GELDTRANSIT');
  await expect(t).toContainText('8003 HALLENMIETE');
  await expect(t).toContainText('Winterhallenrunde Rest');
  // der Buchungstext steht schon darüber und wird im T nicht wiederholt
  await expect(t).not.toContainText(TEXT);
  // nichts ragt über den Bildschirm
  const rechts = await t.locator('*').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)));
  expect(rechts).toBeLessThanOrEqual(390);
});
