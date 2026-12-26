import { test, expect, type Page, type Route } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Euroflex, Ablage im Hintergrund: Die Übergabe an Paperless dauert einige Sekunden. Wer währenddessen schon die nächste E-Mail
 * bearbeitet, bleibt in seiner Maske – die fertige Ablage darf weder den Dialog schließen noch Eingaben verwerfen
 * (modules/transport/web/eingang/VorschlagDialog.tsx, Posteingang.tsx). Die Daten kommen aus Antworten des Tests.
 */
const M = '**/api/m/transport';
const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const auftrag = (nr: string) => ({
  auftragsnr: nr, kennzeichen: 'WND-X 1', art: 'Fracht', anlagedatum: '2026-12-01', kunde: 'Muster GmbH', unternehmer: 'Adler', route: 'A → B',
  ladedatum: '2026-12-02', ek: 100, vk: 80, betrag: 119, netto: 100, faktura: null, fakturadatum: null, status: 'Offen', dokFehlen: false,
  fahrten: 1, unternehmerNamen: 'Adler', abgeschlossenAm: null, abgeschlossenGrund: null,
});

/** zwei Aufträge mit je einer E-Mail (11 und 12, je zwei Dateien); die Ablage von E-Mail 11 wartet, bis der Test sie freigibt */
async function vorbereiten(page: Page) {
  const status: Record<number, string> = { 11: 'pruefen', 12: 'pruefen' };
  const nr = (id: number) => `2026_10${id}`;
  const zeile = (id: number) => ({
    id, von: `dispo${id}@adler.example`, von_name: `Absender ${id}`, betreff: `Beleg ${id}`, datum: '2026-12-20T08:00:00Z', status: status[id],
    auftragsnr: nr(id), punkte: 95, anzahl_dokumente: 2, vorgemerkt: false, firmierung: null, postfach: null,
  });
  const inAnsicht = (s: string) => [11, 12].filter((id) => status[id] === s);
  let freigeben!: (fehler?: string) => void;
  const frei = new Promise<string | undefined>((ok) => { freigeben = ok; });

  await alsAdminAnmelden(page);
  await page.route(`${M}/auftraege`, (r) => json(r, [auftrag(nr(11)), auftrag(nr(12))]));
  await page.route(`${M}/auftraege?*`, (r) => json(r, [auftrag(nr(11)), auftrag(nr(12))]));
  await page.route(`${M}/eingang/vorschlaege`, (r) => json(r, { vorschlaege: inAnsicht('pruefen').map(zeile), schwelle: 80, ablageziel: 'paperless' }));
  await page.route(`${M}/eingang/vorgaenge?*`, (r) => json(r, {
    vorgaenge: inAnsicht(new URL(r.request().url()).searchParams.get('status') ?? '').map(zeile), schwelle: 80, ablageziel: 'paperless',
  }));
  await page.route(/\/eingang\/vorgaenge\/\d+$/, (r) => {
    const id = Number(r.request().url().split('/').pop());
    const dok = (n: number, datei: string) => ({
      id: id * 10 + n, datei, mime: 'application/pdf', groesse: 1000, art: 'anhang', status: status[id] === 'pruefen' ? 'neu' : 'abgelegt', ziel: null, vorhanden: true,
    });
    return json(r, { ...zeile(id), schwelle: 80, ablageziel: 'paperless', kandidaten: [], begruendung: [], dokumente: [dok(1, `CMR_${id}.pdf`), dok(2, `Logo_${id}.pdf`)] });
  });
  await page.route(/\/eingang\/vorgaenge\/11\/ablegen$/, async (r) => {
    const fehler = await frei;
    if (fehler) return json(r, { message: fehler }, 502);
    status[11] = 'abgelegt';
    return json(r, { status: 'abgelegt', text: 'Auftrag 2026_1011: 2 in Paperless abgelegt.' });
  });
  return { freigeben, nr };
}

const ablegen = (page: Page) => page.locator('ui5-button', { hasText: 'Ablage in Paperless' }).click();
const haken = (page: Page, datei: string) => page.locator(`ui5-checkbox[accessible-name="${datei} ablegen"]`);

/** Auftrag 11 ablegen lassen, Dialog schließen, Auftrag 12 öffnen und dort eine Datei abwählen */
async function zweitenAuftragBearbeiten(page: Page) {
  await page.goto('/transport/auftraege');
  const marken = page.locator('.ef-vorschlag-marke');
  await expect(marken).toHaveCount(2);
  await marken.nth(0).click();
  await expect(page.getByText('CMR_11.pdf')).toBeVisible();
  await ablegen(page);
  await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Schließen' }).click();
  await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);
  await marken.nth(1).click();
  await expect(page.getByText('CMR_12.pdf')).toBeVisible();
  await haken(page, 'Logo_12.pdf').click();
  await expect(haken(page, 'Logo_12.pdf')).not.toHaveAttribute('checked');
}

test('Auftragsliste: fertige Ablage lässt den Dialog des nächsten Auftrags offen', async ({ page }) => {
  const { freigeben } = await vorbereiten(page);
  await zweitenAuftragBearbeiten(page);
  freigeben();
  await expect(page.getByText('2 in Paperless abgelegt')).toBeVisible();
  await expect(page.locator('.ef-vorschlag-marke')).toHaveCount(1); // Liste der Vorschläge ist neu geladen
  await expect(page.locator('ui5-dialog[open]')).toHaveAttribute('header-text', /2026_1012/);
  await expect(haken(page, 'Logo_12.pdf')).not.toHaveAttribute('checked');
});

test('Auftragsliste: scheitert die Ablage im Hintergrund, steht der Fehler in der Liste', async ({ page }) => {
  const { freigeben } = await vorbereiten(page);
  await zweitenAuftragBearbeiten(page);
  freigeben('Paperless ist nicht erreichbar');
  await expect(page.locator('ui5-message-strip', { hasText: '„Beleg 11“: Paperless ist nicht erreichbar' })).toHaveCount(1);
  await expect(page.locator('ui5-dialog[open]')).toHaveAttribute('header-text', /2026_1012/);
});

test('Prüfliste: fertige Ablage wechselt weder die E-Mail noch die Ansicht', async ({ page }) => {
  const { freigeben } = await vorbereiten(page);
  await page.goto('/transport/posteingang');
  await page.locator('ui5-tabcontainer').getByRole('tab', { name: 'Prüfliste' }).click();
  await page.getByRole('button', { name: /Beleg 11/ }).click();
  await expect(page.getByText('CMR_11.pdf')).toBeVisible();
  await ablegen(page);
  await page.getByRole('button', { name: /Beleg 12/ }).click();
  await expect(page.getByText('CMR_12.pdf')).toBeVisible();
  await haken(page, 'Logo_12.pdf').click();
  await page.locator('ui5-segmented-button-item', { hasText: 'Fehler' }).click();
  await expect(page.getByText('Keine E-Mails mit Fehler.')).toBeVisible();
  freigeben();
  await expect(page.getByText('2 in Paperless abgelegt')).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByText('Keine E-Mails mit Fehler.')).toBeVisible();
});
