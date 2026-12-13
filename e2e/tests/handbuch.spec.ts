import { test, expect } from '@playwright/test';
import { alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Anwenderhandbuch (13.12.2026, docs/portal/anwenderhandbuch.md): Band in „Hilfe und Videos“, Inhaltsverzeichnis und Kapitel,
 * Skizze „wer ist wann dran“, Knopf „Hilfe“ einer App öffnet ihr Kapitel, Fragezeichen der Kopfzeile, Suche, PDF.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts) als Administrator – er hat alle Apps im Menü.
 */
test('Handbuch: Inhalt, Kapitel mit Skizze, Knopf „Hilfe“ der App, PDF', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  await alsAdminAnmelden(page);

  await page.goto('/hilfe');
  await seiteFertig(page);
  const band = page.locator('[data-bereich="handbuch"]');
  await expect(band).toContainText('Kapitel zu deinen Apps');
  await page.locator('ui5-button', { hasText: 'Handbuch öffnen' }).click();
  await expect(page).toHaveURL(/\/hilfe\/handbuch$/);
  await seiteFertig(page);
  const inhalt = page.locator('nav.portal-hb__inhalt');
  await expect(inhalt).toContainText('Teil 1 · Erste Schritte');
  await expect(inhalt).toContainText('Teil 2 · Mein Bereich');

  // Kapitel aus dem Inhaltsverzeichnis: Schritte, Tabelle und Skizze
  await inhalt.locator('button', { hasText: 'Meine Arbeitsstunden' }).click();
  await expect(page).toHaveURL(/\/hilfe\/handbuch\/tco-meine-arbeitsstunden$/);
  const kapitel = page.locator('article[data-kapitel="tco-meine-arbeitsstunden"]');
  await expect(kapitel.locator('h2')).toHaveText('Meine Arbeitsstunden');
  await expect(kapitel.locator('ol.portal-hb__schritte').first().locator('li')).toHaveCount(6);
  await expect(kapitel.locator('ol.portal-hb__ablauf > li')).toHaveCount(4);
  await expect(kapitel.locator('ol.portal-hb__ablauf')).toContainText('Vorstand');
  await expect(inhalt.locator('button[aria-current="page"]')).toHaveText('Meine Arbeitsstunden');

  // Suche im Inhaltsverzeichnis über Zwischenüberschriften
  await page.locator('ui5-input[placeholder="Im Handbuch suchen"] input').fill('passwort vergessen');
  await expect(inhalt.locator('button')).toHaveCount(1);
  await expect(inhalt.locator('button')).toHaveText('Anmelden und Passwort');

  // PDF des ganzen Handbuchs im eigenen Dialog
  await page.locator('ui5-button', { hasText: 'Als PDF' }).click();
  const pdf = page.locator('ui5-dialog[open][header-text="Anwenderhandbuch"]');
  await expect(pdf.locator('iframe, .portal-pdf')).toHaveCount(1);
  const antwort = await page.request.get('/api/hilfe/handbuch/pdf');
  expect(antwort.status()).toBe(200);
  expect((await antwort.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await pdf.locator('ui5-button', { hasText: 'Schließen' }).click();

  // Knopf „Hilfe“ der App öffnet ihr Kapitel; „Ganzes Handbuch“ springt dorthin
  await page.goto('/tco/meine-arbeitsstunden');
  await seiteFertig(page);
  await page.locator('ui5-button[icon="sys-help"]', { hasText: 'Hilfe' }).click();
  const dialog = page.locator('ui5-dialog[open][header-text="Hilfe: Meine Arbeitsstunden"]');
  await expect(dialog.locator('ol.portal-hb__ablauf > li')).toHaveCount(4);
  await dialog.locator('ui5-button', { hasText: 'Ganzes Handbuch' }).click();
  await expect(page).toHaveURL(/\/hilfe\/handbuch\/tco-meine-arbeitsstunden$/);

  // Fragezeichen in der Kopfzeile zeigt dasselbe Kapitel
  await page.goto('/tco/meine-arbeitsstunden');
  await seiteFertig(page);
  await page.locator('ui5-shellbar ui5-button[data-ui5-stable="hilfe"]').click();
  await expect(page.locator('ui5-dialog[open][header-text="Hilfe: Meine Arbeitsstunden"]')).toHaveCount(1);
  expect(fehler).toEqual([]);
});
