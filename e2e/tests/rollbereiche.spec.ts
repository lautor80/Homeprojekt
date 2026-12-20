import { test, expect, type Page } from '@playwright/test';
import { kopf, alsAdminAnmelden, seiteFertig } from './hilfen';

/**
 * Nur ein Rollbereich je Reiter (20.12.2026): Der Belegungskalender der Platzverwaltung war am Rechner höher als der Platz im
 * Reiter – Reiter und Kalender rollten beide, zwei Scrollbalken übereinander. Geprüft wird: Kein Rollbereich (overflow auto/scroll
 * mit Überstand, auch im Schatten-DOM) liegt in einem anderen; die Seitennavigation links zählt nicht.
 */

test.beforeEach(async ({ page }) => {
  await alsAdminAnmelden(page);
});

/** Rollbereiche mit Überstand, die in einem anderen solchen Rollbereich stecken (Paare „außen > innen“) */
const verschachtelt = (page: Page) => page.evaluate(() => {
  const rollt = (el: Element) => { const s = getComputedStyle(el); return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1; };
  const name = (el: Element) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className || '').split(' ')[0]}`;
  const paare: string[] = [];
  const gang = (wurzel: Document | ShadowRoot) => {
    for (const el of Array.from(wurzel.querySelectorAll('*'))) {
      if (el.closest('ui5-side-navigation') || name(el).includes('ui5-sn')) continue;
      if (rollt(el)) {
        // nächster rollender Vorfahre so, wie er dargestellt wird: über Slots (Inhalt eines Reiters) und Schatten-Grenzen hinweg
        const hoch = (n: Node): Node | null => (n as Element).assignedSlot ?? (n instanceof ShadowRoot ? n.host : n.parentNode);
        let p: Node | null = hoch(el);
        while (p) {
          if (p instanceof Element && rollt(p) && !name(p).includes('ui5-sn')) { paare.push(`${name(p)} > ${name(el)}`); break; }
          p = hoch(p);
        }
      }
      if (el.shadowRoot) gang(el.shadowRoot);
    }
  };
  gang(document);
  return paare;
});

test('Platzverwaltung Belegung: nur der Kalender rollt, nicht zusätzlich der Reiter', async ({ page }) => {
  for (let i = 1; i <= 4; i++) {
    const r = await page.request.post('/api/m/tco/platz/admin/plaetze', {
      headers: kopf,
      data: {
        name: `Rollplatz ${i}`, art: 'FREI', aliase: '', sort: 90 + i, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
        zeit_von: '07:00', zeit_bis: '23:00', raster: 30, dauer_min: 60, dauer_max: 120, vorlauf_min: 0, vorlauf_max: 14, storno_frist: 24,
        max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
      },
    });
    expect([200, 400, 409], await r.text()).toContain(r.status());
  }
  for (const [breite, hoehe] of [[1440, 900], [1280, 720]]) {
    await page.setViewportSize({ width: breite, height: hoehe });
    await page.goto('/tco/platzverwaltung?tab=belegung');
    await seiteFertig(page);
    await expect(page.locator('.portal-pb__scroll')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await verschachtelt(page), `${breite}×${hoehe}`).toEqual([]);
  }
});
