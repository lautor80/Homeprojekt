import { test, expect, type Page } from '@playwright/test';

/**
 * Darstellung auf dem Handy (Geräte-Prüfung 08.12.2026, zentrale Regeln in web/src/styles.css „Geräte“):
 *   - Seitentitel eine Stufe kleiner (bricht nicht mehr mitten im Wort um),
 *   - Umschalter (SegmentedButton) zeigen ihren vollen Text statt „Mitglied…“,
 *   - Kennzahl-Kacheln (--portal-kennzahl-spalten, hier im Verzehrbuch) stehen zu zweit nebeneinander, am Rechner mehrere in einer Reihe,
 *   - Seiteninhalt hat einen Rand und klebt nicht am Bildschirmrand.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts).
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };
const HANDY = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

async function oeffnen(page: Page, pfad: string) {
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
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
