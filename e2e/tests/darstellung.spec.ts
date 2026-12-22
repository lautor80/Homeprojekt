import { test, expect, type Page } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Darstellung auf dem Handy (Geräte-Prüfung 08.12.2026, zentrale Regeln in web/src/styles.css „Geräte“):
 *   - Seitentitel eine Stufe kleiner (bricht nicht mehr mitten im Wort um),
 *   - Umschalter (SegmentedButton) zeigen ihren vollen Text statt „Mitglied…“,
 *   - Kennzahl-Kacheln (--portal-kennzahl-spalten, hier im Verzehrbuch) stehen zu zweit nebeneinander, am Rechner mehrere in einer Reihe,
 *   - Seiteninhalt hat einen Rand und klebt nicht am Bildschirmrand.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */
const HANDY = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

async function oeffnen(page: Page, pfad: string) {
  await alsAdminAnmelden(page);
  await page.goto(pfad);
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
}

/** obere Kanten der ersten n Kacheln (gleiche Kante = nebeneinander) */
async function kachelOben(page: Page, sel: string, n: number) {
  const k = page.locator(sel);
  await expect(k.first()).toBeVisible();
  const oben: number[] = [];
  for (let i = 0; i < n; i++) oben.push(Math.round((await k.nth(i).boundingBox())!.y));
  return oben;
}

test.describe('Handy (360 px)', () => {
  test.use(HANDY);

  test('Seitentitel kleiner, Kennzahl-Kacheln zu zweit', async ({ page }) => {
    await oeffnen(page, '/tco/vorstand');
    const titel = page.locator('ui5-dynamic-page-title ui5-title[slot="heading"]').first();
    const groesse = await titel.evaluate((t) => parseFloat(getComputedStyle(t.shadowRoot!.firstElementChild!).fontSize));
    expect(groesse, 'Schriftgröße des Seitentitels').toBeLessThan(24); // Rechner: 24 px (Header2), Handy: Header4
    await oeffnen(page, '/tco/verzehrbuch');
    const [a, b, c] = await kachelOben(page, '.portal-vz__kpi', 3);
    expect(a, 'zwei Kacheln nebeneinander').toBe(b);
    expect(c, 'dritte Kachel in der nächsten Reihe').toBeGreaterThan(a);
  });

  test('Seitentitel über volle Breite, Kennzahlen im Kopf als Raster mit zwei Spalten', async ({ page }) => {
    // 12.12.2026: Knöpfe im Titel drückten „Vorstandssitzungen“ auf einen Buchstaben je Zeile; Kennzahlen standen kreuz und quer
    await oeffnen(page, '/tco/vorstand');
    const titel = page.locator('ui5-dynamic-page-title ui5-title[slot="heading"]').first();
    expect((await titel.boundingBox())!.width, 'Titel hat die volle Breite').toBeGreaterThan(250);
    const knopf = page.locator('ui5-dynamic-page-title ui5-button', { hasText: 'Neue Sitzung' }).first();
    expect((await knopf.boundingBox())!.y, 'Knöpfe unter dem Titel').toBeGreaterThan((await titel.boundingBox())!.y + 10);
    const kpi = page.locator('.portal-filters__kennzahlen > .portal-filter');
    await expect(kpi).toHaveCount(6);
    const b = await Promise.all([0, 1, 2, 3].map(async (i) => (await kpi.nth(i).boundingBox())!));
    expect(Math.round(b[0].y), 'zwei Kennzahlen nebeneinander').toBe(Math.round(b[1].y));
    expect(b[2].y, 'dritte in der nächsten Reihe').toBeGreaterThan(b[0].y);
    expect(Math.round(b[2].x), 'Spalten fluchten').toBe(Math.round(b[0].x));
    expect(Math.round(b[3].x), 'Spalten fluchten').toBe(Math.round(b[1].x));
  });

  test('Umschalter zeigen vollen Text, Inhalt hat Seitenrand', async ({ page }) => {
    await oeffnen(page, '/admin/benutzer');
    const eintraege = page.locator('ui5-segmented-button-item');
    await expect(eintraege.first()).toBeVisible();
    for (const e of await eintraege.all()) {
      const { voll, sichtbar } = await e.evaluate((el) => ({ voll: el.scrollWidth, sichtbar: el.clientWidth }));
      expect(voll, `„${await e.textContent()}“ abgeschnitten`).toBeLessThanOrEqual(sichtbar + 1);
    }
    const suche = page.locator('ui5-input:visible').first();
    expect((await suche.boundingBox())!.x, 'Suchfeld klebt am Rand').toBeGreaterThanOrEqual(12);
  });

  test('Tabellenkarten: Texte stehen untereinander, auch nach dem Vereinskalender', async ({ page }) => {
    // 22.12.2026: Die Route zum Spielort (kalender.css) gestaltete dieselbe Klasse wie die Tabellenkarten (line-height: 0) –
    // nach einem Besuch im Vereinskalender lagen in allen Apps Titel, Beschriftungen und Werte übereinander
    await oeffnen(page, '/tco/kalender');
    await oeffnen(page, '/admin/benutzer');
    const karte = page.locator('.portal-rt__karte', { hasText: 'admin' }).first();
    await expect(karte).toBeVisible();
    const teile = await karte.evaluate((k) => [k.querySelector('.portal-rt__titel'), ...k.querySelectorAll('.portal-rt__label, .portal-rt__wert')]
      .filter((e): e is Element => !!e && !!e.textContent?.trim()).map((e) => ({ text: e.textContent!.trim(), hoehe: e.getBoundingClientRect().height })));
    expect(teile.length).toBeGreaterThan(2);
    for (const t of teile) expect(t.hoehe, `„${t.text}“ ohne Zeilenhöhe – Texte liegen übereinander`).toBeGreaterThan(10);
  });

  test('Reiterinhalt bleibt bildschirmbreit, breite Tabellen rollen in sich', async ({ page }) => {
    // 22.12.2026: Ohne min-width: 0 wuchs der Reiter auf die Breite der Tabelle (Schadensmeldungen 1.600 px) und ragte aus dem Bild
    await oeffnen(page, '/tco/instandhaltung');
    const breite = await page.locator('ui5-tabcontainer').first().evaluate((tc) =>
      Math.max(...[...tc.shadowRoot!.querySelectorAll('.ui5-tc__contentItem')].map((e) => e.getBoundingClientRect().right)));
    expect(breite, 'Reiterinhalt ragt rechts aus dem Bild').toBeLessThanOrEqual(360);
  });

  test('Reiterinhalt rollt nicht selbst (nur die Seite)', async ({ page }) => {
    // Vereinskalender 17.12.2026: Ein Reiter mit eigenem Rollbereich fing auf dem iPhone das Wischen ab – die Seite hing.
    await oeffnen(page, '/tco/kalender');
    const reiter = page.locator('ui5-tabcontainer').first();
    await expect(reiter).toBeVisible();
    const ueberlauf = await reiter.evaluate((tc) => [...tc.shadowRoot!.querySelectorAll('.ui5-tc__contentItem')].map((e) => getComputedStyle(e).overflowY));
    expect(ueberlauf.length).toBeGreaterThan(0);
    for (const o of ueberlauf) expect(o, 'Reiterinhalt als eigener Rollbereich').toBe('visible');
  });
});

test('Rechner (1440 px): Kennzahl-Kacheln in einer Reihe', async ({ page }) => {
  await oeffnen(page, '/tco/verzehrbuch');
  const [a, b, c] = await kachelOben(page, '.portal-vz__kpi', 3);
  expect([b, c]).toEqual([a, a]);
});

/**
 * Tabellen (ResponsiveTable, KARTEN_BIS = 900 px): auf Handy und Tablet hochkant Karten statt einer Tabelle, durch die man
 * seitlich rollen müsste; ab dem Tablet quer die Tabelle. Geprüft an der Benutzerverwaltung (der Administrator ist eine Zeile).
 */
for (const { breite, karten } of [{ breite: 360, karten: true }, { breite: 768, karten: true }, { breite: 1024, karten: false }]) {
  test.describe(`Tabelle bei ${breite} px`, () => {
    test.use({ viewport: { width: breite, height: 900 }, hasTouch: breite < 1024 });
    test(karten ? 'als Karten' : 'als Tabelle', async ({ page }) => {
      await oeffnen(page, '/admin/benutzer');
      const karte = page.locator('.portal-rt__karte', { hasText: 'admin' });
      const tabelle = page.locator('[role="grid"]');
      if (karten) {
        await expect(karte.first()).toBeVisible();
        await expect(tabelle).toHaveCount(0);
      } else {
        await expect(tabelle.first()).toBeVisible();
        await expect(page.locator('.portal-rt__karte')).toHaveCount(0);
      }
    });
  });
}
