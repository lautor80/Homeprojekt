/**
 * WhatsApp öffnen (web/src/whatsapp.ts): am Rechner die installierte App, sonst der Browser – und alle Apps nutzen diesen einen Weg.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { whatsappLink } from '../../modules/tco/server/kommunikation.js';

// die Knöpfe der Hinweisleiste (UI5) brauchen einen Browser – hier zählen nur die Regeln
const quelle = readFileSync(fileURLToPath(new URL('../../web/src/whatsapp.ts', import.meta.url)), 'utf8');
const { transformSync } = await import('esbuild');
const js = transformSync(quelle.replace(/^import '@ui5.*$/gm, ''), { loader: 'ts', format: 'esm' }).code;
const { appAdresse, istMobilgeraet, APP_LAENGE } = await import(`data:text/javascript,${encodeURIComponent(js)}`) as typeof import('../../web/src/whatsapp.js');

test('App-Adresse: Nummer und Text kommen unverändert an', () => {
  const text = 'Hallo Jörg,\nRechnung 2026_131 (42,00 €): https://dms.example.org/share/a?b=1&c=2 + Gruß 🎾';
  const app = appAdresse(whatsappLink('491711234567', text));
  assert.ok(app?.startsWith('whatsapp://send?phone=491711234567&text='));
  assert.equal(decodeURIComponent(app!.split('&text=')[1]), text);
  assert.equal(appAdresse('https://wa.me/491711234567'), 'whatsapp://send?phone=491711234567', 'ohne Text');
});

test('App-Adresse: zu lange Nachrichten und fremde Adressen gehen nicht an die App', () => {
  assert.equal(appAdresse(whatsappLink('491711234567', 'x'.repeat(APP_LAENGE))), null);
  for (const fremd of ['https://example.org/49171', 'javascript:alert(1)', 'https://wa.me/abc', 'https://chat.whatsapp.com/abc']) assert.equal(appAdresse(fremd), null, fremd);
});

test('Handy und Tablet behalten den Weg über das Betriebssystem', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.equal(istMobilgeraet({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)' }), true);
  assert.equal(istMobilgeraet({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9)' }), true);
  assert.equal(istMobilgeraet({ userAgent: mac, maxTouchPoints: 5 }), true, 'iPad');
  assert.equal(istMobilgeraet({ userAgent: mac, maxTouchPoints: 0 }), false);
  assert.equal(istMobilgeraet({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 10 }), false, 'Windows mit Touchscreen');
});

test('Keine App öffnet WhatsApp an whatsapp.ts vorbei', () => {
  for (const ordner of ['modules', 'web/src']) {
    const wurzel = fileURLToPath(new URL(`../../${ordner}/`, import.meta.url));
    for (const f of readdirSync(wurzel, { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x) && !x.endsWith('whatsapp.ts') && (ordner === 'web/src' || x.includes('/web/')))) {
      readFileSync(wurzel + f, 'utf8').split('\n').forEach((z, i) => {
        assert.ok(!/window\.open\([^)]*(wa\.me|whatsapp)/i.test(z) && !(/wa\.me/.test(z) && /target="_blank"/.test(z)), `${ordner}/${f}:${i + 1}: bitte whatsappOeffnen aus @core/whatsapp verwenden`);
      });
    }
  }
});
