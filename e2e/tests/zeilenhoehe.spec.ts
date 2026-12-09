import { test, expect } from '@playwright/test';
import { alsAdminAnmelden } from './hilfen';

/**
 * Zeilenhöhe nach dem Inhalt (ResponsiveTable → ZeilenTabelle): Mit der kompakten Dichte am Rechner sind Zeilen 32 px hoch.
 * Zellen mit umbrechendem Text (hier Beschlüsse der Vorstandssitzungen: langer Beschlusstext, „Sitzung“ zweizeilig) wurden
 * abgeschnitten und liefen in die nächste Zeile. Jetzt wächst die Zeile, bis nichts mehr abgeschnitten ist.
 * Die Beschlüsse kommen aus einer nachgestellten Antwort des Servers (leere Datenbank).
 */
const LANG = 'Der Verein übernimmt ab diesem Winter nur noch die Kosten für die Bälle. Die Kosten für die Spieltage müssen von den Spielern gezahlt werden. Modus Zahlung an den Verein jeweils im Dezember und April gesammelt an den TCO.';

test('Beschlüsse: zweizeilige Zellen werden nicht abgeschnitten, einzeilige Tabellen bleiben kompakt', async ({ page }) => {
  await alsAdminAnmelden(page);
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

/**
 * visibleRowCountMode="Auto" (09.12.2026): Die AnalyticalTable richtet die Zahl der Zeilen nach der Höhe ihres direkten
 * Elternteils. Eine Hülle mit display: contents um die Tabelle (0 px hoch) ließ in der Benutzerliste nur eine Zeile übrig,
 * obwohl 122 Benutzer passten. Die Benutzer kommen aus einer nachgestellten Antwort des Servers.
 */
test('Benutzer: Tabelle mit automatischer Zeilenzahl füllt die Seite', async ({ page }) => {
  await alsAdminAnmelden(page);
  const benutzer = Array.from({ length: 40 }, (_, i) => ({
    id: 1000 + i, username: `nutzer${i}`, displayName: `Nachname${i}, Vorname`, email: `n${i}@beispiel.de`,
    roles: ['MITGLIED'], active: true, zweiFaktor: false, lastLoginAt: null,
  }));
  await page.route('**/api/admin/users', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: benutzer }) : r.fallback()));
  await page.goto('/admin/benutzer');
  await expect(page.locator('[role="gridcell"]', { hasText: 'nutzer0' }).first()).toBeVisible({ timeout: 20_000 });
  // gezeichnete Zeilen zählen nicht (die Tabelle rendert einige mehr als sichtbar) – maßgeblich ist die Höhe des Tabellenkörpers
  const koerper = page.locator('[role="grid"]').first();
  await expect.poll(async () => (await koerper.boundingBox())?.height ?? 0, { message: 'nur eine Zeile sichtbar' }).toBeGreaterThan(10 * 32);
});
