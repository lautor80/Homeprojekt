/**
 * Jobs des Vereinsmoduls (modules/tco/server/jobs.ts) – ohne Datenbank: eindeutige Ids mit Präfix „tco.“, Texte, gültiger
 * Plan, Ausführungsrecht vorhanden; kein setInterval mehr in den Modulen (jede Funktion läuft als Job); abgeschaltete
 * Apps laufen nach Plan nicht (der Lauf wird verworfen) und von Hand nur mit Protokollzeile.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TCO_JOBS, autoErlaubt, belegJahre, geburtstagCfgFehler } from '../../modules/tco/server/jobs.js';
import { appId, modulId, schalterSetzen, schalterZustand } from '../src/funktionsschalter.js';
import type { JobKontext, JobStufe } from '../src/job-typen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dateien = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  if (d.isDirectory()) return d.name === 'node_modules' ? [] : dateien(p);
  return /\.ts$/.test(d.name) ? [p] : [];
});
const QUELLTEXT = ['server/src', 'modules/tco/server'].flatMap(dateien).map((datei) => ({ datei, text: fs.readFileSync(path.join(ROOT, datei), 'utf8') }));

test('tco-Jobs: eindeutige Ids mit Präfix „tco.“, Texte, Bereich, gültiger Plan', () => {
  assert.ok(TCO_JOBS.length >= 6, 'die bisherigen Hintergrundläufe fehlen');
  const ids = TCO_JOBS.map((j) => j.id);
  assert.equal(new Set(ids).size, ids.length, `doppelte Ids: ${ids.join(', ')}`);
  for (const j of TCO_JOBS) {
    assert.match(j.id, /^tco\.[a-z0-9_]+(\.[a-z0-9_]+)+$/, `${j.id}: Id „tco.<bereich>.<name>“`);
    assert.ok(j.text.trim().length >= 5, `${j.id}: Anzeigename fehlt`);
    assert.ok(j.beschreibung.trim().length >= 40, `${j.id}: Beschreibung fehlt oder ist zu knapp`);
    assert.match(j.bereich, /^[^→]+ → [^→]+$/, `${j.id}: Bereich als „Menübereich → App“`);
    const p = j.standardPlan;
    if (p.art === 'intervall') {
      assert.ok(Number.isInteger(p.minuten) && p.minuten >= 1 && p.minuten <= 7 * 1440, `${j.id}: Intervall ${p.minuten} Minuten`);
    } else {
      assert.equal(p.art, 'taeglich', `${j.id}: unbekannte Planart`);
      assert.match(p.uhrzeit, /^([01]\d|2[0-3]):[0-5]\d$/, `${j.id}: Uhrzeit ${p.uhrzeit}`);
      assert.ok(p.wochentage.every((t) => Number.isInteger(t) && t >= 1 && t <= 7), `${j.id}: Wochentage ${p.wochentage}`);
      assert.equal(new Set(p.wochentage).size, p.wochentage.length, `${j.id}: Wochentag doppelt`);
    }
    assert.equal(typeof j.ausfuehren, 'function');
  }
});

test('tco-Jobs: Ausführungsrecht ist ein vorhandenes Recht, die bisherigen Läufe sind eingeplant', () => {
  for (const j of TCO_JOBS) {
    assert.ok(j.recht, `${j.id}: Ausführungsrecht der Fach-App fehlt`);
    assert.match(j.recht!, /^[a-z]+\.[a-z0-9_]+:[a-z]+$/, `${j.id}: Recht ${j.recht}`);
    assert.ok(QUELLTEXT.some((q) => !q.datei.endsWith('jobs.ts') && q.text.includes(`'${j.recht}'`)), `${j.id}: Recht ${j.recht} gibt es sonst nirgends`);
  }
  // bisher per setInterval/setTimeout: nach der Installation eingeplant wie zuvor
  const bisher = { 'tco.platz.abolauf': 60, 'tco.instandhaltung.lauf': 60, 'tco.mitglieder.austritt': 360, 'tco.benutzer.rollenabgleich': 360, 'tco.mahnung.automatik': 1 };
  for (const [id, minuten] of Object.entries(bisher)) {
    const j = TCO_JOBS.find((x) => x.id === id);
    assert.ok(j, `${id} fehlt`);
    assert.deepEqual(j!.standardPlan, { art: 'intervall', minuten }, id);
    assert.notEqual(j!.standardEingeplant, false, `${id}: lief bisher von selbst`);
  }
  assert.equal(TCO_JOBS.find((x) => x.id === 'tco.mahnung.automatik')!.recht, 'tco.mahnung:execute');
  // neu angemeldete Knopf-Funktionen ändern den Betrieb nicht: nicht eingeplant
  for (const id of ['tco.jt.ferien', 'tco.halle.ep3import', 'tco.eingang.mailabruf', 'tco.halle.autozuordnung', 'tco.halle.sammelversand', 'tco.clubhaus.belege']) {
    assert.equal(TCO_JOBS.find((x) => x.id === id)?.standardEingeplant, false, `${id}: nur von Hand bzw. bewusst einplanen`);
  }
});

test('Hintergrundläufe nur als Job: kein setInterval in den Modulen tco, transport und miete', () => {
  const module = ['modules/tco/server', 'modules/transport/server', 'modules/miete/server'].filter((d) => fs.existsSync(path.join(ROOT, d))).flatMap(dateien);
  assert.ok(module.length > 50, 'Quelltext der Module nicht gefunden');
  const treffer = module.filter((d) => /\bsetInterval\(/.test(fs.readFileSync(path.join(ROOT, d), 'utf8')));
  assert.deepEqual(treffer, [], 'regelmäßige Läufe gehören als JobDef in modules/<modul>/server/jobs.ts');
});

// ---------------------------------------------------------------- Funktionsschalter (ohne Datenbank: der Lauf endet vor dem Laden der Fachfunktion)
const vorher = schalterZustand();
after(() => schalterSetzen(vorher));

function kontext(manuell: boolean) {
  const zeilen: { text: string; stufe: JobStufe }[] = [];
  let leer = false;
  const ctx: JobKontext = {
    laufId: 1, manuell, von: { id: null, name: manuell ? 'Admin' : 'system (Jobplanung)' }, signal: new AbortController().signal,
    log: (text, stufe = 'info') => { zeilen.push({ text, stufe }); }, leer: () => { leer = true; },
  };
  return { ctx, zeilen, istLeer: () => leer };
}

test('Funktionsschalter: abgeschaltete App läuft nach Plan nicht (Lauf verworfen), von Hand nur Protokollzeile', async () => {
  const aus = (ids: string[]) => schalterSetzen({ ids: new Set(ids), rechte: new Set(), routen: new Map() });
  const faelle: [string, string[]][] = [
    ['tco.platz.abolauf', [appId('tco', 'Platz buchen')]],
    ['tco.instandhaltung.lauf', [appId('tco', 'Schadensmeldungen')]],
    ['tco.benutzer.rollenabgleich', ['tco.benutzer.rollenabgleich']],
    ['tco.benutzer.rollenabgleich', [modulId('tco')]],
    ['tco.rundschreiben.wiederaufnahme', ['tco.rundschreiben.versand']],
    ['tco.jt.ferien', [appId('tco', 'Abrechnung Jugendtraining')]],
    ['tco.halle.ep3import', ['tco.halle.ep3import']],
    ['tco.halle.autozuordnung', ['tco.halle.auto']],
    ['tco.halle.autozuordnung', [appId('tco', 'Rechnungen verwalten')]],
    ['tco.eingang.mailabruf', [appId('tco', 'Dokumenteneingang')]],
    ['tco.halle.sammelversand', ['tco.halle.sammelversand']],
    ['tco.halle.sammelversand', [appId('tco', 'Rechnungen verwalten')]],
    ['tco.clubhaus.belege', [appId('tco', 'Clubhausabrechnung')]],
  ];
  for (const [id, ids] of faelle) {
    aus(ids);
    const j = TCO_JOBS.find((x) => x.id === id)!;
    const plan = kontext(false);
    const r1 = await j.ausfuehren(plan.ctx);
    assert.ok(plan.istLeer(), `${id}: Planlauf bei abgeschalteter App nicht verworfen`);
    assert.match(String(r1), /abgeschaltet.*nichts ausgeführt/, id);
    const hand = kontext(true);
    const r2 = await j.ausfuehren(hand.ctx);
    assert.match(String(r2), /abgeschaltet.*nichts ausgeführt/, `${id}: von Hand`);
    assert.deepEqual(hand.zeilen.map((z) => z.stufe), ['warnung'], `${id}: eine Protokollzeile von Hand`);
  }
  aus([]);
});

test('Job „Hallenbuchungen automatisch zuordnen“: nur erlaubte Buchungen (Vorauswahl des Dialogs) mit vorgeschlagenem Ziel', () => {
  const b = (bid: string, auswahl: boolean) => ({ bid, datum: '2026-11-0' + bid, auswahl });
  assert.deepEqual(autoErlaubt([
    { kunde: 'MEIER', ziel: 'RG-1', buchungen: [b('1', true), b('2', false), b('3', true)] },   // 2: noch nicht gespielt bzw. Preisfehler
    { kunde: 'MUSTER', ziel: '', buchungen: [b('4', true)] },                                   // ohne Ziel: neue Rechnung
    { kunde: 'NIX', ziel: 'NEU', buchungen: [b('5', false)] },                                  // nichts Erlaubtes: entfällt
  ]), [
    { kunde: 'MEIER', ziel: 'RG-1', buchungen: [{ bid: '1', datum: '2026-11-01' }, { bid: '3', datum: '2026-11-03' }] },
    { kunde: 'MUSTER', ziel: 'NEU', buchungen: [{ bid: '4', datum: '2026-11-04' }] },
  ]);
  const j = TCO_JOBS.find((x) => x.id === 'tco.halle.autozuordnung');
  assert.equal(j?.recht, 'tco.halle:edit');
  assert.equal(j?.bereich, 'Finanzen → Rechnungen verwalten');
});

test('Sammelversand der Hallenrechnungen als Job (Issue 680): Auswahl nach Mindestbetrag je Empfänger, Jobdefinition', async () => {
  const { versandAuswahl } = await import('../../modules/tco/server/halle/versandauswahl.js');
  const r = (rgnr: string, name: string, adrnr: string | null, betrag: number, hinweis: string | null = null) =>
    ({ rgnr, kunde: name.toUpperCase(), name, adrnr, betrag, email: hinweis ? '' : `${name.split(' ')[0].toLowerCase()}@example.org`, hinweis });
  const vorschlag = [
    r('1', 'Anna Zwei', '01', 12.1), r('2', 'Anna Zwei', '01', 7.9),            // erst zusammen 20,00 €: genau die Grenze
    r('3', 'Bert Klein', '02', 19.99),                                           // ein Cent darunter
    r('4', 'Cora Ohne', '03', 30, 'Keine E-Mail-Adresse gepflegt'),              // ab der Grenze, nicht versendbar
    r('5', 'Dora Leer', '04', 25), r('6', 'Dora Leer', '04', 0, 'Rechnung hat keine Positionen'),
    r('7', 'FREMD', null, 5, 'Keine Kundendaten'), r('8', 'FREMD', null, 5, 'Keine Kundendaten'),   // ohne Adressnummer: Name der Rechnung
  ];
  const { faellig, wartend } = versandAuswahl(vorschlag, { mindestbetrag: 20 });
  assert.deepEqual(faellig.map((g) => [g.name, g.summe, g.versendbar.map((x) => x.rgnr), g.gesperrt.map((x) => x.rgnr)]), [
    ['Anna Zwei', 20, ['1', '2'], []], ['Cora Ohne', 30, [], ['4']], ['Dora Leer', 25, ['5'], ['6']],
  ]);
  assert.equal(faellig[0].email, 'anna@example.org');
  assert.deepEqual(wartend.map((g) => [g.name, g.summe]), [['Bert Klein', 19.99], ['FREMD', 10]]);
  // Grenze 0: alles ist fällig; negative Grenze wie 0
  assert.equal(versandAuswahl(vorschlag, { mindestbetrag: 0 }).wartend.length, 0);
  assert.equal(versandAuswahl(vorschlag, { mindestbetrag: -5 }).faellig.length, 5);
  assert.deepEqual(versandAuswahl([], { mindestbetrag: 20 }), { faellig: [], wartend: [], ausgenommen: [] });

  // Altersgrenze: älteste Rechnung mindestens n Wochen alt → auch unter dem Mindestbetrag fällig; 0 Wochen = aus
  const alt = (rgnr: string, name: string, adrnr: string, betrag: number, angelegt_am: string, sperre = false) => ({ ...r(rgnr, name, adrnr, betrag), angelegt_am, sperre });
  const klein = [
    alt('10', 'Emil Alt', '10', 8, '2026-10-01'), alt('11', 'Emil Alt', '10', 4, '2026-12-01'),   // älteste 01.10.: am 26.11. genau 8 Wochen
    alt('12', 'Fritz Neu', '11', 8, '2026-11-20'),
    alt('13', 'Gerd Leer', '12', 0, '2026-01-01'),                                                  // leere Rechnung: Alter löst nichts aus
    alt('14', 'Hans Gesperrt', '13', 500, '2026-01-01', true),                                      // Sperre geht vor Betrag und Alter
  ];
  let a = versandAuswahl(klein, { mindestbetrag: 20, wochen: 8, heute: '2026-11-26' });
  assert.deepEqual(a.faellig.map((g) => [g.name, g.grund, g.aelteste, g.summe]), [['Emil Alt', 'ALTER', '2026-10-01', 12]]);
  assert.deepEqual(a.wartend.map((g) => g.name), ['Fritz Neu', 'Gerd Leer']);
  assert.deepEqual(a.ausgenommen.map((g) => [g.name, g.summe]), [['Hans Gesperrt', 500]]);
  a = versandAuswahl(klein, { mindestbetrag: 20, wochen: 8, heute: '2026-11-25' });
  assert.equal(a.faellig.length, 0, 'einen Tag vor Ablauf der 8 Wochen noch nicht');
  assert.equal(versandAuswahl(klein, { mindestbetrag: 20, wochen: 0, heute: '2027-12-31' }).faellig.length, 0, '0 Wochen: keine Altersgrenze');
  assert.equal(versandAuswahl(klein, { mindestbetrag: 10, wochen: 8, heute: '2026-11-26' }).faellig[0].grund, 'BETRAG', 'Betrag geht vor Alter');

  const j = TCO_JOBS.find((x) => x.id === 'tco.halle.sammelversand');
  assert.ok(j, 'Job fehlt');
  assert.equal(j!.recht, 'tco.halle:versand', 'Recht wie der Dialog Sammelversand');
  assert.equal(j!.bereich, 'Finanzen → Rechnungen verwalten');
  assert.deepEqual(j!.standardPlan, { art: 'taeglich', uhrzeit: '09:00', wochentage: [1] }, 'montags 09:00');
});

test('Geburtstagsglückwünsche: unter Mitglieder, nicht eingeplant, Recht „gratulieren“, ohne Unterschrift kein Versand', () => {
  const j = TCO_JOBS.find((x) => x.id === 'tco.jubilaeen.geburtstag');
  assert.ok(j, 'Job fehlt');
  assert.equal(j!.bereich, 'Mitglieder → Geburtstage');
  assert.equal(j!.standardEingeplant, false, 'sendet E-Mails – erst bewusst einplanen');
  assert.equal(j!.recht, 'tco.jubilaeen:gratulieren');
  assert.deepEqual(j!.standardPlan, { art: 'taeglich', uhrzeit: '09:00', wochentage: [] });
  assert.match(geburtstagCfgFehler('') ?? '', /Keine Unterschrift/);
  assert.match(geburtstagCfgFehler('   ') ?? '', /nichts gesendet/);
  assert.equal(geburtstagCfgFehler('Torsten Laub'), null);
});

test('Job „Getränkerechnungen aus neuen Belegen anlegen“ (#521): unter Clubhaus, nicht eingeplant, im ersten Quartal auch das Vorjahr', () => {
  const j = TCO_JOBS.find((x) => x.id === 'tco.clubhaus.belege');
  assert.ok(j, 'Job fehlt');
  assert.equal(j!.bereich, 'Clubhaus → Clubhausabrechnung');
  assert.equal(j!.recht, 'tco.clubhaus:edit');
  assert.equal(j!.standardEingeplant, false, 'legt Rechnungen an – erst bewusst einplanen');
  assert.deepEqual(j!.standardPlan, { art: 'taeglich', uhrzeit: '06:20', wochentage: [] });
  assert.deepEqual(belegJahre('2026-12-07'), [2026]);
  assert.deepEqual(belegJahre('2027-01-02'), [2026, 2027], 'Belege vom Dezember kommen im Januar');
  assert.deepEqual(belegJahre('2027-03-31'), [2026, 2027]);
  assert.deepEqual(belegJahre('2027-04-01'), [2027]);
});
