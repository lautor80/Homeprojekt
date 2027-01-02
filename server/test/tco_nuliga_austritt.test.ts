/**
 * nuLiga-Austritte: Meldelisten lesen, Kandidaten bewerten (gemeldet / Löschzeitraum / ohne ID-Nr.) und das Browser-Skript
 * gegen eine kleine nachgebaute nuLiga (Mitglieder, Personenseite, Lizenzlöschung) – ohne Datenbank.
 * Alle Namen sind erfunden.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bewerten, gleichePerson, imLoeschzeitraum, inListeSuchen, listeAktuell, meldungenAbrufen, poolLesen, poolUebersichtLesen, saisonAktuell, type Kandidat,
} from '../../modules/tco/server/sport/nuliga-austritt-logik.js';
import { AUSTRITTSLAUF_JS, LISTE_JS, austrittslaufSkript, istMitgliederliste } from '../../modules/tco/server/sport/nuliga-austrittslauf.js';

// ---------------------------------------------------------------- Zeitraum und Saisons

test('Löschzeitraum 1.12.–15.3. und laufende/kommende Saisons', () => {
  assert.equal(imLoeschzeitraum('2027-01-15'), true);
  assert.equal(imLoeschzeitraum('2026-12-01'), true);
  assert.equal(imLoeschzeitraum('2027-03-15'), true);
  assert.equal(imLoeschzeitraum('2027-03-16'), false);
  assert.equal(imLoeschzeitraum('2026-11-30'), false);
  assert.equal(saisonAktuell('Winter 2026/2027', '2027-01-10'), true);
  assert.equal(saisonAktuell('Winter 2025/2026', '2027-01-10'), false);
  assert.equal(saisonAktuell('Sommer 2026', '2027-01-10'), false);
  assert.equal(saisonAktuell('Sommer 2027', '2027-01-10'), true);
  assert.equal(saisonAktuell('Winter 26/27', '2027-01-10'), true);
});

// ---------------------------------------------------------------- Meldelisten (öffentliche nuLiga-Seiten)

const UEBERSICHT = (club: string) => `<h1>Namentliche Mannschaftsmeldung</h1>
  <h2>Winter 2026/2027</h2>
  <a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools?club=${club}&amp;seasonName=Winter+2026%2F2027&amp;contestType=Herren+30">Herren 30</a>
  <a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools?club=${club}&amp;seasonName=Winter+2026%2F2027&amp;contestType=Junioren+U15">Junioren U15</a>
  <h2>Sommer 2026</h2>
  <a href="/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools?club=${club}&amp;seasonName=Sommer+2026&amp;contestType=Herren">Herren</a>`;
const POOL = (zeilen: string[][]) => `<table><tr><th>Rang</th><th>LK</th><th>ID-Nummer</th><th>Name, Vorname (Jahrgang)</th><th>Nation</th><th>Spieler-Nr.</th><th>Info</th><th>SG</th><th>MF</th></tr>
  ${zeilen.map((z) => `<tr>${z.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}</table>`;

test('Meldelisten: Übersicht, Spielerzeilen, nur laufende Saisons', async () => {
  const l = poolUebersichtLesen(UEBERSICHT('223'));
  assert.deepEqual(l.map((x) => `${x.saison}|${x.konkurrenz}`), ['Winter 2026/2027|Herren 30', 'Winter 2026/2027|Junioren U15', 'Sommer 2026|Herren']);
  assert.match(l[0].url, /club=223&seasonName=Winter%202026%2F2027&contestType=Herren%2030$/);

  const p = poolLesen(POOL([
    ['1', 'LK2,2', '19912345', 'Brenner, Jan (1996)', '', '145563', '', '128', 'MF'],
    ['2', 'LK5,3', '18712345', 'Gro&szlig;, Alexander (1980)', '', '72118', '', '301', ''],
    ['3', 'LK25,0', '', 'R&#8217;ahmi, Lea (2015)', '', '', '', '', ''],
  ]), 'SG', 'Winter 2026/2027', 'Herren 30');
  assert.deepEqual(p.map((x) => [x.id_nr, x.nachname, x.vorname, x.jahrgang]), [
    ['19912345', 'Brenner', 'Jan', 1996], ['18712345', 'Groß', 'Alexander', 1980], [null, 'R’ahmi', 'Lea', 2015],
  ]);

  const abgerufen: string[] = [];
  const r = await meldungenAbrufen('2027-01-10', async (url) => {
    abgerufen.push(url);
    if (!url.includes('seasonName')) return UEBERSICHT(/club=(\d+)/.exec(url)![1]);
    return POOL([['1', 'LK9,0', '10912345', 'Kern, Paula (2012)', '', '', '', '', '']]);
  });
  assert.equal(abgerufen.length, 2 + 4, 'zwei Übersichten, je zwei Winter-Listen – Sommer 2026 ist vorbei');
  assert.equal(r.spieler.length, 4);
  assert.equal(r.listen.length, 4);

  // unlesbare Seite: lieber abbrechen als „nicht gemeldet“
  await assert.rejects(meldungenAbrufen('2027-01-10', async () => '<html>Wartung</html>'), /nicht lesbar/);
  await assert.rejects(meldungenAbrufen('2027-01-10', async (url) => (url.includes('seasonName') ? '<table></table>' : UEBERSICHT('223'))), /ohne lesbare Spieler/);
});

// ---------------------------------------------------------------- Bewertung

const k = (adrnr: string, nachname: string, vorname: string, geburtsdatum: string, id_nr: string | null): Kandidat =>
  ({ adrnr, nachname, vorname, geburtsdatum, id_nr, austritt: '2026-12-31', mitglnrn: '' });

test('Bewertung: gemeldet über ID-Nr. oder Name + Jahrgang, sonst bereit bzw. ohne ID-Nr.; außerhalb des Zeitraums gesperrt', () => {
  const gemeldet = poolLesen(POOL([
    ['1', 'LK9,0', '10912345', 'Kern, Paula (2012)', '', '', '', '', ''],
    ['2', 'LK12,0', '', 'Weiland, Tobias Karl (1981)', '', '', '', '', ''],
  ]), 'TC Oberthal', 'Winter 2026/2027', 'Junioren U15');
  const liste = [
    k('1', 'Kern', 'Paula', '2012-03-04', '10912345'),
    k('2', 'Weiland', 'Tobias', '1981-07-01', null),
    k('3', 'Weiland', 'Tobias', '1979-07-01', null),
    k('4', 'Ostler', 'Hanna', '1990-01-01', '29912345'),
  ];
  const b = bewerten(liste, gemeldet, '2027-01-10');
  assert.deepEqual(b.map((x) => x.status), ['gemeldet', 'gemeldet', 'ohne_id', 'bereit']);
  assert.equal(b[0].meldung, 'TC Oberthal: Junioren U15 (Winter 2026/2027)');
  assert.deepEqual(b.map((x) => x.auswaehlbar), [false, false, true, true]);
  // andere ID-Nr. bei gleichem Namen: nicht dieselbe Person
  assert.equal(gleichePerson(k('5', 'Kern', 'Paula', '2012-03-04', '10999999'), gemeldet[0]), false);
  // März: nichts mehr freigebbar, gemeldet bleibt gemeldet
  assert.deepEqual(bewerten(liste, gemeldet, '2027-04-01').map((x) => x.status), ['gemeldet', 'gemeldet', 'zeitraum', 'zeitraum']);
});

test('Mitgliederliste aus Spielerdaten: fehlt in nuLiga → nicht_in_nuliga, ID-Nr. ergänzen, Meldung hat Vorrang, alte Liste zählt nicht', () => {
  const gemeldet = poolLesen(POOL([['1', 'LK9,0', '10977777', 'Quast, Jonte (2011)', '', '', '', '', '']]), 'TC Oberthal', 'Winter 2026/2027', 'Junioren U18');
  const liste = { stand: '2027-01-05', personen: [
    { nachname: 'Ostler', vorname: 'Hanna', geburtsdatum: '1990-01-01', id_nr: '29912345' },
    { nachname: 'Brück', vorname: 'Ilka Marie', geburtsdatum: '1985-05-05', id_nr: '28855555' },
  ] };
  const kand = [
    k('11', 'Ostler', 'Hanna', '1990-01-01', '29912345'),   // steht drin → bereit
    k('12', 'Brück', 'Ilka', '1985-05-05', null),           // ohne ID-Nr., eindeutig über Name + Geburtsdatum → ID ergänzt
    k('13', 'Zeller', 'Uwe', '1970-02-02', '17011111'),     // fehlt → nicht mehr in nuLiga
    k('14', 'Quast', 'Jonte', '2011-04-04', '10977777'),    // fehlt in der Liste, aber gemeldet → bleibt gemeldet
  ];
  const b = bewerten(kand, gemeldet, '2027-01-10', liste);
  assert.deepEqual(b.map((x) => x.status), ['bereit', 'bereit', 'nicht_in_nuliga', 'gemeldet']);
  assert.deepEqual(b.map((x) => x.inListe), [true, true, false, false]);
  assert.equal(b[1].id_nr, '28855555');
  assert.match(b[1].hinweis!, /ID-Nr\. aus der nuLiga-Mitgliederliste vom 05\.01\.2027 ergänzt/);
  assert.deepEqual(b.map((x) => x.auswaehlbar), [true, true, true, false]);
  // andere ID-Nr. bei gleichem Namen und Geburtsdatum: nicht dieselbe Person
  assert.equal(inListeSuchen(k('15', 'Brück', 'Ilka', '1985-05-05', '28899999'), liste.personen), null);
  // ohne Geburtsdatum kein Treffer über den Namen
  assert.equal(inListeSuchen({ ...k('16', 'Brück', 'Ilka', '1985-05-05', null), geburtsdatum: null }, liste.personen), null);
  // Liste älter als 60 Tage: wird nicht ausgewertet – wie ohne Liste
  assert.equal(listeAktuell('2026-11-01', '2027-01-10'), false);
  const alt = bewerten(kand, gemeldet, '2027-01-10', { ...liste, stand: '2026-11-01' });
  assert.deepEqual(alt.map((x) => x.status), ['bereit', 'ohne_id', 'bereit', 'gemeldet']);
  assert.deepEqual(alt.map((x) => x.inListe), [null, null, null, null]);
  // ohne Liste unverändert wie bisher
  assert.deepEqual(bewerten(kand, gemeldet, '2027-01-10').map((x) => x.status), ['bereit', 'ohne_id', 'bereit', 'gemeldet']);
});

// ---------------------------------------------------------------- Browser-Skript gegen eine nachgebaute nuLiga

interface Person { name: string; geb: string; id: string; gemeldet: string; lizenz: boolean; pass: boolean }
class El {
  children: El[] = []; attrs: Record<string, string> = {}; value = ''; checked = false; selectedIndex = -1; form: El | null = null; type = '';
  constructor(public tagName: string, public eigen = '', public href = '') {}
  /** wie im Browser: eigener Text und der aller Kinder */
  get textContent(): string { return [this.eigen, ...this.children.map((c) => c.textContent)].filter(Boolean).join(' '); }
  add(...c: El[]) { for (const x of c) { this.children.push(x); x.setForm(this.tagName === 'FORM' ? this : this.form); } return this; }
  setForm(f: El | null) { if (this.tagName !== 'FORM') { this.form = f; this.children.forEach((c) => c.setForm(f)); } }
  all(): El[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel: string): El[] { const t = sel.split(',').map((s) => s.trim().toUpperCase()); return this.all().filter((e) => t.includes(e.tagName)); }
  requestSubmit(b: El): void { nu.submit(this, b); }
}
const td = (t: string, ...c: El[]) => new El('TD', t).add(...c);
const input = (type: string, value = '') => { const e = new El('INPUT'); e.type = type; e.value = value; return e; };
const MENU = () => [new El('A', 'Mitglieder', 'nu:mitglieder'), new El('A', 'Spiellizenzverwaltung', 'nu:slv')];

type Seite = El & { body: El; documentElement: { innerHTML: string } };
/** Mini-nuLiga: Zustand und Seiten */
const nu = {
  /** merkeOffen: wie nuLiga die zuletzt geöffnete Person unter „Mitglieder“ wieder zeigen, bis „Abbrechen“ oder das Löschen sie schließt */
  merkeOffen: false, offen: null as string | null,
  personen: [] as Person[], seite: null as unknown as Seite, aufrufe: 0,
  doc(body: El, html = ''): Seite { const d: Seite = Object.assign(body, { body, documentElement: { innerHTML: html } }); this.seite = d; return d; },
  mitglieder(suche = '', html = ''): Seite {
    const f = new El('FORM').add(new El('SELECT'), input('text', ''), input('submit', 'Mitglieder anzeigen'));
    const tab = new El('TABLE');
    if (suche) {
      for (const p of this.personen.filter((x) => x.name.startsWith(`${suche},`))) {
        tab.add(new El('TR').add(td('', new El('A', p.name, `nu:person:${p.name}`)), td(p.geb), td(p.id), td('ja')));
      }
    }
    return this.doc(new El('BODY').add(...MENU(), new El('H1', 'Vereinsmitglieder'), f, tab), html);
  },
  person(name: string): Seite {
    const p = this.personen.find((x) => x.name === name)!;
    const f = new El('FORM').add(new El('FIELDSET', `gemeldet bei ${p.gemeldet}`), input('submit', 'Abbrechen'), input('submit', 'Mitgliedschaft beenden'));
    return this.doc(new El('BODY').add(...MENU(), new El('H1', `TC Oberthal - ${p.name}`), f));
  },
  lizenz(suche = ''): Seite {
    const f = new El('FORM').add(input('text', ''), input('submit', 'Lizenzspieler suchen'));
    const tab = new El('FORM');
    for (const p of this.personen.filter((x) => x.lizenz && suche && x.name.startsWith(`${suche},`))) {
      tab.add(new El('TR').add(td(p.name), td(p.geb), td('111'), td(p.id), td('', input('checkbox'))));
    }
    tab.add(input('submit', 'Spiellizenzen löschen'));
    return this.doc(new El('BODY').add(...MENU(), new El('H1', 'Lizenzlöschung'), f, tab));
  },
  gehe(href: string): Seite {
    this.aufrufe++;
    if (href === 'nu:mitglieder') return this.merkeOffen && this.offen ? this.person(this.offen) : this.mitglieder();
    if (href === 'nu:slv') return this.doc(new El('BODY').add(...MENU(), new El('A', 'Lizenzlöschung', 'nu:lizenz')));
    if (href === 'nu:lizenz') return this.lizenz();
    if (href.startsWith('nu:person:')) this.offen = href.slice(10);
    if (href.startsWith('nu:person:')) return this.person(href.slice(10));
    throw new Error(href);
  },
  submit(form: El, b: El): Seite {
    this.aufrufe++;
    const text = form.querySelectorAll('input').find((e) => e.type === 'text')?.value ?? '';
    if (b.value === 'Mitglieder anzeigen') return this.mitglieder(text);
    if (b.value === 'Abbrechen') { this.offen = null; return this.mitglieder(); }
    if (b.value === 'Lizenzspieler suchen') return this.lizenz(text);
    if (b.value === 'Spiellizenzen löschen') {
      for (const tr of form.children.filter((x) => x.tagName === 'TR')) {
        if (tr.querySelectorAll('input')[0].checked) this.personen.find((p) => p.name === tr.children[0].textContent)!.lizenz = false;
      }
      return this.lizenz();
    }
    if (b.value === 'Mitgliedschaft beenden') {
      const name = this.seite.querySelectorAll('h1')[0].textContent.replace('TC Oberthal - ', '');
      const p = this.personen.find((x) => x.name === name)!;
      if (p.lizenz || p.pass) {
        return this.doc(new El('BODY').add(...MENU(), new El('H1', `TC Oberthal - ${name}`),
          new El('DIV', `Information zur Löschung ${name} wurde für die Löschung vorgemerkt. Aufgrund folgender Abhängigkeiten ist eine Löschung derzeit nicht möglich: Dieses Mitglied hat eine aktive Spielberechtigung (Pass) und kann daher nicht gelöscht werden.`)));
      }
      this.personen = this.personen.filter((x) => x !== p);
      this.offen = null;
      return this.mitglieder('', `<script>alert('Folgende Mitglieder wurden gel\\u00F6scht:\\n- ${name}')</script>`);
    }
    throw new Error(b.value);
  },
};

function aufbauen() {
  const fabrik = new Function(`return ${AUSTRITTSLAUF_JS}`)() as (e: unknown) => {
    starten(d: unknown): Promise<string>; fortsetzen(): Promise<string>; abbrechen(): void; zustand(): unknown;
    hilfen: { zeileFinden(l: unknown[], p: unknown): { zeile: unknown; mehrdeutig: boolean }; auswerten(h: string, t: string): { ergebnis: string; text: string } | null };
  };
  let speicher: unknown = null;
  const gemeldet: Record<string, unknown>[] = [];
  const anzeige: string[] = [];
  const env = {
    doc: nu.mitglieder(),
    laden: async (aktion: (f: { src: string }) => void) => {
      const f = { set src(v: string) { nu.gehe(v); }, get src() { return ''; } };
      aktion(f);
      return nu.seite;
    },
    speicher: { lesen: () => (speicher ? JSON.parse(JSON.stringify(speicher)) : null), schreiben: (s: unknown) => { speicher = s; } },
    senden: async (_url: string, body: Record<string, unknown>) => { gemeldet.push(body); return true; },
    zeigen: (z: { text: string }) => { anzeige.push(z.text); },
  };
  return { lauf: fabrik(env), gemeldet, anzeige };
}

test('Austrittslauf: Lizenz löschen, Mitglied beenden, Gemeldete und Unbekannte nicht anfassen', async () => {
  nu.personen = [
    { name: 'Ahrens, Mila', geb: '01.02.1990', id: '29900001', gemeldet: '', lizenz: true, pass: false },
    { name: 'Ahrens, Tom', geb: '05.06.2012', id: '11100002', gemeldet: 'Winter 2026/2027: Junioren U15', lizenz: true, pass: false },
    { name: 'Brandt, Ole', geb: '07.08.1975', id: '17500003', gemeldet: '', lizenz: false, pass: true },
  ];
  const { lauf, gemeldet, anzeige } = aufbauen();
  const r = await lauf.starten({
    typ: 'tco-austrittslauf', token: 't'.repeat(30), rueckmeldung: 'https://portal/rueck', personen: [
      { adrnr: '1', nachname: 'Ahrens', vorname: 'Mila', geburtsdatum: '1990-02-01', id_nr: '29900001' },
      { adrnr: '2', nachname: 'Ahrens', vorname: 'Tom', geburtsdatum: '2012-06-05', id_nr: '11100002' },
      { adrnr: '3', nachname: 'Brandt', vorname: 'Ole', geburtsdatum: '1975-08-07', id_nr: '17500003' },
      { adrnr: '4', nachname: 'Celik', vorname: 'Ada', geburtsdatum: '1980-01-01', id_nr: null },
    ],
  });
  assert.equal(r, 'ende');
  assert.deepEqual(gemeldet.map((g) => [g.adrnr, g.ergebnis, g.lizenz]), [
    ['1', 'geloescht', 'geloescht'], ['2', 'gemeldet', null], ['3', 'vorgemerkt', 'keine'], ['4', 'nicht_gefunden', null],
  ]);
  assert.match(String(gemeldet[2].text), /aktive Spielberechtigung/);
  // der Gemeldete behält Lizenz und Mitgliedschaft
  assert.deepEqual(nu.personen.map((p) => [p.name, p.lizenz]), [['Ahrens, Tom', true], ['Brandt, Ole', false]]);
  assert.equal(lauf.zustand(), null);
  assert.match(anzeige.at(-1)!, /1 gelöscht, 1 nur vorgemerkt, 1 gemeldet, 1 nicht gefunden/);
});

test('Austrittslauf: zeigt „Mitglieder“ noch die zuletzt geöffnete Person, verlässt das Skript sie über „Abbrechen“', async () => {
  nu.personen = [
    { name: 'Ahrens, Mila', geb: '01.02.1990', id: '29900001', gemeldet: '', lizenz: true, pass: true },
    { name: 'Brandt, Ole', geb: '07.08.1975', id: '17500003', gemeldet: 'Winter 2026/2027: Herren 50', lizenz: false, pass: false },
    { name: 'Celik, Ada', geb: '01.01.1980', id: '18000004', gemeldet: '', lizenz: true, pass: false },
  ];
  nu.merkeOffen = true; nu.offen = null;
  try {
    const { lauf, gemeldet } = aufbauen();
    const r = await lauf.starten({
      typ: 'tco-austrittslauf', token: 't'.repeat(30), rueckmeldung: 'https://portal/rueck', personen: [
        { adrnr: '1', nachname: 'Ahrens', vorname: 'Mila', geburtsdatum: '1990-02-01', id_nr: '29900001' },
        { adrnr: '2', nachname: 'Brandt', vorname: 'Ole', geburtsdatum: '1975-08-07', id_nr: '17500003' },
        { adrnr: '3', nachname: 'Celik', vorname: 'Ada', geburtsdatum: '1980-01-01', id_nr: '18000004' },
      ],
    });
    assert.equal(r, 'ende');
    assert.deepEqual(gemeldet.map((g) => [g.adrnr, g.ergebnis]), [['1', 'vorgemerkt'], ['2', 'gemeldet'], ['3', 'geloescht']]);
    assert.deepEqual(nu.personen.map((p) => p.name), ['Ahrens, Mila', 'Brandt, Ole']);
  } finally { nu.merkeOffen = false; nu.offen = null; }
});

test('Austrittslauf: Zuordnung über ID-Nr. bzw. Name + Geburtsdatum, mehrdeutig = kein Treffer, Ergebnis erkennen', () => {
  const { lauf } = aufbauen();
  const z = (name: string, geb: string, ...ids: string[]) => ({ name, geb, ids, link: null, kreuz: null });
  const liste = [z('Gross, Alexander', '01.02.1980', '18712345'), z('Groß, Jonas', '22.11.2014'), z('Groß, Jonas', '22.11.2014'), z('Feidt, Dr. Stefan', '27.11.1953')];
  const f = lauf.hilfen.zeileFinden;
  assert.equal(f(liste, { nachname: 'Groß', vorname: 'Alexander', geburtsdatum: '1980-02-01', id_nr: '18712345' }).zeile, liste[0], 'über die ID-Nr. trotz Schreibweise');
  assert.equal(f(liste, { nachname: 'Groß', vorname: 'Jonas', geburtsdatum: '2014-11-22', id_nr: null }).mehrdeutig, true);
  assert.equal(f(liste, { nachname: 'Feidt', vorname: 'Stefan', geburtsdatum: '1953-11-27', id_nr: null }).zeile, liste[3], 'Titel „Dr.“ im Vornamen');
  assert.equal(f(liste, { nachname: 'Gross', vorname: 'Alexander', geburtsdatum: '1980-02-01', id_nr: '99999999' }).zeile, null, 'andere ID-Nr.: nicht dieselbe Person');
  const a = lauf.hilfen.auswerten;
  assert.equal(a("alert('Folgende Mitglieder wurden gel\\u00F6scht:')", '')!.ergebnis, 'geloescht');
  assert.equal(a('', 'Das Mitglied kann nicht gelöscht werden, da das Mitglied noch aktiv gemeldet ist.')!.ergebnis, 'gemeldet');
  assert.equal(a('', 'x wurde für die Löschung vorgemerkt. Aufgrund folgender Abhängigkeiten ist eine Löschung derzeit nicht möglich: Pass aktiv.')!.text, 'Pass aktiv');
  assert.equal(a('', 'irgendwas'), null);
});

test('Austrittslauf: falsche Zwischenablage, nicht im Vereinsbereich, Benutzerskript', async () => {
  const { lauf, anzeige } = aufbauen();
  assert.equal(await lauf.starten({ typ: 'tco-sammellauf' }), 'fehler');
  assert.match(anzeige.at(-1)!, /kein Austrittslauf/);
  const code = austrittslaufSkript('https://portal.tc-oberthal.de');
  assert.match(code, /@connect {6}portal\.tc-oberthal\.de/);
  assert.match(code, /sandbox', 'allow-forms allow-same-origin'/);
  assert.ok(!/allow-scripts/.test(code), 'Rahmen ohne Skripte – keine blockierenden nuLiga-Meldungen');
  assert.doesNotThrow(() => new Function(code.replace(/^\/\/.*$/gm, '')));
});

// ---------------------------------------------------------------- Mitgliederliste ans Portal senden (Spielerdaten)

const CSV = 'Nachname;Vorname;Geburtsname;Geburtsort;GebDatum;LK;ID-Nr;SB\r\nAhrens;Mila;;;01.02.1990;LK12,4;29900001;ja\r\n';

/** nachgebaute nuLiga: jeder Link gilt nur einmal, der Export braucht zwei Refresh-Runden */
function nuListe(opt: { mitDownload?: boolean; runden?: number } = {}) {
  const benutzt = new Set<string>();
  const abgerufen: string[] = [];
  let runde = 0;
  const holen = async (url: string, binaer: boolean) => {
    abgerufen.push(url);
    if (benutzt.has(url)) return { status: 200, typ: 'text/html', refresh: '', text: '<h1>Missing Page Error</h1> You backtracked too far.' };
    benutzt.add(url);
    const pfad = new URL(url).pathname;
    if (pfad === '/wo/mitglieder') {
      return { status: 200, typ: 'text/html', refresh: '', text: `<a href="/wo/neu">Neues Mitglied hinzufügen...</a>${opt.mitDownload === false ? '' : '<a href="/wo/5.1?a=1&amp;x=1">Download Mitgliederdaten (Excel, csv)</a>'}` };
    }
    if (pfad.startsWith('/wo/5.1') || pfad.startsWith('/wo/meta')) {
      runde++;
      if (runde <= (opt.runden ?? 2)) return { status: 200, typ: 'text/html', refresh: `3;url=/wo/meta${runde}.WOMetaRefresh`, text: '<h2>Der gewünschte Export wird vorbereitet. Bitte warten ...</h2>' };
      return { status: 200, typ: 'text/html', refresh: '', text: '<p>Der Export ist abgeschlossen. <a href="/download/abc">Mitgliederdaten_20261207131042.csv</a></p>' };
    }
    if (pfad === '/download/abc' && binaer) return { status: 200, typ: 'text/csv', refresh: '', base64: Buffer.from(CSV, 'latin1').toString('base64') };
    return { status: 404, typ: 'text/html', refresh: '', text: '' };
  };
  const gesendet: Record<string, unknown>[] = [];
  const anzeige: string[] = [];
  const fabrik = new Function(`return ${LISTE_JS}`)() as (e: unknown) => { senden(a: unknown): Promise<string>; hilfen: { refreshZiel(r: unknown): string | null } };
  const liste = fabrik({
    doc: { querySelectorAll: () => [{ textContent: ' Mitglieder ', href: 'https://stb.liga.nu/wo/mitglieder' }, { textContent: 'Meldung', href: 'https://stb.liga.nu/wo/meldung' }] },
    basis: 'https://stb.liga.nu/wo/start',
    holen, warten: async () => {}, zeigen: (z: { text: string }) => { anzeige.push(z.text); },
    senden: async (_url: string, body: Record<string, unknown>) => { gesendet.push(body); return { ok: true, text: '' }; },
  });
  return { liste, abgerufen, gesendet, anzeige };
}
const AUFTRAG = { typ: 'tco-mitgliederliste', v: 1, token: 't'.repeat(32), ziel: 'https://portal/api/m/tco/sport/spielerdaten/eingang' };

test('Mitgliederliste: Export in nuLiga auslösen, Refresh folgen, CSV mit LK ans Portal senden', async () => {
  const { liste, abgerufen, gesendet, anzeige } = nuListe();
  assert.equal(await liste.senden(AUFTRAG), 'ende');
  assert.deepEqual(abgerufen.map((u) => new URL(u).pathname), ['/wo/mitglieder', '/wo/5.1', '/wo/meta1.WOMetaRefresh', '/wo/meta2.WOMetaRefresh', '/download/abc']);
  assert.equal(new Set(abgerufen).size, abgerufen.length, 'jeder nuLiga-Link nur einmal');
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].token, AUFTRAG.token);
  assert.equal(gesendet[0].name, 'Mitgliederdaten_20261207131042.csv');
  const datei = Buffer.from(String(gesendet[0].datei), 'base64');
  assert.equal(datei.toString('latin1'), CSV, 'Datei unverändert (Bytes wie beim Download)');
  assert.ok(istMitgliederliste(datei));
  assert.match(anzeige.at(-1)!, /ans Portal gesendet/);
});

test('Mitgliederliste: falscher Abruf, fehlender Download-Link, Export wird nicht fertig, Kopfzeile', async () => {
  let x = nuListe();
  assert.equal(await x.liste.senden({ typ: 'tco-austrittslauf' }), 'fehler');
  assert.match(x.anzeige.at(-1)!, /kein Abruf aus dem Portal/);
  assert.equal(x.abgerufen.length, 0);
  x = nuListe({ mitDownload: false });
  assert.equal(await x.liste.senden(AUFTRAG), 'fehler');
  assert.match(x.anzeige.at(-1)!, /Download Mitgliederdaten“ nicht gefunden/);
  x = nuListe({ runden: 50 });
  assert.equal(await x.liste.senden(AUFTRAG), 'fehler');
  assert.match(x.anzeige.at(-1)!, /nicht fertig geworden/);
  assert.equal(x.gesendet.length, 0);
  assert.equal(x.liste.hilfen.refreshZiel({ refresh: '', text: '<meta http-equiv="refresh" content="3;url=/wo/7.WOMetaRefresh">' }), '/wo/7.WOMetaRefresh');
  assert.equal(istMitgliederliste(Buffer.from('Name;Betrag\n')), false);
  assert.equal(istMitgliederliste(Buffer.from('"Nachname","Vorname","LK","ID-Nr"\n')), true);
});

test('Benutzerskript enthält beide Aktionen', () => {
  const code = austrittslaufSkript('https://portal.tc-oberthal.de');
  assert.match(code, /Mitgliederliste ans Portal senden/);
  assert.match(code, /Austrittslauf starten/);
  assert.match(code, /@version {6}3/);
  assert.doesNotThrow(() => new Function(code.replace(/^\/\/.*$/gm, '')));
});
