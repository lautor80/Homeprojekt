/**
 * Claude-Verbrauch je Anwendung (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch):
 * Aufbereitung der Usage-API, Zugang je Anwendung getrennt und maskiert, Abruf mit Auswahl der API-Schlüssel,
 * Rechte je Anwendung und Funktionsschalter (App „Claude-Verbrauch“, Funktion „Täglicher Abruf“).
 * Anthropic wird nicht aufgerufen – fetch ist durch eine Attrappe ersetzt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrufPlan, abrufZeitraum, adminSchluesselFehler, auswahlLesen, EUR_JE_USD, eurKurs, guthabenBerechnen, guthabenFehler, inSaison, kostenAusgelassen, kostenUsd, openaiPosten, openaiSchluesselFehler, passt, preisFuer, prognoseBerechnen, usd, zeilenAusBericht, zeilenAusKosten } from '../src/lib/kiverbrauch-logik.js';
import { anteilJePeriode, euro, kachelInhalt, zeitraum, kurz, periodeText, verdichten, verlaufZeitraum } from '../../web/src/pages/einstellungen/claudeZeitraum.js';
import { achse } from '../../web/src/components/diagramm.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lesen = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

// ------------------------------------------------------------------ reine Logik (ohne Datenbank)

const BUCKETS = [
  {
    starting_at: '2026-11-30T00:00:00Z', ending_at: '2026-12-01T00:00:00Z',
    results: [
      { api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 100, cache_read_input_tokens: 30, cache_creation: { ephemeral_5m_input_tokens: 5, ephemeral_1h_input_tokens: 7 }, output_tokens: 50 },
      { api_key_id: 'apikey_kv_B', model: 'claude-sonnet-5-5', uncached_input_tokens: 1000, cache_read_input_tokens: 0, cache_creation: null, output_tokens: 200 },
      { api_key_id: null, model: 'claude-haiku-5-5', uncached_input_tokens: 9, output_tokens: 1 },
      { api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 0, output_tokens: 0 },
    ],
  },
  {
    starting_at: '2026-12-01T00:00:00Z',
    results: [{ api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 1, cache_read_input_tokens: 2, cache_creation: { ephemeral_5m_input_tokens: 3 }, output_tokens: 4 }],
  },
];
const NAMEN = new Map([['apikey_kv_A', 'Portal TCO'], ['apikey_kv_B', 'Euroflex Belege']]);

test('Logik: Buckets → Zeilen je Tag, Schlüssel und Modell; Cache-Arten summiert; leere Zeilen entfallen', () => {
  const z = zeilenAusBericht(BUCKETS, NAMEN, []);
  assert.deepEqual(z.map((x) => [x.tag, x.api_key_id, x.api_key_name, x.modell, x.input, x.output, x.cache_schreiben, x.cache_lesen]), [
    ['2026-11-30', '', null, 'claude-haiku-5-5', 9, 1, 0, 0],
    ['2026-11-30', 'apikey_kv_A', 'Portal TCO', 'claude-opus-5-5', 100, 50, 12, 30],
    ['2026-11-30', 'apikey_kv_B', 'Euroflex Belege', 'claude-sonnet-5-5', 1000, 200, 0, 0],
    ['2026-12-01', 'apikey_kv_A', 'Portal TCO', 'claude-opus-5-5', 1, 4, 3, 2],
  ]);
});

test('Logik: Auswahl der API-Schlüssel nach Name oder Id, ohne Groß-/Kleinschreibung; ohne Schlüssel nur ohne Auswahl', () => {
  assert.deepEqual(auswahlLesen(' Portal TCO, apikey_kv_B ;\nportal tco,, '), ['Portal TCO', 'apikey_kv_B']);
  assert.deepEqual(auswahlLesen(['a', ' ', 'A', 'b']), ['a', 'b']);
  assert.equal(passt([], '', null), true);
  assert.equal(passt(['portal tco'], 'apikey_kv_A', 'Portal TCO'), true);
  assert.equal(passt(['APIKEY_KV_A'], 'apikey_kv_A', null), true);
  assert.equal(passt(['Portal TCO'], '', null), false);
  assert.deepEqual(zeilenAusBericht(BUCKETS, NAMEN, ['euroflex belege']).map((x) => x.api_key_id), ['apikey_kv_B']);
});

test('Logik: Abrufzeitraum in ganzen UTC-Tagen, Admin-Schlüssel geprüft', () => {
  const r = abrufZeitraum(7, new Date('2026-12-07T05:30:00Z'));
  assert.deepEqual([r.von.toISOString(), r.bis.toISOString()], ['2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z']);
  assert.equal(abrufZeitraum(0, new Date('2026-12-07T05:30:00Z')).von.toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(adminSchluesselFehler(''), null);
  assert.equal(adminSchluesselFehler('sk-ant-admin01-abc'), null);
  assert.match(adminSchluesselFehler('sk-ant-api03-abc')!, /normaler API-Schlüssel/);
  assert.match(adminSchluesselFehler('irgendwas')!, /sk-ant-admin/);
  assert.match(adminSchluesselFehler('sk-ant-admin01 abc')!, /Leerzeichen/);
});

test('Logik: Abrufplan – abgeschlossene Tage als Tages-, heute als Stunden- und Minutenbuckets (Anthropic liefert nur beendete Buckets)', () => {
  const plan = (tage: number, jetzt: string) => abrufPlan(tage, new Date(jetzt)).map((t) => [t.breite, t.von.toISOString(), t.bis.toISOString(), t.limit]);
  assert.deepEqual(plan(7, '2026-12-07T08:57:14.053Z'), [
    ['1d', '2026-12-01T00:00:00.000Z', '2026-12-07T00:00:00.000Z', 31],
    ['1h', '2026-12-07T00:00:00.000Z', '2026-12-07T08:00:00.000Z', 168],
    ['1m', '2026-12-07T08:00:00.000Z', '2026-12-07T08:57:00.000Z', 1440],
  ]);
  // nur heute: kein Tagesbucket; volle Stunde: keine Minuten; kurz nach Mitternacht: nur Minuten bzw. nichts
  assert.deepEqual(plan(1, '2026-12-07T08:57:14Z').map((t) => t[0]), ['1h', '1m']);
  assert.deepEqual(plan(2, '2026-12-07T08:00:30Z').map((t) => t[0]), ['1d', '1h']);
  assert.deepEqual(plan(2, '2026-12-07T00:12:00Z'), [
    ['1d', '2026-12-06T00:00:00.000Z', '2026-12-07T00:00:00.000Z', 31],
    ['1m', '2026-12-07T00:00:00.000Z', '2026-12-07T00:12:00.000Z', 1440],
  ]);
  assert.deepEqual(plan(1, '2026-12-07T00:00:20Z'), []);
  // Stunden- und Minutenbuckets desselben Tages ergeben eine Zeile je Tag, Schlüssel und Modell (Fall 06./07.12.2026)
  const z = zeilenAusBericht([
    { starting_at: '2026-12-06T00:00:00Z', results: [{ api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: 33153, output_tokens: 1268 }] },
    { starting_at: '2026-12-07T06:00:00Z', results: [{ api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: 15000, output_tokens: 900 }] },
    { starting_at: '2026-12-07T07:00:00Z', results: [] },
    { starting_at: '2026-12-07T08:41:00Z', results: [{ api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: 5283, output_tokens: 402 }] },
  ], NAMEN, []);
  assert.deepEqual(z.map((x) => [x.tag, x.input, x.output]), [['2026-12-06', 33153, 1268], ['2026-12-07', 20283, 1302]]);
});

test('Kosten: Listenpreise je Modell, Modell-Ids mit Datum, unbekannte Modelle ohne Preis', () => {
  const t = (input: number, output: number, cache_schreiben = 0, cache_lesen = 0) => ({ input, output, cache_schreiben, cache_lesen });
  // Verbrauch vom 01.–07.12.2026: Sonnet 5.5 33.153/1.268, Opus 5 13/4
  assert.ok(Math.abs(kostenUsd('claude-sonnet-5-5', t(33_153, 1_268))! - 0.078986) < 1e-9);
  assert.ok(Math.abs(kostenUsd('claude-opus-5', t(13, 4))! - 0.000165) < 1e-9);
  assert.equal(kostenUsd('claude-opus-5-5', t(1e6, 1e6, 1e6, 1e6)), 4 + 20 + 5 + 0.2);
  assert.equal(kostenUsd('claude-haiku-4-5-20251001', t(1e6, 0)), 1);
  assert.deepEqual(preisFuer('claude-opus-4-20250514'), preisFuer('claude-opus-4'));
  assert.notDeepEqual(preisFuer('claude-opus-5'), preisFuer('claude-opus-5-5'), 'Opus 5 ist nicht Opus 5.5');
  assert.equal(kostenUsd('claude-unbekannt-9', t(100, 100)), null);
  assert.equal(usd(0.078986), '0,0790 $');
  assert.equal(usd(19.92), '19,92 $');
});

test('Guthaben: Start 20 $ am 06.12., Kosten ab dem Startdatum, automatische Aufladung bei 5 $ auf 20 $', () => {
  const e = { startDatum: '2026-12-06', startBetrag: 20, aufladungSchwelle: 5, aufladungZiel: 20 };
  const tage = [{ tag: '2026-12-05', kosten: 3 }, { tag: '2026-12-07', kosten: 0.05 }, { tag: '2026-12-06', kosten: 0.03 }];
  let g = guthabenBerechnen(e, tage)!;
  assert.ok(Math.abs(g.stand - 19.92) < 1e-9, 'Tag vor dem Start zählt nicht');
  assert.deepEqual([g.aufladungen, g.aufgeladen], [[], 0]);

  g = guthabenBerechnen(e, [{ tag: '2026-12-06', kosten: 10 }, { tag: '2026-12-07', kosten: 6 }, { tag: '2026-12-08', kosten: 1 }])!;
  // 20 − 10 = 10; − 6 = 4 ≤ 5 → +16 auf 20; − 1 = 19
  assert.deepEqual(g.aufladungen, [{ tag: '2026-12-07', betrag: 16 }]);
  assert.deepEqual([g.verbraucht, g.aufgeladen, g.stand], [17, 16, 19]);

  g = guthabenBerechnen({ ...e, aufladungSchwelle: null, aufladungZiel: null }, [{ tag: '2026-12-06', kosten: 25 }])!;
  assert.equal(g.stand, -5, 'ohne Aufladung wird das Guthaben negativ');
  assert.equal(guthabenBerechnen({ startDatum: null, startBetrag: null, aufladungSchwelle: null, aufladungZiel: null }, tage), null);

  assert.equal(guthabenFehler(e), null);
  assert.equal(guthabenFehler({ startDatum: null, startBetrag: null, aufladungSchwelle: null, aufladungZiel: null }), null);
  assert.match(guthabenFehler({ ...e, startBetrag: null })!, /Startdatum und Startbetrag/);
  assert.match(guthabenFehler({ ...e, aufladungZiel: null })!, /Schwelle und Zielbetrag/);
  assert.match(guthabenFehler({ ...e, aufladungZiel: 5 })!, /über der Schwelle/);
  assert.match(guthabenFehler({ startDatum: null, startBetrag: null, aufladungSchwelle: 5, aufladungZiel: 20 })!, /Startguthaben/);
});

test('Prognose: Grundverbrauch aus den Kosten seit dem Start, Saisonzuschlag, Aufladung statt leer, unsicher bei kurzer Datenbasis', () => {
  // Fall 08.12.2026: 20 $ am 06.12., 0,3703 $ verbraucht, Abruf 08.12. 14:29 UTC → ca. 0,142 $/Tag, reicht bis ca. 26.04.2027 (139 Tage)
  const e = { startDatum: '2026-12-06', startBetrag: 20, aufladungSchwelle: null, aufladungZiel: null };
  const g = guthabenBerechnen(e, [{ tag: '2026-12-06', kosten: 0.2 }, { tag: '2026-12-08', kosten: 0.1703 }])!;
  let p = prognoseBerechnen(e, g, '2026-12-08T14:29:00Z')!;
  assert.ok(Math.abs(p.datenTage - (2 + 869 / 1440)) < 1e-9);
  assert.ok(Math.abs(p.jeTag - 0.3703 / p.datenTage) < 1e-12);
  assert.deepEqual([p.leerAm, p.tage, p.unsicher, p.aufladungAm, p.saison], ['2027-04-26', 139, true, null, null]);

  // Saison Mai–Oktober mit 0,04 $ je Woche (2 Spielberichte je Wochenende): reicht etwas weniger lang
  const mitSaison = { ...e, saisonZuschlag: 0.04, saisonVon: 5, saisonBis: 10 };
  const lang = prognoseBerechnen(mitSaison, { ...g, verbraucht: 3.1 }, '2027-01-06T00:00:00Z')!; // 0,10 $/Tag → bis in den Sommer
  const ohne = prognoseBerechnen(e, { ...g, verbraucht: 3.1 }, '2027-01-06T00:00:00Z')!;
  assert.equal(lang.unsicher, false);
  assert.ok(lang.tage! < ohne.tage!, 'Zuschlag verkürzt die Reichweite');
  assert.deepEqual(lang.saison, { jeWoche: 0.04, von: 5, bis: 10 });

  // Aufladung bei 5 $ auf 20 $: Datum der nächsten Aufladung statt „leer“
  const auf = { ...e, aufladungSchwelle: 5, aufladungZiel: 20 };
  p = prognoseBerechnen(auf, { ...g, stand: 6, verbraucht: 14 }, '2026-12-13T00:00:00Z')!; // 2 $/Tag
  assert.deepEqual([p.leerAm, p.aufladungAm, p.tage], [null, '2026-12-14', 1]);
  assert.ok(Math.abs(p.aufladungBetrag! - 16) < 1e-9);

  // ohne Verbrauch: kein Datum; ohne Abruf oder Abruf vor dem Start: keine Prognose
  p = prognoseBerechnen(e, { ...g, verbraucht: 0, stand: 20 }, '2026-12-08T00:00:00Z')!;
  assert.deepEqual([p.leerAm, p.tage], [null, null]);
  assert.equal(prognoseBerechnen(e, g, null), null);
  assert.equal(prognoseBerechnen(e, g, '2026-12-05T10:00:00Z'), null);
  assert.equal(prognoseBerechnen(e, null, '2026-12-08T00:00:00Z'), null);

  assert.deepEqual([inSaison(5, 5, 10), inSaison(10, 5, 10), inSaison(11, 5, 10), inSaison(1, 11, 2), inSaison(6, 11, 2)], [true, true, false, true, false]);
  assert.equal(guthabenFehler(mitSaison), null);
  assert.match(guthabenFehler({ ...e, saisonZuschlag: 0.04 })!, /Saisonzuschlag/);
  assert.match(guthabenFehler({ ...mitSaison, saisonBis: 13 })!, /Monate/);
});

test('Oberfläche: Zeiträume und Kurzform der Kennzahlen', () => {
  const jetzt = new Date('2026-03-15T10:00:00Z');
  assert.deepEqual(zeitraum('monat', jetzt), { von: '2026-03-01', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('vormonat', jetzt), { von: '2026-02-01', bis: '2026-02-28' });
  assert.deepEqual(zeitraum('7', jetzt), { von: '2026-03-09', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('30', jetzt), { von: '2026-02-14', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('jahr', jetzt), { von: '2026-01-01', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('vormonat', new Date('2026-01-10T00:00:00Z')), { von: '2025-12-01', bis: '2025-12-31' });
  assert.equal(kurz(950), '950');
  assert.equal(kurz(12_345), '12,3 Tsd.');
  assert.equal(kurz(4_560_000), '4,56 Mio.');
});

test('Oberfläche: Diagramm mit Zeitleiste nach Tag, Monat und Jahr', () => {
  assert.deepEqual(verlaufZeitraum('tag', '2026-12-01', '2026-12-09'), { von: '2026-12-01', bis: '2026-12-09' });
  assert.deepEqual(verlaufZeitraum('monat', '2026-12-01', '2026-12-09'), { von: '2026-01-01', bis: '2026-12-09' });
  assert.deepEqual(verlaufZeitraum('monat', '2026-02-01', '2026-02-28'), { von: '2025-03-01', bis: '2026-02-28' });
  assert.deepEqual(verlaufZeitraum('jahr', '2026-12-01', '2026-12-09'), { von: '2022-01-01', bis: '2026-12-09' });
  const tage = [
    { tag: '2025-11-30', summe: 100, kosten: 0.5 },
    { tag: '2026-01-02', summe: 10, kosten: 0.1 },
    { tag: '2026-01-05', summe: 20, kosten: 0.2 },
    { tag: '2026-03-01', summe: 5, kosten: 0.05 },
  ];
  // Tage lückenlos, ohne Verbrauch = 0
  assert.deepEqual(verdichten(tage, 'tag', '2026-01-01', '2026-01-03').map((p) => [p.periode, p.summe]), [['2026-01-01', 0], ['2026-01-02', 10], ['2026-01-03', 0]]);
  // Monate über den Jahreswechsel, Februar ohne Verbrauch
  assert.deepEqual(verdichten(tage, 'monat', '2025-11-01', '2026-03-31').map((p) => [p.periode, p.summe]),
    [['2025-11', 100], ['2025-12', 0], ['2026-01', 30], ['2026-02', 0], ['2026-03', 5]]);
  // Jahre erst ab dem ersten Jahr mit Verbrauch
  const jahre = verdichten(tage, 'jahr', '2022-01-01', '2026-12-09');
  assert.deepEqual(jahre.map((p) => p.periode), ['2025', '2026']);
  assert.ok(Math.abs(jahre[1].kosten - 0.35) < 1e-9);
  assert.deepEqual(verdichten([], 'jahr', '2022-01-01', '2026-12-09').map((p) => p.periode), ['2022', '2023', '2024', '2025', '2026']);
  assert.equal(periodeText('2026-12-09'), '09.12.');
  assert.equal(periodeText('2026-12-09', true), '09.12.2026');
  assert.equal(periodeText('2026-03'), 'Mär 26');
  assert.equal(periodeText('2026-03', true), 'März 2026');
  assert.equal(periodeText('2026', true), '2026');
  assert.deepEqual(achse(0, 87).linien, [0, 25, 50, 75, 100]);
});

test('Anwendungen: TC Oberthal, Euroflex und Vermietung melden Rechte, Funktion und Kapitel je für sich an', () => {
  for (const [modul, ordner] of [['tco', 'tco'], ['transport', 'transport'], ['miete', 'miete']]) {
    const server = lesen(`modules/${ordner}/server/index.ts`) + lesen(`modules/${ordner}/server/${ordner === 'miete' ? 'index' : 'funktionen'}.ts`);
    const web = lesen(`modules/${ordner}/web/index.ts`);
    for (const art of ['display', 'edit']) {
      assert.match(server, new RegExp(`area: 'Einstellungen', app: 'Claude-Verbrauch', id: '${modul}\\.kiverbrauch:${art}'`), `${modul}: Recht ${art}`);
    }
    assert.match(server, new RegExp(`id: '${modul}\\.kiverbrauch\\.abruf', app: 'Claude-Verbrauch'`), `${modul}: Funktion „Täglicher Abruf“`);
    assert.match(server, new RegExp(`kiAbrufAktiv: \\(\\) => funktionAktiv\\('${modul}\\.kiverbrauch\\.abruf'\\)`), `${modul}: Job fragt die Funktion ab`);
    assert.match(web, new RegExp(`\\{ id: 'claude', text: 'Claude-Verbrauch',[^}]*permission: '${modul}\\.kiverbrauch:display', component: claudeVerbrauch\\('${modul}', '${modul}\\.kiverbrauch\\.abruf'\\) \\}`), `${modul}: Kapitel`);
  }
});

// ------------------------------------------------------------------ Server mit Datenbank

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco,miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { automatischAbrufbar } = await import('../src/lib/kiverbrauch.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type']).includes('json') ? JSON.parse(res.body) : res.body };
  };
}

/**
 * Attrappe der Admin-API, wie die echte: ein Bucket kommt erst, wenn er zu Ende ist. Tagesbuckets (zwei Seiten) gibt es
 * darum nur für gestern; der heutige Tag kommt aus Stunden- (HEUTE_STUNDE) und Minutenbuckets (HEUTE_MINUTE).
 * Dazu eine Seite Schlüsselnamen; merkt sich die Aufrufe.
 */
const aufrufe: { url: string; key: string | null }[] = [];
let antwortStatus = 200;
const HEUTE_STUNDE = 1000, HEUTE_MINUTE = 30;
const echtesFetch = globalThis.fetch;
function attrappe() {
  globalThis.fetch = (async (eingabe: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(eingabe));
    aufrufe.push({ url: u.toString(), key: new Headers(init?.headers).get('x-api-key') });
    if (u.hostname === 'api.openai.com') return openaiAttrappe(u, new Headers(init?.headers).get('authorization'));
    if (antwortStatus !== 200) return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: antwortStatus });
    if (u.pathname === '/v1/organizations/api_keys') {
      return new Response(JSON.stringify({ data: [...NAMEN].map(([id, name]) => ({ id, name })), has_more: false, last_id: 'apikey_kv_B' }));
    }
    const breite = u.searchParams.get('bucket_width');
    const von = u.searchParams.get('starting_at')!;
    if (breite !== '1d') {
      const data = [{ starting_at: von, results: [{ api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: breite === '1h' ? HEUTE_STUNDE : HEUTE_MINUTE, output_tokens: 0 }] }];
      return new Response(JSON.stringify({ data, has_more: false, next_page: null }));
    }
    const gestern = new Date(Date.parse(u.searchParams.get('ending_at')!) - 86_400_000).toISOString().slice(0, 10);
    const seite2 = u.searchParams.get('page') === 'seite-2';
    const data = seite2
      ? [{ starting_at: `${gestern}T00:00:00Z`, results: [{ api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 10, output_tokens: 5 }] }]
      : [{ starting_at: `${gestern}T00:00:00Z`, results: [
        { api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 20, cache_creation: { ephemeral_5m_input_tokens: 4 } },
        { api_key_id: 'apikey_kv_B', model: 'claude-sonnet-5-5', uncached_input_tokens: 7000, output_tokens: 3000 },
      ] }];
    return new Response(JSON.stringify({ data, has_more: !seite2, next_page: seite2 ? null : 'seite-2' }));
  }) as typeof fetch;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists core cascade; drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await client()('POST', '/api/setup', { orgName: 'KI Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  attrappe();
});
after(async () => { globalThis.fetch = echtesFetch; await app?.close(); await sql.end(); });

const HEUTE = () => new Date().toISOString().slice(0, 10);
const GESTERN = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
/** Usage-Aufrufe seit dem letzten Leeren von `aufrufe`, je Bucket-Breite */
const usageAufrufe = (breite: string) => aufrufe.map((a) => new URL(a.url)).filter((u) => u.pathname.endsWith('/usage_report/messages') && u.searchParams.get('bucket_width') === breite);

test('Zugang je Anwendung: nur Admin-Schlüssel, maskiert, Anwendungen getrennt, mit Änderungsbeleg', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);

  let r = await admin('GET', '/api/kiverbrauch/tco');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.zugang.adminKey, r.body.darfPflegen, r.body.schluessel], ['', true, []]);
  assert.equal((await admin('GET', '/api/kiverbrauch/transport')).status, 404, 'Euroflex ist hier nicht aktiv');
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', {})).status, 400, 'ohne Admin-Schlüssel kein Abruf');

  r = await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: 'sk-ant-api03-normal', apiKeys: '' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /normaler API-Schlüssel/);

  r = await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: 'sk-ant-admin01-kvtest', apiKeys: 'Portal TCO' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', '/api/kiverbrauch/tco');
  assert.deepEqual([r.body.zugang.adminKey, r.body.zugang.apiKeys], ['********', ['Portal TCO']]);
  assert.equal((await admin('GET', '/api/kiverbrauch/miete')).body.zugang.adminKey, '', 'Vermietung hat ihren eigenen Zugang');

  // Maske = unverändert
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: '********', apiKeys: ['Portal TCO', 'apikey_kv_C'] })).status, 200);
  const [z] = await sql`select admin_secret, api_keys from core.ki_zugang where modul = 'tco'`;
  assert.deepEqual([z.admin_secret, z.api_keys], ['sk-ant-admin01-kvtest', ['Portal TCO', 'apikey_kv_C']]);

  const belege = await sql`select i.field, i.old_value, i.new_value from core.change_header h join core.change_item i on i.header_id = h.id
                           where h.object_type = 'KI_ZUGANG' and h.object_key = 'tco'`;
  assert.ok(belege.length > 0, 'Änderungsbeleg geschrieben');
  assert.ok(!JSON.stringify(belege).includes('sk-ant-admin01-kvtest'), 'Admin-Schlüssel im Beleg maskiert');
});

test('Abruf: Seiten der Usage-API, Namen der Schlüssel, nur ausgewählte Schlüssel; Auswertung je Schlüssel, Modell und Tag', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  aufrufe.length = 0;
  let r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(aufrufe.every((a) => a.key === 'sk-ant-admin01-kvtest'), 'Admin-Schlüssel der Anwendung im Header');
  const tage = usageAufrufe('1d');
  assert.equal(tage.length, 2, 'zweite Seite geholt');
  const p = tage[0].searchParams;
  assert.deepEqual([p.getAll('group_by[]'), p.get('limit')], [['api_key_id', 'model'], '31']);
  // Tagesbuckets enden heute 00:00 UTC – der laufende Tag kommt aus Stunden- und Minutenbuckets bis jetzt
  assert.equal(p.get('ending_at'), `${HEUTE()}T00:00:00.000Z`);
  const stunden = usageAufrufe('1h'), minuten = usageAufrufe('1m');
  assert.ok(stunden.length <= 1 && minuten.length <= 1);
  assert.ok(stunden.length + minuten.length >= 1 || new Date().getUTCHours() === 0, 'heute wird über Stunden/Minuten abgerufen');
  for (const u of stunden) {
    assert.deepEqual([u.searchParams.get('starting_at'), u.searchParams.get('limit')], [`${HEUTE()}T00:00:00.000Z`, '168']);
    assert.match(u.searchParams.get('ending_at')!, /T\d\d:00:00\.000Z$/);
  }
  for (const u of minuten) {
    assert.match(u.searchParams.get('starting_at')!, /T\d\d:00:00\.000Z$/);
    assert.match(u.searchParams.get('ending_at')!, /:00\.000Z$/);
    assert.ok(Date.parse(u.searchParams.get('ending_at')!) <= Date.now(), 'nie in die Zukunft');
    assert.equal(u.searchParams.get('limit'), '1440');
  }
  const heuteErwartet = stunden.length * HEUTE_STUNDE + minuten.length * HEUTE_MINUTE;

  // heute: Summe aus Stunden- und Minutenbuckets in einer Zeile
  r = await admin('GET', `/api/kiverbrauch/tco?von=${HEUTE()}&bis=${HEUTE()}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.tage.map((t: any) => [t.tag, t.summe]), heuteErwartet ? [[HEUTE(), heuteErwartet]] : []);
  assert.ok(Math.abs(r.body.kosten - heuteErwartet * 2 / 1e6) < 1e-12);

  // gestern: beide Seiten der Tagesbuckets
  r = await admin('GET', `/api/kiverbrauch/tco?von=${GESTERN()}&bis=${GESTERN()}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.schluessel.map((s: any) => [s.api_key_id, s.api_key_name, s.input, s.output, s.cache_schreiben, s.cache_lesen, s.summe]),
    [['apikey_kv_A', 'Portal TCO', 110, 55, 4, 20, 189]], 'Euroflex-Schlüssel gehört nicht zu TC Oberthal');
  assert.deepEqual(r.body.modelle.map((m: any) => [m.modell, m.summe]), [['claude-sonnet-5-5', 174], ['claude-opus-5-5', 15]]);
  // Sonnet 5.5: (100·2 + 50·10 + 4·2,5 + 20·0,1) / 1e6; Opus 5.5: (10·4 + 5·20) / 1e6
  const kSonnet = (100 * 2 + 50 * 10 + 4 * 2.5 + 20 * 0.1) / 1e6, kOpus = (10 * 4 + 5 * 20) / 1e6;
  assert.equal(r.body.tage.length, 1);
  assert.deepEqual([r.body.tage[0].tag, r.body.tage[0].summe], [GESTERN(), 189]);
  assert.ok(Math.abs(r.body.tage[0].kosten - (kSonnet + kOpus)) < 1e-12);
  assert.ok(Math.abs(r.body.schluessel[0].kosten - (kSonnet + kOpus)) < 1e-12);
  assert.ok(Math.abs(r.body.modelle[1].kosten - kOpus) < 1e-12);
  assert.ok(Math.abs(r.body.kosten - (kSonnet + kOpus)) < 1e-12);
  assert.deepEqual([r.body.ohnePreis, r.body.guthaben], [[], null]);
  assert.ok(r.body.zugang.abgerufenAm && !r.body.zugang.fehler);

  // Vermietung ohne Auswahl: alle Schlüssel, eigene Daten
  assert.equal((await admin('PUT', '/api/kiverbrauch/miete/zugang', { adminKey: 'sk-ant-admin01-kvmiete', apiKeys: '' })).status, 200);
  assert.equal((await admin('POST', '/api/kiverbrauch/miete/abrufen', { tage: 2 })).status, 200);
  r = await admin('GET', `/api/kiverbrauch/miete?von=${GESTERN()}&bis=${GESTERN()}`);
  assert.deepEqual(r.body.schluessel.map((s: any) => [s.api_key_id, s.summe]), [['apikey_kv_B', 10000], ['apikey_kv_A', 189]]);
  assert.equal((await admin('GET', `/api/kiverbrauch/tco?von=${GESTERN()}&bis=${GESTERN()}`)).body.schluessel.length, 1, 'TC Oberthal unverändert');
  // nur heute: kein Tagesbucket mehr nötig
  aufrufe.length = 0;
  assert.equal((await admin('POST', '/api/kiverbrauch/miete/abrufen', { tage: 1 })).status, 200);
  assert.equal(usageAufrufe('1d').length, 0);

  // erneuter Abruf ersetzt den Zeitraum (keine doppelten Zeilen)
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 200);
  const [{ n }] = await sql`select count(*)::int as n from core.ki_verbrauch where modul = 'tco' and tag < ${HEUTE()}::date`;
  assert.equal(n, 2);
  const [{ h }] = await sql`select count(*)::int as h from core.ki_verbrauch where modul = 'tco' and tag >= ${HEUTE()}::date`;
  assert.ok(h <= 1, 'heute höchstens eine Zeile je Schlüssel und Modell');

  // Fehler von Anthropic: verständliche Meldung, steht am Zugang, Daten bleiben
  antwortStatus = 401;
  r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  antwortStatus = 200;
  assert.equal(r.status, 502);
  assert.match(r.body.message, /lehnt den Admin-Schlüssel ab/);
  r = await admin('GET', `/api/kiverbrauch/tco?von=${GESTERN()}&bis=${GESTERN()}`);
  assert.match(r.body.zugang.fehler, /lehnt den Admin-Schlüssel ab/);
  assert.equal(r.body.schluessel.length, 1);

  assert.equal((await admin('GET', '/api/kiverbrauch/tco?von=2026-02-01&bis=2026-01-01')).status, 400);
});

test('Rechte je Anwendung und Funktionsschalter', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'KI_LESER', name: 'Claude-Verbrauch TCO lesen', permissions: ['tco.kiverbrauch:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'kileser', displayName: 'KI Leser', password: 'start-passwort', roles: ['KI_LESER'] })).status, 200);
  const leser = client();
  await leser('POST', '/api/auth/login', { username: 'kileser', password: 'start-passwort' });
  await leser('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });

  let r = await leser('GET', '/api/kiverbrauch/tco');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.darfPflegen, false);
  assert.equal((await leser('GET', '/api/kiverbrauch/miete')).status, 403, 'Vermietung ist getrennt berechtigt');
  assert.equal((await leser('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: '', apiKeys: '' })).status, 403);
  assert.equal((await leser('POST', '/api/kiverbrauch/tco/abrufen', {})).status, 403);

  // Täglicher Abruf: nur Anwendungen mit Schlüssel und eingeschalteter Funktion
  assert.deepEqual((await automatischAbrufbar()).sort(), ['miete', 'tco']);
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.kiverbrauch.abruf', aktiv: false })).status, 200);
  assert.deepEqual(await automatischAbrufbar(), ['miete']);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).status, 200, 'ohne täglichen Abruf bleibt die Anzeige');
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.kiverbrauch.abruf', aktiv: true })).status, 200);

  // App „Claude-Verbrauch“ von TC Oberthal aus: für alle weg, auch für Administratoren – Vermietung bleibt
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'a:tco:Claude-Verbrauch', aktiv: false })).status, 200);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).status, 403);
  assert.equal((await admin('GET', '/api/kiverbrauch/miete')).status, 200);
  assert.deepEqual(await automatischAbrufbar(), ['miete']);
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'a:tco:Claude-Verbrauch', aktiv: true })).status, 200);
});

test('Guthaben je Anwendung: Startguthaben und Aufladung sichern, Stand aus den Kosten seit dem Start, Prüfungen, Rechte', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  const gestern = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  let r = await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: gestern, startBetrag: '20', aufladungSchwelle: '5', aufladungZiel: '' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Schwelle und Zielbetrag/);
  r = await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: gestern, startBetrag: 20, aufladungSchwelle: 5, aufladungZiel: 20 });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  r = await admin('GET', `/api/kiverbrauch/tco?von=${gestern}&bis=${HEUTE()}`);
  assert.deepEqual(r.body.zugang.guthaben, { startDatum: gestern, startBetrag: 20, aufladungSchwelle: 5, aufladungZiel: 20, saisonZuschlag: null, saisonVon: null, saisonBis: null, eurKurs: null });
  assert.ok(r.body.prognose, 'Prognose aus dem Stand des letzten Abrufs');
  assert.ok(Math.abs(r.body.prognose.jeTag * Math.max(r.body.prognose.datenTage, 1) - r.body.guthaben.verbraucht) < 1e-9);
  // Saisonzuschlag sichern und lesen; unvollständig = Fehler
  r = await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: gestern, startBetrag: 20, aufladungSchwelle: 5, aufladungZiel: 20, saisonZuschlag: '0.04', saisonVon: 5, saisonBis: '' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Saisonzuschlag/);
  r = await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: gestern, startBetrag: 20, aufladungSchwelle: 5, aufladungZiel: 20, saisonZuschlag: '0.04', saisonVon: 5, saisonBis: '10' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `/api/kiverbrauch/tco?von=${gestern}&bis=${HEUTE()}`);
  assert.deepEqual([r.body.zugang.guthaben.saisonZuschlag, r.body.zugang.guthaben.saisonVon, r.body.zugang.guthaben.saisonBis], [0.04, 5, 10]);
  assert.deepEqual(r.body.prognose.saison, { jeWoche: 0.04, von: 5, bis: 10 });
  assert.ok(r.body.kosten > 0);
  assert.ok(Math.abs(r.body.guthaben.stand - (20 - r.body.kosten)) < 1e-12, 'Kosten von gestern und heute abgezogen');
  assert.deepEqual(r.body.guthaben.aufladungen, []);
  // Zeitraum ohne Verbrauch: Guthaben bleibt gleich (unabhängig vom angezeigten Zeitraum)
  const vorher = r.body.guthaben.stand;
  r = await admin('GET', '/api/kiverbrauch/tco?von=2026-01-01&bis=2026-01-31');
  assert.deepEqual([r.body.kosten, r.body.guthaben.stand], [0, vorher]);
  // Startdatum in der Zukunft: noch nichts abgezogen
  const morgen = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: morgen, startBetrag: 20, aufladungSchwelle: null, aufladungZiel: null })).status, 200);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).body.guthaben.stand, 20);
  // Vermietung bleibt ohne Guthaben; Admin-Schlüssel unverändert
  assert.equal((await admin('GET', '/api/kiverbrauch/miete')).body.guthaben, null);
  const [z] = await sql`select admin_secret from core.ki_zugang where modul = 'tco'`;
  assert.equal(z.admin_secret, 'sk-ant-admin01-kvtest');
  // alles leer = kein Guthaben
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: '', startBetrag: '', aufladungSchwelle: '', aufladungZiel: '' })).status, 200);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).body.guthaben, null);

  const leser = client();
  await leser('POST', '/api/auth/login', { username: 'kileser', password: 'neues-passwort' });
  assert.equal((await leser('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: gestern, startBetrag: 20 })).status, 403);
});

// ------------------------------------------------------------------ OpenAI

/** Attrappe der Admin-API von OpenAI: Kosten auf zwei Seiten (gestern), Projekte und Schlüsselnamen; Beträge als Text wie in der echten API möglich */
let openaiStatus = 200, namenErlaubt = true;
const openaiAufrufe: { url: URL; auth: string | null }[] = [];
function openaiAttrappe(u: URL, auth: string | null): Response {
  openaiAufrufe.push({ url: u, auth });
  const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
  if (openaiStatus !== 200) return json({ error: { message: 'bad key' } }, openaiStatus);
  if (u.pathname === '/v1/organization/costs') {
    const start_time = Date.parse(`${GESTERN()}T00:00:00Z`) / 1000;
    const usdBetrag = (value: number | string) => ({ value, currency: 'usd' });
    return u.searchParams.get('page') === 'p2'
      ? json({ data: [{ start_time, results: [{ amount: usdBetrag(0.5), line_item: 'gpt-4o-2024-08-06, output', project_id: 'proj_1', api_key_id: 'key_n8n', quantity: 2, quantity_unit: '1000_tokens' }] }], has_more: false, next_page: null })
      : json({ data: [{ start_time, results: [
        { amount: usdBetrag('0.25'), line_item: 'gpt-4o-2024-08-06, input', project_id: 'proj_1', api_key_id: 'key_n8n', quantity: 1000, quantity_unit: 'tokens' },
        { amount: usdBetrag(7), line_item: 'gpt-4o-2024-08-06, input', project_id: 'proj_2', api_key_id: 'key_fremd', quantity: 9, quantity_unit: 'tokens' },
      ] }], has_more: true, next_page: 'p2' });
  }
  if (!namenErlaubt) return json({ error: { message: 'missing scope' } }, 403);
  if (u.pathname === '/v1/organization/projects') return json({ data: [{ id: 'proj_1', name: 'Verein' }, { id: 'proj_2', name: 'Anderes' }], has_more: false, last_id: 'proj_2' });
  return json({ data: u.pathname.includes('proj_1') ? [{ id: 'key_n8n', name: 'n8n Paperless' }] : [], has_more: false, last_id: null });
}

test('OpenAI: Posten, Admin-Schlüssel und Kostenzeilen', () => {
  assert.deepEqual(openaiPosten('gpt-4o-2024-08-06, cached input'), { modell: 'gpt-4o-2024-08-06', art: 'cache_lesen' });
  assert.deepEqual(openaiPosten('gpt-4o, output'), { modell: 'gpt-4o', art: 'output' });
  assert.deepEqual(openaiPosten('gpt-4o, cache write'), { modell: 'gpt-4o', art: 'cache_schreiben' });
  assert.deepEqual(openaiPosten(null), { modell: 'unbekannt', art: 'input' });
  assert.equal(openaiSchluesselFehler('sk-admin-abc'), null);
  assert.match(openaiSchluesselFehler('sk-proj-abc') ?? '', /kein Admin-Schlüssel/);
  assert.match(openaiSchluesselFehler('sk-ant-admin01-x') ?? '', /Anthropic/);

  const ohneNamen = { schluessel: new Map<string, string>(), projekte: new Map([['proj_1', 'Verein']]) };
  const eintrag = (waehrung: string) => [{ start_time: Date.UTC(2026, 11, 1) / 1000, results: [
    { amount: { value: 0.1, currency: waehrung }, line_item: 'web search', project_id: 'proj_1', api_key_id: null, quantity: 5, quantity_unit: null }] }];
  // ohne Token-Angabe zählen nur die Kosten; ohne API-Schlüssel steht das Projekt da und lässt sich auswählen
  assert.deepEqual(zeilenAusKosten(eintrag('usd'), ohneNamen, ['verein']),
    [{ tag: '2026-12-01', api_key_id: 'proj_1', api_key_name: 'Verein', modell: 'web search', input: 0, output: 0, cache_schreiben: 0, cache_lesen: 0, kosten_usd: 0.1 }]);
  assert.deepEqual(zeilenAusKosten(eintrag('usd'), ohneNamen, ['Anderes']), []);
  assert.throws(() => zeilenAusKosten(eintrag('eur'), ohneNamen, []), /EUR/);
  // Kosten außerhalb der Auswahl werden gemeldet, ohne Auswahl gibt es keine
  assert.deepEqual(kostenAusgelassen(eintrag('usd'), ohneNamen, ['Anderes']), [{ id: 'proj_1', name: 'Verein', kosten: 0.1 }]);
  assert.deepEqual(kostenAusgelassen(eintrag('usd'), ohneNamen, ['verein']), []);
  assert.deepEqual(kostenAusgelassen(eintrag('usd'), ohneNamen, []), []);
  // heutige Schreibweise der Posten
  assert.deepEqual(openaiPosten('gpt-6.3-astra, output_tokens'), { modell: 'gpt-6.3-astra', art: 'output' });
});

test('OpenAI: Zugang maskiert, Kosten abrufen und mit Claude zusammenzählen, Guthaben bleibt bei Claude, Fehler getrennt', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  const pfad = `/api/kiverbrauch/tco?von=${GESTERN()}&bis=${GESTERN()}`;
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/guthaben', { startDatum: GESTERN(), startBetrag: 20 })).status, 200);
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 200);
  const vorher = (await admin('GET', pfad)).body;
  assert.deepEqual([openaiAufrufe.length, vorher.kostenJe.openai], [0, 0], 'ohne Schlüssel wird OpenAI nicht gefragt');

  let r = await admin('PUT', '/api/kiverbrauch/tco/zugang-openai', { adminKey: 'sk-proj-x', auswahl: '' });
  assert.equal(r.status, 400);
  r = await admin('PUT', '/api/kiverbrauch/tco/zugang-openai', { adminKey: 'sk-admin-kvtest', auswahl: 'n8n Paperless' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/zugang-openai', { adminKey: '********', auswahl: 'n8n Paperless' })).status, 200);
  const [z] = await sql`select admin_secret, openai_admin_secret from core.ki_zugang where modul = 'tco'`;
  assert.deepEqual([z.admin_secret, z.openai_admin_secret], ['sk-ant-admin01-kvtest', 'sk-admin-kvtest']);
  const belege = await sql`select i.field, i.old_value, i.new_value from core.change_header h join core.change_item i on i.header_id = h.id where h.object_type = 'KI_ZUGANG'`;
  assert.ok(belege.some((b) => b.field === 'openai_admin_secret'));
  assert.ok(!JSON.stringify(belege).includes('kvtest'), 'beide Admin-Schlüssel im Beleg maskiert');

  r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /OpenAI 0,7500 \$.*7,00 \$ außerhalb der Auswahl/);
  assert.ok(openaiAufrufe.every((a) => a.auth === 'Bearer sk-admin-kvtest'));
  const kosten = openaiAufrufe.filter((a) => a.url.pathname.endsWith('/costs'));
  assert.equal(kosten.length, 2, 'zweite Seite geholt');
  assert.deepEqual(kosten[0].url.searchParams.getAll('group_by[]'), ['project_id', 'api_key_id', 'line_item']);

  r = await admin('GET', pfad);
  assert.deepEqual([r.body.zugang.openai.adminKey, r.body.zugang.openai.auswahl, r.body.zugang.openai.fehler], ['********', ['n8n Paperless'], null]);
  assert.equal(r.body.kostenJe.openai, 0.75);
  assert.ok(Math.abs(r.body.kosten - (vorher.kosten + 0.75)) < 1e-9);
  assert.ok(Math.abs(r.body.tage[0].kosten - r.body.kosten) < 1e-9);
  // Diagramm gestapelt: je Tag der Anteil jedes Anbieters
  assert.deepEqual(r.body.tage[0].je.openai, { summe: 3000, kosten: 0.75 });
  assert.equal(r.body.tage[0].je.anthropic.summe + 3000, r.body.tage[0].summe);
  assert.deepEqual(anteilJePeriode(r.body.tage, 'openai', 'monat', ['2000-01', GESTERN().slice(0, 7)], 'kosten'), [0, 0.75]);
  assert.deepEqual(r.body.schluessel.filter((s: any) => s.anbieter === 'openai').map((s: any) => [s.api_key_name, s.input, s.output, s.kosten]), [['n8n Paperless', 1000, 2000, 0.75]]);
  assert.deepEqual(r.body.ohnePreis, [], 'OpenAI liefert die Kosten selbst');
  assert.equal(r.body.guthaben.stand, vorher.guthaben.stand, 'das Guthaben von Claude bleibt unberührt');
  assert.deepEqual(r.body.zugang.openai.ausgelassen, [{ id: 'key_fremd', name: null, kosten: 7 }]);

  // eigenes Guthaben für OpenAI, getrennt von Claude
  assert.equal(r.body.openaiGuthaben, null);
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/guthaben-openai', { startDatum: GESTERN(), startBetrag: '' })).status, 400);
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/guthaben-openai', { startDatum: GESTERN(), startBetrag: 20, aufladungSchwelle: 10, aufladungZiel: 15 })).status, 200);
  r = await admin('GET', pfad);
  assert.deepEqual([r.body.openaiGuthaben.stand, r.body.openaiGuthaben.verbraucht, r.body.guthaben.stand], [19.25, 0.75, vorher.guthaben.stand]);
  assert.ok(r.body.openaiPrognose.aufladungAm);

  // OpenAI scheitert: Meldung, Daten beider Anbieter bleiben, Fehler steht nur bei OpenAI
  openaiStatus = 401;
  r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  openaiStatus = 200;
  assert.equal(r.status, 502);
  assert.match(r.body.message, /OpenAI lehnt den Admin-Schlüssel ab.*Abgerufen:/);
  r = await admin('GET', pfad);
  assert.deepEqual([r.body.zugang.fehler, r.body.kostenJe.openai], [null, 0.75]);
  assert.match(r.body.zugang.openai.fehler, /OpenAI lehnt/);

  // Namen nicht lesbar: mit Auswahl ein Fehler, ohne Auswahl alle Kosten unter den Ids
  namenErlaubt = false;
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 502);
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/zugang-openai', { adminKey: '********', auswahl: '' })).status, 200);
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 200);
  namenErlaubt = true;
  r = await admin('GET', pfad);
  assert.deepEqual([r.body.kostenJe.openai, r.body.zugang.openai.ausgelassen], [7.75, []]);

  // nur OpenAI eingerichtet: täglicher Abruf läuft trotzdem
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: '', apiKeys: '' })).status, 200);
  assert.ok((await automatischAbrufbar()).includes('tco'));
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 200);
  assert.ok((await admin('GET', pfad)).body.kostenJe.anthropic > 0, 'Daten von Anthropic bleiben');
});

// ------------------------------------------------------------------ Kachel „Claude-Verbrauch“ auf der Startseite

test('Kachel: Euro-Kurs aus den Einstellungen, sonst Vorgabe; Prüfung des Kurses', () => {
  assert.equal(eurKurs({ eurKurs: null }), EUR_JE_USD);
  assert.equal(eurKurs({ eurKurs: 0.9 }), 0.9);
  assert.equal(eurKurs({ eurKurs: 0 }), EUR_JE_USD);
  const leer = { startDatum: null, startBetrag: null, aufladungSchwelle: null, aufladungZiel: null };
  assert.equal(guthabenFehler({ ...leer, eurKurs: 0.87 }), null);
  assert.match(guthabenFehler({ ...leer, eurKurs: 0 }) ?? '', /Euro-Kurs/);
  assert.match(guthabenFehler({ ...leer, eurKurs: 12 }) ?? '', /Euro-Kurs/);
});

test('Kachel: genutztes Guthaben in Euro, Anteil und Reichweite bis zum errechneten Termin', () => {
  assert.equal(kachelInhalt(null, null, 0.87), null);
  const p = { leerAm: null, aufladungAm: '2027-09-16', tage: 274, unsicher: true };
  const k = kachelInhalt({ verbraucht: 0.5363, startBetrag: 20, aufgeladen: 0 }, p, 0.87)!;
  assert.equal(k.genutzt, euro(0.5363 * 0.87));
  assert.equal(k.genutzt, '0,47 €');
  assert.equal(k.vonGesamt, '17,40 €');
  assert.equal(k.rest, '16,93 €');
  assert.ok(Math.abs(k.anteil - 0.5363 / 20) < 1e-9);
  assert.equal(k.reichtBis, '16.09.2027');
  assert.equal(k.unsicher, true);
  assert.equal(k.knapp, false);
  // Aufladungen zählen zum Gesamtguthaben; ohne Aufladung gilt „leer am“; unter 30 Tagen kritisch
  const k2 = kachelInhalt({ verbraucht: 30, startBetrag: 20, aufgeladen: 15 }, { leerAm: '2027-01-02', aufladungAm: null, tage: 17, unsicher: false }, 1)!;
  assert.equal(k2.vonGesamt, '35,00 €');
  assert.equal(euro(1234.5), '1.235 €');
  assert.equal(k2.reichtBis, '02.01.2027');
  assert.equal(k2.knapp, true);
  assert.equal(kachelInhalt({ verbraucht: 1, startBetrag: 20, aufgeladen: 0 }, null, 1)!.reichtBis, null);
});

test('Kachel: steht im Modul tco hinter „Einstellungen“ und öffnet das Kapitel Claude-Verbrauch', () => {
  const k = lesen('modules/tco/web/claudeKachel.ts');
  assert.match(k, /path: '\/admin\/einstellungen\?kapitel=tco\.claude'/);
  assert.match(k, /permission: 'tco\.kiverbrauch:display'/);
  assert.match(k, /neben: '\/admin\/einstellungen'/);
  assert.match(lesen('modules/tco/web/index.ts'), /startKacheln: \[claudeKachel\]/);
  assert.match(lesen('modules/tco/web/index.ts'), /id: 'claude'.*permission: 'tco\.kiverbrauch:display'/);
});
