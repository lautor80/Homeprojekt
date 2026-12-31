import { expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Gemeinsame Hilfen der Browser-Tests: Alle Tests laufen gegen ein Portal mit leerer Datenbank. Wer zuerst kommt,
 * richtet Verein und Administrator ein; danach melden sich die Tests als dieser Administrator an.
 */
export const ADMIN = { username: 'admin', password: 'Rauchtest-geheim-2026' };
/** Kennung, die das Portal bei ändernden Anfragen erwartet (Schutz vor fremden Formularen) */
export const kopf = { 'x-portal-request': '1' };

/** Verein und Administrator anlegen – bei einem eingerichteten Portal antwortet der Server ablehnend, das ist hier gleich */
export async function einrichten(request: APIRequestContext) {
  const s = await request.post('/api/setup', { data: { orgName: 'Testverein', username: ADMIN.username, displayName: 'Admin Rauchtest', password: ADMIN.password }, headers: kopf });
  expect([200, 400, 403, 409], `Einrichtung: ${s.status()} ${await s.text()}`).toContain(s.status());
}

/** einrichten (falls nötig) und als Administrator anmelden – die Sitzung gilt danach auch für page.goto */
export async function alsAdminAnmelden(page: Page) {
  await einrichten(page.request);
  const r = await page.request.post('/api/auth/login', { data: ADMIN, headers: kopf });
  expect(r.status(), await r.text()).toBe(200);
}

/** warten, bis eine nachgeladene Seite steht */
export async function seiteFertig(page: Page) {
  await expect(page.locator('.portal-seite-laedt')).toHaveCount(0, { timeout: 20_000 });
}

/** UI5-Eingabefeld füllen (die eigentliche Eingabe steckt im Schatten-DOM) */
export async function eingeben(feld: ReturnType<Page['locator']>, text: string) {
  await feld.locator('input').fill(text);
}

/**
 * Eintrag einer ui5-select wählen. Zeichnet die Seite gerade neu, schließt sich die Liste wieder; dann noch einmal öffnen, statt bis zum
 * Zeitlimit auf den unsichtbaren Eintrag zu warten.
 */
export async function auswaehlen(page: Page, feld: ReturnType<Page['locator']>, text: string | RegExp) {
  await expect(async () => {
    await feld.click({ timeout: 3000 });
    await page.locator('ui5-option:visible, ui5-li:visible', { hasText: text }).first().click({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
}
