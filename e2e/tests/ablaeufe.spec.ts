import { test, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { code, schrittZu } from '../../server/src/zweifaktor';
import { alsAdminAnmelden, eingeben, seiteFertig } from './hilfen';

/**
 * Ablauf-Tests (Portal-Prüfung 08.12.2026, Punkt 8): Bisher prüften die Browser-Tests, ob Seiten aufgehen und wie sie
 * aussehen – nicht, ob ein Ablauf von Anfang bis Ende klappt. Hier laufen Abläufe über die Oberfläche, wie ein Mensch sie
 * klickt, mit mehreren Benutzern in getrennten Browsern:
 *   1. Administrator legt einen Benutzer an → der meldet sich an, muss sein Startkennwort ändern, landet im Portal.
 *   2. Der Benutzer richtet die Zwei-Faktor-Anmeldung ein → Anmeldung mit App-Code und mit Notfallcode →
 *      der Administrator setzt sie zurück → Anmeldung wieder nur mit Kennwort.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts); der Benutzername ist je Lauf neu.
 */
test.describe.configure({ mode: 'serial' });

const BENUTZER = { username: `ablauf${Date.now().toString(36)}`, name: 'Anna Ablauf', start: 'Start-Kennwort-1', neu: 'Eigenes-Kennwort-2' };

/** UI5-Eingabe zu einer Beschriftung im selben Feld (FormFields: Label und Eingabe nebeneinander) */
const feld = (bereich: Locator, beschriftung: string) =>
  bereich.locator(`xpath=.//ui5-label[normalize-space()="${beschriftung}"]/following-sibling::*[self::ui5-input][1]`);

async function neuerBrowser(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  return { page, fehler, schliessen: () => ctx.close() };
}

async function anmeldenUeberOberflaeche(page: Page, kennwort: string) {
  await page.goto('/');
  await eingeben(page.locator('ui5-input[name="username"]'), BENUTZER.username);
  await eingeben(page.locator('ui5-input[name="password"]'), kennwort);
  await page.locator('ui5-button', { hasText: 'Anmelden' }).click();
}

async function benutzermenue(page: Page, eintrag: string) {
  await page.locator('ui5-shellbar ui5-avatar').click();
  await page.locator(`ui5-user-menu-item[text="${eintrag}"]`).click();
}

test('Benutzer anlegen, erste Anmeldung mit Kennwortwechsel', async ({ page, browser }) => {
  await alsAdminAnmelden(page);
  await page.goto('/admin/benutzer');
  await seiteFertig(page);
  await page.locator('ui5-button:visible', { hasText: 'Anlegen' }).last().click();
  const dialog = page.locator('ui5-dialog[open]').first();
  await expect(dialog).toBeVisible();
  await eingeben(feld(dialog, 'Benutzername'), BENUTZER.username);
  await eingeben(feld(dialog, 'Name'), BENUTZER.name);
  await eingeben(feld(dialog, 'Startpasswort (mind. 10 Zeichen)'), BENUTZER.start);
  await dialog.locator('ui5-button', { hasText: 'Sichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[role="gridcell"]', { hasText: BENUTZER.username }).first()).toBeVisible();

  const b = await neuerBrowser(browser);
  await anmeldenUeberOberflaeche(b.page, BENUTZER.start);
  // Startkennwort: erst ein eigenes vergeben
  await expect(b.page.getByText('Bitte vergeben Sie vor der ersten Nutzung ein eigenes Passwort.')).toBeVisible();
  const karte = b.page.locator('.portal-auth__card');
  await eingeben(feld(karte, 'Aktuelles Passwort'), BENUTZER.start);
  await eingeben(feld(karte, 'Neues Passwort (mind. 10 Zeichen)'), BENUTZER.neu);
  await eingeben(feld(karte, 'Neues Passwort wiederholen'), BENUTZER.neu);
  await karte.locator('ui5-button', { hasText: 'Passwort ändern' }).click();
  await expect(b.page.locator('ui5-shellbar')).toBeVisible();
  expect(b.fehler, 'Fehler im Browser').toEqual([]);
  await b.schliessen();
});

test('Zwei-Faktor-Anmeldung einrichten, damit anmelden, zurücksetzen', async ({ page, browser }) => {
  // 1. Benutzer richtet sie im Benutzermenü ein
  const b = await neuerBrowser(browser);
  await anmeldenUeberOberflaeche(b.page, BENUTZER.neu);
  await expect(b.page.locator('ui5-shellbar')).toBeVisible();
  await benutzermenue(b.page, 'Zwei-Faktor-Anmeldung');
  const dlg = b.page.locator('ui5-dialog[open]', { hasText: 'Zwei-Faktor-Anmeldung' });
  await dlg.locator('ui5-button', { hasText: 'Einrichten' }).click();
  await expect(dlg.locator('img[alt="QR-Code für die Authenticator-App"]')).toBeVisible();
  // die „App“: Schlüssel aus der Anzeige zum Abtippen
  const hinweis = await dlg.getByText('Schlüssel von Hand eingeben').innerText();
  const geheimnis = hinweis.split('–').pop()!.replace(/\s/g, '');
  expect(geheimnis).toMatch(/^[A-Z2-7]{32}$/);
  const schritt = schrittZu(Date.now());
  await eingeben(dlg.locator('ui5-input#zf-code'), code(geheimnis, schritt));
  await dlg.locator('ui5-button', { hasText: 'Bestätigen' }).click();
  const liste = dlg.locator('pre');
  await expect(liste).toBeVisible();
  const notfallcodes = (await liste.innerText()).split(/\s+/).filter(Boolean);
  expect(notfallcodes).toHaveLength(10);
  await dlg.locator('ui5-button', { hasText: 'Notiert' }).click();
  await expect(dlg.getByText('Noch 10 von 10 Notfallcodes unbenutzt.')).toBeVisible();
  await b.schliessen();

  // 2. Anmeldung: Kennwort, dann Code aus der App (nächster Zeitschritt – der Code der Einrichtung gilt nur einmal)
  const c = await neuerBrowser(browser);
  await anmeldenUeberOberflaeche(c.page, BENUTZER.neu);
  const codeFeld = c.page.locator('ui5-input[name="code"]');
  await expect(codeFeld).toBeVisible();
  await eingeben(codeFeld, '000000');
  await c.page.locator('ui5-button', { hasText: 'Bestätigen' }).click();
  await expect(c.page.getByText('Der Code stimmt nicht.')).toBeVisible();
  await eingeben(codeFeld, code(geheimnis, schritt + 1));
  await c.page.locator('ui5-button', { hasText: 'Bestätigen' }).click();
  await expect(c.page.locator('ui5-shellbar')).toBeVisible();
  expect(c.fehler, 'Fehler im Browser').toEqual([]);
  await c.schliessen();

  // 3. ohne Handy: Notfallcode; danach der Hinweis
  const d = await neuerBrowser(browser);
  await anmeldenUeberOberflaeche(d.page, BENUTZER.neu);
  await eingeben(d.page.locator('ui5-input[name="code"]'), notfallcodes[0]);
  await d.page.locator('ui5-button', { hasText: 'Bestätigen' }).click();
  await expect(d.page.locator('ui5-shellbar')).toBeVisible();
  await expect(d.page.getByText('Sie haben sich mit einem Notfallcode angemeldet.', { exact: false })).toBeVisible();
  await d.schliessen();

  // 4. Administrator setzt zurück (Spalte 2FA und Knopf im Benutzer-Dialog)
  await alsAdminAnmelden(page);
  await page.goto('/admin/benutzer');
  await seiteFertig(page);
  await page.locator('[role="gridcell"]', { hasText: BENUTZER.username }).first().click();
  const dialog = page.locator('ui5-dialog[open]').first();
  await dialog.locator('ui5-button', { hasText: 'Zwei-Faktor zurücksetzen' }).click();
  const frage = page.locator('ui5-dialog[open]', { hasText: 'Zwei-Faktor-Anmeldung zurücksetzen' });
  await frage.locator('ui5-button', { hasText: 'Zurücksetzen' }).click();
  await expect(page.getByText('Zwei-Faktor-Anmeldung zurückgesetzt.', { exact: false })).toBeVisible();

  // 5. wieder nur mit Kennwort
  const e = await neuerBrowser(browser);
  await anmeldenUeberOberflaeche(e.page, BENUTZER.neu);
  await expect(e.page.locator('ui5-shellbar')).toBeVisible();
  await e.schliessen();
});
