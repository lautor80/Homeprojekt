import { test, expect } from '@playwright/test';
import { alsAdminAnmelden, kopf, seiteFertig } from './hilfen';

/**
 * Vorstandssitzung (22.12.2026): „Details ausblenden“ nimmt die linke Seite (Veranstaltung, Teilnehmer, Anlagen …) weg, die
 * Tagesordnung bekommt die ganze Breite. Die Wahl bleibt auf dem Gerät gemerkt; der Knopf ist immer erreichbar.
 */
test('Vorstandssitzung: linke Seite aus- und einblenden, Wahl bleibt gemerkt', async ({ page }) => {
  await alsAdminAnmelden(page);
  const r = await page.request.post('/api/m/tco/vorstand/sitzungen', { headers: kopf, data: { titel: 'Sitzung Detailseite', datum: '2027-02-10', beginn: '19:00', ende: '21:00' } });
  expect(r.status(), await r.text()).toBe(200);
  const { id } = await r.json() as { id: number };
  const links = page.locator('.portal-vs__links');
  const rechts = page.locator('.portal-vs__rechts');
  const breite = async () => (await rechts.boundingBox())!.width;
  const knopf = (text: string) => page.locator('.portal-vs__statuszeile ui5-button', { hasText: text });
  try {
    for (const [b, h] of [[1280, 720], [1024, 768], [375, 760]]) {
      await page.setViewportSize({ width: b, height: h });
      await page.goto(`/tco/vorstand/${id}`);
      await seiteFertig(page);
      await expect(links, `${b}: zu Beginn offen`).toBeVisible();
      const vorher = await breite();

      await knopf('Details ausblenden').click();
      await expect(links).toBeHidden();
      if (b > 900) expect(await breite(), `${b}: Tagesordnung breiter`).toBeGreaterThan(vorher + 250);
      await expect(rechts, `${b}: Tagesordnung ohne Scrollen da`).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${b}: kein Überlauf`).toBeLessThanOrEqual(0);

      await page.reload();
      await seiteFertig(page);
      await expect(rechts).toBeVisible();
      await expect(links, `${b}: nach dem Neuladen weiter ausgeblendet`).toBeHidden();

      await knopf('Details einblenden').click();
      await expect(links).toBeVisible();
      expect(Math.abs(await breite() - vorher), `${b}: wieder wie vorher`).toBeLessThanOrEqual(2);
    }
  } finally {
    await page.request.delete(`/api/m/tco/vorstand/sitzungen/${id}`, { headers: kopf });
  }
});
