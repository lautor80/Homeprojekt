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
    // nur ein PDF da: der Hinweis öffnet direkt die Anleitung in ihrem eigenen, schließbaren Dialog (kein neuer Tab)
    await hinweis.locator('ui5-button', { hasText: 'Anleitung öffnen' }).click();
    const pdfDialog = page.locator('ui5-dialog[open][header-text="Anleitung: Rollen pflegen"]');
    await expect(pdfDialog.locator('iframe, .portal-pdf')).toHaveCount(1);
    await pdfDialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);

    // einmal gesehen: nach dem Neuladen kein Hinweis mehr, die Hilfe bleibt über das Fragezeichen erreichbar
    await page.reload();
    await seiteFertig(page);
    await expect(page.locator('ui5-message-strip.portal-hilfe-hinweis')).toHaveCount(0);
    await page.locator('ui5-shellbar ui5-button[data-ui5-stable="hilfe"]').click();
    // die App hat ein Kapitel im Anwenderhandbuch: das Fragezeichen zeigt es, die Anleitung ist von dort erreichbar
    const kapitelDialog = page.locator('ui5-dialog[open][header-text="Hilfe: Benutzer und Rollen"]');
    await kapitelDialog.locator('ui5-button', { hasText: 'Anleitung ansehen' }).click();
    const hilfeDialog = page.locator('ui5-dialog[open]:not([header-text="Hilfe: Benutzer und Rollen"])');
    await expect(hilfeDialog).toContainText('Rollen pflegen');
    // Video und Anleitung getrennt: die Anleitung liegt als eigener Dialog darüber, Schließen führt zur Hilfe zurück
    await hilfeDialog.locator('ui5-button', { hasText: 'Anleitung (PDF)' }).click();
    await expect(pdfDialog.locator('iframe, .portal-pdf')).toHaveCount(1);
    await pdfDialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    await expect(pdfDialog).toHaveCount(0);
    await expect(page.locator('ui5-dialog[open]')).toHaveCount(1);
    await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Schließen' }).click();

    // App „Hilfe und Videos“: je Eintrag eigene Knöpfe für Video und Anleitung – hier nur die Anleitung
    await page.goto('/hilfe');
    await seiteFertig(page);
    const kachel = page.locator(`[data-hilfe-id="${id}"]`);
    await expect(kachel.locator('ui5-button', { hasText: 'Anleitung (PDF)' })).toBeVisible();
    await expect(kachel.locator('ui5-button', { hasText: 'Video ansehen' })).toHaveCount(0);
    await kachel.locator('ui5-button', { hasText: 'Anleitung (PDF)' }).click();
    await expect(pdfDialog.locator('iframe, .portal-pdf')).toHaveCount(1);
    await pdfDialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    await expect(page.locator('ui5-dialog[open]')).toHaveCount(0);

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
    // PDF im eigenen, schließbaren Dialog über der Glocke – nicht im neuen Tab
    await dialog.locator('ui5-button', { hasText: 'PDF öffnen' }).click();
    const pdfDialog = page.locator('ui5-dialog[open][header-text="Infoblatt Wintertraining"]');
    await expect(pdfDialog.locator('iframe, .portal-pdf')).toHaveCount(1);
    await pdfDialog.locator('ui5-button', { hasText: 'Schließen' }).click();
    await expect(pdfDialog).toHaveCount(0);
    await page.locator('ui5-dialog[open] ui5-button', { hasText: 'Schließen' }).click();
    // gelesen: die Glocke ist wieder normal
    await allesLesen();
    expect(fehler).toEqual([]);
  } finally {
    await page.request.delete(`/api/hilfe/neuigkeiten/${id}`, { headers: kopf });
  }
});

test('Vereinsdokumente: eigener Bereich in „Hilfe und Videos“, nicht am Fragezeichen der App', async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('portal.neuigkeiten.gezeigt', '1'); } catch { /* egal */ } });
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message.split('\n')[0]));
  await alsAdminAnmelden(page);
  const neu = await page.request.post('/api/hilfe/videos', { data: { titel: 'Satzung des Vereins', art: 'dokument', pfade: ['/admin/rollen'] }, headers: kopf });
  expect(neu.status(), await neu.text()).toBe(200);
  const id = (await neu.json()).id as number;
  const hoch = await page.request.put(`/api/hilfe/videos/${id}/anleitung`, { data: PDF, headers: { ...kopf, 'content-type': 'application/pdf', 'x-dateiname': 'Satzung.pdf' } });
  expect(hoch.status(), await hoch.text()).toBe(200);
  try {
    await page.goto('/hilfe');
    await seiteFertig(page);
    const bereich = page.locator('[data-bereich="vereinsdokumente"]');
    await expect(bereich).toContainText('Vereinsdokumente');
    await bereich.locator(`[data-hilfe-id="${id}"] ui5-button`, { hasText: 'Öffnen (PDF)' }).click();
    const dialog = page.locator('ui5-dialog[open][header-text="Satzung des Vereins"]');
    await expect(dialog.locator('iframe, .portal-pdf')).toHaveCount(1);
    await dialog.locator('ui5-button', { hasText: 'Schließen' }).click();

    // einzeln ausgeblendet: nicht mehr in „Hilfe und Videos“, nur noch in der Pflege
    const aus = await page.request.put(`/api/hilfe/videos/${id}/ausgeblendet`, { data: { ausgeblendet: true }, headers: kopf });
    expect(aus.status(), await aus.text()).toBe(200);
    await page.reload();
    await seiteFertig(page);
    await expect(page.locator(`[data-hilfe-id="${id}"]`)).toHaveCount(0);

    // in der App selbst kein Hilfe-Eintrag dafür: das Fragezeichen zeigt nur das Kapitel des Handbuchs, ohne die Satzung
    await page.goto('/admin/rollen');
    await seiteFertig(page);
    await expect(page.locator('ui5-message-strip.portal-hilfe-hinweis')).toHaveCount(0);
    await page.locator('ui5-shellbar ui5-button[data-ui5-stable="hilfe"]').click();
    const kapitelDialog = page.locator('ui5-dialog[open][header-text="Hilfe: Benutzer und Rollen"]');
    await expect(kapitelDialog).toContainText('Rollenmatrix');
    await expect(kapitelDialog).not.toContainText('Satzung');
    await expect(kapitelDialog.locator('ui5-button', { hasText: /Anleitung ansehen|Erklärvideo ansehen/ })).toHaveCount(0);
    expect(fehler).toEqual([]);
  } finally {
    await page.request.delete(`/api/hilfe/videos/${id}`, { headers: kopf });
  }
});
