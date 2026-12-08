import { test, expect } from '@playwright/test';

/**
 * Zeilenhöhe nach dem Inhalt (ResponsiveTable → ZeilenTabelle): Mit der kompakten Dichte am Rechner sind Zeilen 32 px hoch.
 * Zellen mit umbrechendem Text (hier Beschlüsse der Vorstandssitzungen: langer Beschlusstext, „Sitzung“ zweizeilig) wurden
 * abgeschnitten und liefen in die nächste Zeile. Jetzt wächst die Zeile, bis nichts mehr abgeschnitten ist.
 * Die Beschlüsse kommen aus einer nachgestellten Antwort des Servers (leere Datenbank).
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };
const LANG = 'Der Verein übernimmt ab diesem Winter nur noch die Kosten für die Bälle. Die Kosten für die Spieltage müssen von den Spielern gezahlt werden. Modus Zahlung an den Verein jeweils im Dezember und April gesammelt an den TCO.';

test('Beschlüsse: zweizeilige Zellen werden nicht abgeschnitten, einzeilige Tabellen bleiben kompakt', async ({ page }) => {
  await page.request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  expect((await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf })).status()).toBe(200);
  const zeile = (nr: number, text: string) => ({
    id: nr, nr: `B 2026/00${nr}`, text, ja: 7, nein: 0, enthaltung: 0, ergebnis: 'ANGENOMMEN',
    sitzung_id: 1, sitzung_nr: 'VS 2026/04', sitzung_titel: 'Sitzung', datum: '2026-08-13', top: 'Winterhallenrunde',
  });
  await page.route('**/api/m/tco/vorstand/beschluesse**', (r) => r.fulfill({ json: { beschluesse: [zeile(7, LANG), zeile(6, 'Kurz.')] } }));
  await page.goto('/tco/vorstand?tab=beschluesse');
  const zelle = page.locator('[role="gridcell"]', { hasText: 'Der Verein übernimmt' }).first();
  await expect(zelle).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => zelle.evaluate((z) => z.scrollHeight - z.clientHeight), { message: 'Text in der Zelle abgeschnitten' }).toBeLessThanOrEqual(1);
  const sitzung = page.locator('[role="gridcell"]', { hasText: 'Winterhallenrunde' }).first();
  expect(await sitzung.evaluate((z) => z.scrollHeight - z.clientHeight), 'Spalte Sitzung abgeschnitten').toBeLessThanOrEqual(1);
  // einzeilige Tabelle (Änderungsbelege) bleibt bei 32 px
  await page.goto('/admin/aenderungsbelege');
  const z = page.locator('[role="row"][aria-rowindex="2"]').first();
  await expect(z).toBeVisible({ timeout: 20_000 });
  expect((await z.boundingBox())!.height).toBeLessThan(36);
});
