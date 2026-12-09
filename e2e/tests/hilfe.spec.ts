import { test, expect } from '@playwright/test';
import { alsAdminAnmelden, kopf, seiteFertig } from './hilfen';

/**
 * Hilfe gut sichtbar (08.12.2026, docs/portal/hilfe-und-neuigkeiten.md): Anleitung als PDF zu einer App, Band auf der
 * Startseite, Hinweis beim ersten Öffnen der App (einmal je Benutzer) und das Fragezeichen in der Kopfzeile.
 * Läuft mit leerer Datenbank (siehe rauchtest.spec.ts); der Eintrag gehört zu „Rollen“ und wird am Ende gelöscht.
 */
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32), Buffer.from('%%EOF')]);

test('Hilfe: PDF-Anleitung, Startseite, Hinweis beim ersten Öffnen, Fragezeichen in der Kopfzeile', async ({ page }) => {
  // der Hinweis ist für Menschen – in Browsertests (navigator.webdriver) bleibt er sonst aus
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    try { sessionStorage.setItem('portal.neuigkeiten.gezeigt', '1'); } catch { /* egal */ }
  });
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  await alsAdminAnmelden(page);
  const neu = await page.request.post('/api/hilfe/videos', { data: { titel: 'Rollen pflegen', pfade: ['/admin/rollen'] }, headers: kopf });
  expect(neu.status(), await neu.text()).toBe(200);
  const id = (await neu.json()).id as number;
  const hoch = await page.request.put(`/api/hilfe/videos/${id}/anleitung`, { data: PDF, headers: { ...kopf, 'content-type': 'application/pdf', 'x-dateiname': 'Rollen.pdf' } });
  expect(hoch.status(), await hoch.text()).toBe(200);

  try {
    await page.goto('/');
    await seiteFertig(page);
    await expect(page.locator('.portal-start-hilfe')).toContainText('Erklärvideos und Anleitungen');

    await page.goto('/admin/rollen');
    await seiteFertig(page);
    const hinweis = page.locator('ui5-message-strip.portal-hilfe-hinweis');
    await expect(hinweis).toContainText('Neu hier?');
    await hinweis.locator('ui5-button', { hasText: 'Anleitung öffnen' }).click();
    const dialog = page.locator('ui5-dialog[open]');
    await expect(dialog).toContainText('Rollen pflegen');
    await expect(dialog.locator('ui5-button', { hasText: 'Anleitung (PDF)' })).toBeVisible();
    await dialog.locator('ui5-button', { hasText: 'Schließen' }).click();

    // einmal gesehen: nach dem Neuladen kein Hinweis mehr, die Hilfe bleibt über das Fragezeichen erreichbar
    await page.reload();
    await seiteFertig(page);
    await expect(page.locator('ui5-message-strip.portal-hilfe-hinweis')).toHaveCount(0);
    await page.locator('ui5-shellbar ui5-button[data-ui5-stable="hilfe"]').click();
    await expect(page.locator('ui5-dialog[open]')).toContainText('Rollen pflegen');

    const pdf = await page.request.get(`/api/hilfe/videos/${id}/anleitung`);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect(fehler).toEqual([]);
  } finally {
    await page.request.delete(`/api/hilfe/videos/${id}`, { headers: kopf });
  }
});

test('Was ist neu: Glocke leuchtet rot bei Ungelesenem, Neuigkeit mit PDF', async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('portal.neuigkeiten.gezeigt', '1'); } catch { /* egal */ } });
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  await alsAdminAnmelden(page);
  // alles bisher Erschienene gilt als gelesen – dann ist nur die neue Neuigkeit ungelesen
  await page.goto('/');
  await seiteFertig(page);
  const glocke = page.locator('ui5-shellbar .ui5-shellbar-bell-button');
  // die Versionsliste (neue Apps) kommt erst 1,5 s nach dem Start – so lange lesen, bis die Glocke ruhig bleibt
  const allesLesen = () => expect(async () => {
    await page.waitForTimeout(2000);
    if (await page.locator('ui5-shellbar[data-neu]').count()) {
      await glocke.click();
      await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Schließen' }).click();
    }
    await expect(page.locator('ui5-shellbar[data-neu]')).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await allesLesen();
  const neu = await page.request.post('/api/hilfe/neuigkeiten', { data: { titel: 'Infoblatt Wintertraining', datum: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) }, headers: kopf });
  expect(neu.status(), await neu.text()).toBe(200);
  const id = (await neu.json()).id as number;
  const hoch = await page.request.put(`/api/hilfe/neuigkeiten/${id}/pdf`, { data: PDF, headers: { ...kopf, 'content-type': 'application/pdf', 'x-dateiname': 'Wintertraining.pdf' } });
  expect(hoch.status(), await hoch.text()).toBe(200);

  try {
    await page.reload();
    await seiteFertig(page);
    await expect(page.locator('ui5-shellbar[data-neu]')).toHaveCount(1);
    await expect(glocke).toHaveCSS('animation-name', 'portal-glocke');
    await glocke.click();
    const dialog = page.locator('ui5-dialog[open]');
    await expect(dialog).toContainText('Infoblatt Wintertraining');
    await expect(dialog.locator('ui5-link', { hasText: 'PDF öffnen' })).toHaveAttribute('href', `/api/hilfe/neuigkeiten/${id}/pdf`);
    await dialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    // gelesen: die Glocke ist wieder normal
    await allesLesen();
    expect(fehler).toEqual([]);
  } finally {
    await page.request.delete(`/api/hilfe/neuigkeiten/${id}`, { headers: kopf });
  }
});
