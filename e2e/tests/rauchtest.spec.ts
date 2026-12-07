import { test, expect, type Page } from '@playwright/test';
import { seitenAusQuelltext } from './pfade';

/**
 * Rauchtest im Browser (Prüfung 07.12.2026): Bisher gab es Tests nur für den Server – ob eine Seite im Browser überhaupt
 * aufgeht, prüfte niemand. Dieser Test meldet sich über die Oberfläche an und öffnet danach jede feste Seite des Portals
 * (aus dem Quelltext gelesen, siehe pfade.ts) mit leerer Datenbank. Eine Seite fällt durch, wenn
 *   - im Browser ein Fehler auftritt, den niemand abfängt, oder die Seite selbst abstürzt (Meldung des SeitenRahmens),
 *   - die Oberfläche danach nicht mehr dasteht (Kopfzeile fehlt) oder
 *   - eine Schnittstelle des Portals mit einem Serverfehler (5xx) antwortet.
 * Fachliche Abläufe prüft er nicht.
 */
const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
const kopf = { 'x-portal-request': '1' };

async function anmeldenPerApi(page: Page) {
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
}

test.describe.configure({ mode: 'serial' });

test('Einrichtung, Anmeldung über die Oberfläche, Startseite', async ({ page, request }) => {
  // leere Datenbank: Verein und Administrator anlegen (bei einem zweiten Lauf gegen dasselbe Portal schon geschehen)
  const s = await request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  expect([200, 400, 403, 409], `Einrichtung: ${s.status()} ${await s.text()}`).toContain(s.status());

  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.goto('/');
  // Anmeldeseite: UI5-Felder (die Eingabe steckt im Schatten-DOM des Elements)
  await page.locator('ui5-input[name="username"] input').fill(ADMIN.username);
  await page.locator('ui5-input[type="Password"] input').fill(ADMIN.password);
  await page.locator('ui5-button', { hasText: 'Anmelden' }).click();
  await expect(page.locator('ui5-shellbar')).toBeVisible();
  await expect(page.locator('ui5-side-navigation')).toBeVisible();
  expect(fehler, 'Fehler im Browser').toEqual([]);
});

test('gepackte Auslieferung: Oberfläche kommt mit Brotli oder gzip und darf lange gespeichert werden', async ({ page }) => {
  const skripte: { url: string; kodierung: string | undefined; cache: string | undefined }[] = [];
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (/^\/assets\/index-.*\.js$/.test(u.pathname)) skripte.push({ url: u.pathname, kodierung: r.headers()['content-encoding'], cache: r.headers()['cache-control'] });
  });
  await page.goto('/');
  await expect(page.locator('ui5-input[name="username"]')).toBeVisible();
  expect(skripte.length, 'Hauptskript der Oberfläche nicht geladen').toBeGreaterThan(0);
  for (const sk of skripte) {
    expect(['br', 'gzip'], `${sk.url}: ungepackt ausgeliefert`).toContain(sk.kodierung);
    expect(sk.cache, sk.url).toContain('immutable');
  }
});

test('jede feste Seite öffnet ohne Fehler im Browser und ohne Serverfehler', async ({ page }) => {
  const seiten = seitenAusQuelltext();
  expect(seiten.length, 'Seiten aus dem Quelltext').toBeGreaterThan(40);
  await anmeldenPerApi(page);

  let aktuell = '';
  const befunde: string[] = [];
  page.on('pageerror', (e) => befunde.push(`${aktuell}: Fehler im Browser – ${e.message.split('\n')[0]}`));
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && r.status() >= 500) befunde.push(`${aktuell}: ${r.request().method()} ${u.pathname} antwortet ${r.status()}`);
  });

  for (const seite of seiten) {
    aktuell = seite;
    await page.goto(seite, { waitUntil: 'domcontentloaded' });
    // warten, bis die Seite ihre Daten geholt hat; Seiten mit Dauerabfrage werden nie ganz still – dann nach kurzer Frist weiter
    await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
    const steht = await page.locator('ui5-shellbar, ui5-illustrated-message, ui5-input[name="username"], .portal-center').first().isVisible().catch(() => false);
    if (!steht) befunde.push(`${seite}: Oberfläche steht nicht (weiße Seite)`);
    // nachgeladene Seite: warten, bis sie da ist; ein abgefangener Fehler der Seite (SeitenRahmen) zählt wie ein Absturz
    await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 }).catch(() => befunde.push(`${seite}: Seite lädt nicht zu Ende`));
    const seitenfehler = page.locator('.portal-seitenfehler');
    if (await seitenfehler.count()) befunde.push(`${seite}: Seite zeigt „konnte nicht angezeigt werden“ – ${await seitenfehler.first().getAttribute('data-fehler')}`);
    if (await page.locator('ui5-input[name="username"]').isVisible().catch(() => false)) befunde.push(`${seite}: Anmeldung verloren`);
  }
  const eindeutig = [...new Set(befunde)];
  expect(eindeutig, `\n${eindeutig.join('\n')}\n(${seiten.length} Seiten geprüft)`).toEqual([]);
});
