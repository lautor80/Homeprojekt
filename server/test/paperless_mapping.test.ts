/** Zentrale Paperless-Zuordnung: Vorlagen, Modifikatoren, Zusammenführen mit dem Standard */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anwenden, auswerten, erzeugtBeimUpload, REGEL_FELDER, rechteAus, vorschau, zusammenfuehren, type KontextDef } from '../src/lib/paperless-mapping.js';
import { TRANSPORT_KONTEXTE } from '../../modules/transport/server/paperless-kontexte.js';
import { Paperless } from '../src/lib/paperless.js';
import { K, TCO_KONTEXTE } from '../../modules/tco/server/paperless-kontexte.js';

const werte = { kunde: 'Holz Müller  GmbH', datei: 'Lieferschein 4711.pdf', betrag: 1344.9, angelegt_am: '2026-11-08', dokid: '4711', leer: '' };

test('auswerten: Platzhalter, Modifikatoren, Leerwerte', () => {
  assert.equal(auswerten('Auftrag {nr} – {datei|ohneEndung}', { ...werte, nr: '2026_0153' }).text, 'Auftrag 2026_0153 – Lieferschein 4711');
  assert.equal(auswerten('{kunde|upper|kurz:4}', werte).text, 'HOLZ');
  assert.equal(auswerten('{angelegt_am|datum}', werte).text, '08.11.2026');
  assert.equal(auswerten('{dokid|pad:6}', werte).text, '004711');
  assert.equal(auswerten('{betrag|betrag} EUR', werte).text, '1.344,90 EUR');
  assert.equal(auswerten('{unbekannt} {leer} x', werte).text, 'x');
  assert.equal(auswerten('{betrag}', werte).roh, 1344.9, 'Einzelplatzhalter liefert den Rohwert');
  assert.equal(auswerten('{betrag} EUR', werte).roh, undefined);
});

test('anwenden: Zahlwerte in Custom Fields, Tags, Datum nur bei gültigem ISO', () => {
  const z = anwenden({ titel: '{kunde}', tags: 'Auftrag {dokid}, Import, ', datum: '{angelegt_am}', felder: { Betrag: '{betrag}', DOKID: '{dokid|pad:6}', Leer: '{leer}' } }, werte);
  assert.equal(z.title, 'Holz Müller GmbH');
  assert.deepEqual(z.tags, ['Auftrag 4711', 'Import']);
  assert.equal(z.created, '2026-11-08');
  assert.equal(z.customFields.Betrag, 1344.9);
  assert.equal(z.customFields.DOKID, '004711');
  assert.equal(z.customFields.Leer, null);
  assert.equal(anwenden({ datum: 'heute' }, werte).created, undefined);
});

test('zusammenfuehren und vorschau', () => {
  const def: KontextDef = {
    id: 't', text: 'Test', platzhalter: [{ name: 'kunde', text: 'Kunde', beispiel: 'Beispiel AG' }, { name: 'betrag', text: 'Betrag', beispiel: 12.5 }],
    standard: { titel: 'Rechnung {kunde}', speicherpfad: 'Buchhaltung', felder: { Betrag: '{betrag}' } },
  };
  const r = zusammenfuehren(def.standard, { titel: 'RE {kunde}', felder: { Betrag: '{betrag}', Hinweis: 'neu' } });
  assert.equal(r.titel, 'RE {kunde}');
  assert.equal(r.speicherpfad, 'Buchhaltung', 'nicht überschriebene Felder bleiben Standard');
  assert.deepEqual(Object.keys(r.felder ?? {}), ['Betrag', 'Hinweis']);
  const v = vorschau(def, { titel: '' });
  assert.equal(v.title, '', 'leere Vorlage überschreibt bewusst');
  assert.equal(vorschau(def, {}).title, 'Rechnung Beispiel AG');
  assert.equal(vorschau(def, {}).customFields.Betrag, 12.5);
});

test('Berechtigungen: aus der Regel (Namen, durch Komma), alle leer = nicht setzen', () => {
  assert.equal(rechteAus({ titel: 'x' }, werte), null);
  assert.equal(anwenden({ titel: 'x' }, werte).rechte, null, 'ohne Angaben bleiben die Paperless-Rechte unangetastet');
  assert.deepEqual(rechteAus({ eigentuemer: 'admin', anzeigen_benutzer: 'Euroflex, Buero9, ', anzeigen_gruppen: 'Euroflex', bearbeiten_gruppen: 'Euroflex,Euroflex' }, werte), {
    eigentuemer: 'admin', anzeigen: { benutzer: ['Euroflex', 'Buero9'], gruppen: ['Euroflex'] }, bearbeiten: { benutzer: [], gruppen: ['Euroflex'] },
  });
  for (const f of ['eigentuemer', 'anzeigen_benutzer', 'anzeigen_gruppen', 'bearbeiten_benutzer', 'bearbeiten_gruppen']) assert.ok((REGEL_FELDER as readonly string[]).includes(f), f);
  // gespeicherte Regel überschreibt die Standard-Berechtigung feldweise
  assert.equal(zusammenfuehren({ eigentuemer: 'admin' }, { eigentuemer: 'buero9' }).eigentuemer, 'buero9');
});

test('Euroflex: alle Ablagekontexte standardmäßig Eigentümer admin, Anzeigen/Bearbeiten Benutzer und Gruppe Euroflex', () => {
  assert.ok(TRANSPORT_KONTEXTE.length >= 6);
  for (const k of TRANSPORT_KONTEXTE) {
    assert.deepEqual(anwenden(k.standard, {}).rechte, {
      eigentuemer: 'admin', anzeigen: { benutzer: ['Euroflex'], gruppen: ['Euroflex'] }, bearbeiten: { benutzer: ['Euroflex'], gruppen: ['Euroflex'] },
    }, k.id);
  }
});

// ------------------------------------------------------------------ vom Portal erzeugte Dokumente: nicht zum Auslesen an die KI

/** Paperless-Attrappe: Feldliste und Upload; `alt` = Fassung vor 2.19, die Werte beim Hochladen mit 400 ablehnt */
async function mitPaperless<T>(o: { felder: { id: number; name: string; data_type: string }[]; alt?: boolean; felderFehler?: boolean },
  tun: (pl: Paperless, uploads: (string | null)[]) => Promise<T>): Promise<T> {
  const uploads: (string | null)[] = [];
  const echt = globalThis.fetch;
  globalThis.fetch = (async (eingabe: string | URL | Request, init?: RequestInit) => {
    const u = String(eingabe);
    if (u.includes('/api/custom_fields/')) return o.felderFehler ? new Response('', { status: 403 }) : Response.json({ results: o.felder, next: null });
    if (u.includes('/post_document/')) {
      const cf = (init!.body as FormData).get('custom_fields') as string | null;
      uploads.push(cf);
      return o.alt && cf ? new Response('{"custom_fields":["ungültig"]}', { status: 400 }) : Response.json('task-1');
    }
    return Response.json({});
  }) as typeof fetch;
  try { return await tun(new Paperless({ url: 'http://paperless.test', token: 't' }), uploads); } finally { globalThis.fetch = echt; }
}
const DOKID = { id: 4, name: 'DOKID', data_type: 'string' };
const zuordnungVon = (def: KontextDef) => anwenden(def.standard, Object.fromEntries(def.platzhalter.map((x) => [x.name, x.name === 'dokid' ? '' : x.beispiel])));

test('erzeugte Dokumente: DOKID steht schon beim Hochladen – n8n überspringt sie; empfangene Belege werden weiter ausgelesen', async () => {
  await mitPaperless({ felder: [DOKID] }, async (pl, uploads) => {
    assert.deepEqual(await erzeugtBeimUpload(pl, K.halleRechnung, zuordnungVon(K.halleRechnung)), { 4: '2026_015' }, 'Wert der Regel');
    const cf = await erzeugtBeimUpload(pl, K.fiKontoauszug, zuordnungVon(K.fiKontoauszug));
    assert.deepEqual(cf, { 4: 'Portal' }, 'Platzhalter, bis die Dokumentnummer da ist');
    await pl.upload(Buffer.from('x'), 'a.pdf', { customFields: cf });
    assert.deepEqual(uploads, ['{"4":"Portal"}']);
    assert.equal(await erzeugtBeimUpload(pl, K.fiBeleg, zuordnungVon(K.fiBeleg)), undefined);
  });
  await mitPaperless({ felder: [{ ...DOKID, data_type: 'integer' }] }, async (pl) =>
    assert.deepEqual(await erzeugtBeimUpload(pl, K.vsProtokoll, zuordnungVon(K.vsProtokoll)), { 4: 0 }));
  await mitPaperless({ felder: [] }, async (pl) => assert.equal(await erzeugtBeimUpload(pl, K.vsProtokoll, zuordnungVon(K.vsProtokoll)), undefined));
  await mitPaperless({ felder: [], felderFehler: true }, async (pl) => assert.equal(await erzeugtBeimUpload(pl, K.vsProtokoll, zuordnungVon(K.vsProtokoll)), undefined));
});

test('Hochladen: lehnt ein älteres Paperless die Feldwerte ab, geht das Dokument ohne sie durch', async () => {
  await mitPaperless({ felder: [DOKID], alt: true }, async (pl, uploads) => {
    assert.equal(await pl.upload(Buffer.from('x'), 'a.pdf', { title: 'T', customFields: { 4: 'Portal' } }), 'task-1');
    assert.deepEqual(uploads, ['{"4":"Portal"}', null]);
  });
});

test('Kontexte: nur was von außen kommt oder jemand hochlädt, wird ausgelesen', () => {
  assert.deepEqual(TCO_KONTEXTE.filter((k) => !k.erzeugt).map((k) => k.id).sort(),
    ['fi.beleg', 'lsvs.bestaetigung', 'mitglied.antrag', 'mitglied.datei', 'upload', 'vorstand.anlage', 'zaehler.vertrag']);
});
