/**
 * Werte für die Platzhalter der Förderschreiben – alles, was das Portal schon weiß: Vereinsdaten, Förderstelle und
 * Förderung, Projekt mit Terminen, Kosten Plan/Ist, Eigenleistung, Mitglieder- und Mannschaftszahlen, Gemeinnützigkeit,
 * Vorstandsbeschluss und Unterzeichner. Was fehlt, bleibt null und erscheint in Word als gelbe Lücke.
 */
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '../../../../server/src/config.js';
import { BusinessError } from '../../../../server/src/errors.js';
import type { DocxTabelle, DocxWert } from '../../../../server/src/lib/docxvorlage.js';
import { dat, eur, heute, ibanFormat, runden, zahl } from '../format.js';
import { vereinLesen, type Db } from '../verein.js';
import { kontenStamm } from '../abschluss/logik.js';
import { kontoart } from '../finanz/logik.js';
import { geschlechtLsvs } from '../lsvs/logik.js';
import { BESCHEID, bescheidPruefen, cfgLesen as zuwCfgLesen } from '../zuwendung/logik.js';
import { MATERIAL_POSITION, projektSicht } from '../projekte/logik.js';
import { schlichterText } from '../vorstand/format.js';
import { auftragsbeginn, foerderungenLesen, texteLesen, type Foerderung } from './logik.js';
import { PLATZHALTER } from './platzhalter.js';
import { TB_ARTEN, TB_ART_TEXT, tbArtAus, tbKey } from './textbausteine.js';
import { unterlagenZurAuswahl, type UnterlageAuswahl } from '../unterlagen/logik.js';

// ---------------------------------------------------------------- Vorlagen
export interface Vorlage { key: string; name: string; art: 'ANTRAG' | 'NACHWEIS' | 'FREI'; stelle_id: number | null; dateiname: string; mitgeliefert: boolean; aktiv: boolean;
  hochgeladen_am: string | null; hochgeladen_von: string | null; platzhalter?: string[]; unbekannt?: string[];
  /** aus den Textbausteinen der Einstellungen (PDF im TCO-Layout, führend; auch als Word) – keine Word-Datei als Vorlage */
  textbausteine?: boolean }
const ORDNER = path.join(APP_ROOT, 'modules', 'tco', 'server', 'assets', 'foerderung');
/**
 * Die bisherigen Word-Vorlagen des Vereins: nur noch Ausgangspunkt für eigene Vorlagen (Einstellungen, herunterladen) –
 * im Dialog des Schreibens stehen stattdessen die Textbausteine (TB_VORLAGEN), aus denen PDF und Word im TCO-Layout entstehen.
 */
export const MITGELIEFERT: Vorlage[] = [
  { key: 'std:antrag', name: 'Antrag auf Zuschuss (frühere Word-Vorlage des Vereins)', art: 'ANTRAG', stelle_id: null, dateiname: 'antrag-zuschuss.docx', mitgeliefert: true, aktiv: false, hochgeladen_am: null, hochgeladen_von: null },
  { key: 'std:nachweis', name: 'Fertigstellung / Verwendungsnachweis (frühere Word-Vorlage des Vereins)', art: 'NACHWEIS', stelle_id: null, dateiname: 'verwendungsnachweis.docx', mitgeliefert: true, aktiv: false, hochgeladen_am: null, hochgeladen_von: null },
];
/** „Vorlagen“ aus den Textbausteinen – stehen im Dialog des Schreibens an erster Stelle */
export const TB_VORLAGEN: Vorlage[] = TB_ARTEN.map((art) => ({
  key: tbKey(art), name: `${TB_ART_TEXT[art]} (Textbausteine, TCO-Layout)`, art, stelle_id: null, dateiname: '', mitgeliefert: true, aktiv: true,
  hochgeladen_am: null, hochgeladen_von: null, textbausteine: true,
}));
export const tbVorlage = (key: string): Vorlage | null => { const art = tbArtAus(key); return art ? TB_VORLAGEN.find((x) => x.art === art) ?? null : null; };
export const ART_TEXT = { ANTRAG: 'Antrag', NACHWEIS: 'Verwendungsnachweis', FREI: 'Schreiben' } as const;

export async function vorlagenLesen(db: Db): Promise<Vorlage[]> {
  const r = await db`select id, name, art, stelle_id, dateiname, aktiv, hochgeladen_am::text as am, hochgeladen_von from tco.foe_vorlagen order by aktiv desc, lower(name)`;
  return [...MITGELIEFERT, ...r.map((v) => ({
    key: String(v.id), name: v.name as string, art: v.art as Vorlage['art'], stelle_id: v.stelle_id == null ? null : Number(v.stelle_id), dateiname: v.dateiname as string,
    mitgeliefert: false, aktiv: !!v.aktiv, hochgeladen_am: v.am as string, hochgeladen_von: (v.hochgeladen_von as string) ?? null,
  }))];
}

export async function vorlageDatei(db: Db, key: string): Promise<{ v: Vorlage; datei: Buffer }> {
  const std = MITGELIEFERT.find((x) => x.key === key);
  if (std) return { v: std, datei: fs.readFileSync(path.join(ORDNER, std.dateiname)) };
  const id = Number(key);
  const [r] = Number.isInteger(id) && id > 0 ? await db`select id, name, art, stelle_id, dateiname, aktiv, datei, hochgeladen_am::text as am, hochgeladen_von from tco.foe_vorlagen where id = ${id}` : [];
  if (!r) throw new BusinessError('Die Vorlage gibt es nicht (mehr).', 404);
  return {
    v: { key: String(r.id), name: r.name as string, art: r.art as Vorlage['art'], stelle_id: r.stelle_id == null ? null : Number(r.stelle_id), dateiname: r.dateiname as string,
      mitgeliefert: false, aktiv: !!r.aktiv, hochgeladen_am: r.am as string, hochgeladen_von: (r.hochgeladen_von as string) ?? null },
    datei: Buffer.from(r.datei as Uint8Array),
  };
}

// ---------------------------------------------------------------- Zählungen
/** Altersgruppen wie in den Anträgen des Vereins */
export const ALTERSGRUPPEN: { text: string; bis: number }[] = [
  { text: '0–6', bis: 6 }, { text: '7–14', bis: 14 }, { text: '15–18', bis: 18 }, { text: '19–26', bis: 26 }, { text: '27–40', bis: 40 }, { text: '41–60', bis: 60 }, { text: 'ab 61', bis: 999 },
];
export interface MitgliederZahl { gruppen: { text: string; m: number; w: number; d: number; gesamt: number }[]; ohne: number; summe: { m: number; w: number; d: number; gesamt: number } }

/** Alter am Stichtag in vollen Jahren */
export const alterAm = (geburt: string, stichtag: string) => {
  let a = Number(stichtag.slice(0, 4)) - Number(geburt.slice(0, 4));
  if (stichtag.slice(5) < geburt.slice(5, 10)) a -= 1;
  return a;
};

/** Mitglieder am Stichtag nach Altersgruppe und Geschlecht (Mitgliedschaft wie bei der LSVS-Bestandsmeldung: Eintritt bis Austritt) */
export function mitgliederZaehlen(m: { geburtsdatum: string | null; geschlecht: string | null; eintritt: string | null; austritt: string | null }[], stichtag: string): MitgliederZahl {
  const gruppen = ALTERSGRUPPEN.map((g) => ({ text: g.text, m: 0, w: 0, d: 0, gesamt: 0 }));
  let ohne = 0;
  for (const x of m) {
    if (!x.eintritt || x.eintritt > stichtag || (x.austritt && x.austritt < stichtag)) continue;
    const g = geschlechtLsvs(x.geschlecht);
    if (!x.geburtsdatum || !g) { ohne += 1; continue; }
    const alter = alterAm(x.geburtsdatum, stichtag);
    const z = gruppen[ALTERSGRUPPEN.findIndex((a) => alter <= a.bis)];
    z[g] += 1; z.gesamt += 1;
  }
  const summe = gruppen.reduce((s, z) => ({ m: s.m + z.m, w: s.w + z.w, d: s.d + z.d, gesamt: s.gesamt + z.gesamt }), { m: 0, w: 0, d: 0, gesamt: ohne });
  return { gruppen, ohne, summe };
}

export function mitgliederTabelle(z: MitgliederZahl): DocxTabelle {
  const divers = z.summe.d > 0;
  const zeile = (text: string, x: { m: number; w: number; d: number; gesamt: number }, art?: 'summe') =>
    ({ zellen: [text, String(x.m), String(x.w), ...(divers ? [String(x.d)] : []), String(x.gesamt)], art });
  return {
    spalten: [{ titel: 'Alter', breite: 2 }, { titel: 'männlich', rechts: true }, { titel: 'weiblich', rechts: true }, ...(divers ? [{ titel: 'divers', rechts: true }] : []), { titel: 'Gesamt', rechts: true }],
    zeilen: [
      ...z.gruppen.map((g) => zeile(g.text, g)),
      ...(z.ohne ? [{ zellen: ['ohne Geburtsdatum/Geschlecht', '', '', ...(divers ? [''] : []), String(z.ohne)] }] : []),
      zeile('Gesamt', z.summe, 'summe'),
    ],
  };
}

// ---------------------------------------------------------------- Werte
export interface Pruefpunkt { name: string; text: string; gruppe: string; ok: boolean }
export interface Vorbereitung {
  titel: string; dateiname: string; vorlage: Vorlage; platzhalter: string[]; unbekannt: string[];
  pruefliste: Pruefpunkt[]; hinweise: { art: 'Critical' | 'Negative' | 'Information'; text: string }[]; anlagen: string[];
}

const zeilen = (s: string | null | undefined) => (s && s.trim() ? s.replace(/\r/g, '').trim().split('\n').map((z) => z.trimEnd()) : null);
const std = (v: number) => zahl(v, v % 1 ? 1 : 0);
const leer = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const monat = (m: string) => `${['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'][Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export interface Optionen { datum?: string | null; anlagen?: string[] | null }
export interface FoerderWerte {
  werte: Record<string, DocxWert>; f: Foerderung; anlagen: string[]; hinweise: Vorbereitung['hinweise'];
  /** Textbausteine des Projekts mit ihrer Formatierung (Editor wie in den Protokollen) – für PDF und Word aus den Textbausteinen */
  formatiert: Record<string, string>;
  /** gültige Vereinsunterlagen zum Ankreuzen als Anlage */
  unterlagen: UnterlageAuswahl[];
}

/** Alle Werte einer Förderung für die Platzhalter, dazu die Vorschläge für die Anlagen */
export async function foerderWerte(db: Db, projektId: number, fid: number, o: Optionen = {}): Promise<FoerderWerte> {
  const f = (await foerderungenLesen(db, projektId)).find((x) => x.id === fid);
  if (!f) throw new BusinessError('Die Förderung gibt es nicht (mehr).', 404);
  const datum = o.datum || heute();
  const v = await vereinLesen(db) as Awaited<ReturnType<typeof vereinLesen>> & Record<string, string | null>;
  const [st] = await db`select * from tco.foe_stellen where id = ${f.stelle_id}`;
  const sicht = await projektSicht(db, projektId);
  const { projekt: p, planung: pl } = sicht;
  const texte = await texteLesen(db, projektId);
  const fristIds = new Set((await db`select frist_schritt_id from tco.foe_foerderung where projekt_id = ${projektId} and frist_schritt_id is not null`).map((r) => Number(r.frist_schritt_id)));
  const hinweise: Vorbereitung['hinweise'] = [...f.hinweise.filter((h) => h.art !== 'Information')];
  const nb = f.brutto ? 'brutto' : 'netto';

  // Verein
  const ort = leer(v.plz_ort)?.replace(/^\d{4,5}\s*/, '') ?? null;
  const w: Record<string, DocxWert> = {
    datum: dat(datum), ort_datum: ort ? `${ort}, ${dat(datum)}` : null, netto_brutto: nb, unterschrift: '',
    'verein.name': v.name, 'verein.strasse': leer(v.strasse), 'verein.plz_ort': leer(v.plz_ort), 'verein.ort': ort,
    'verein.anschrift': leer(v.strasse) && leer(v.plz_ort) ? `${v.strasse}, ${v.plz_ort}` : null,
    'verein.telefon': leer(v.telefon), 'verein.email': leer(v.email),
    'verein.absenderzeile': [v.name, leer(v.strasse), leer(v.plz_ort), leer(v.telefon) ? `Tel. ${v.telefon}` : null].filter(Boolean).join(' • '),
    'verein.zweck': leer(v.vereinszweck), 'verein.gruendungsjahr': leer(v.gruendungsjahr), 'verein.register': leer(v.vereinsregister), 'verein.sportanlage': leer(v.sportanlage),
    'verein.bank': leer(v.bank), 'verein.iban': v.iban ? ibanFormat(v.iban) : null, 'verein.bic': leer(v.bic), 'verein.steuernr': leer(v.steuernr),
  };

  // Förderstelle und Förderung
  const herrFrau = st.anrede === 'HERR' ? 'Herrn ' : st.anrede === 'FRAU' ? 'Frau ' : '';
  const zhd = leer(st.ansprechpartner) ? `z. Hd. ${herrFrau}${st.ansprechpartner}` : '';
  Object.assign(w, {
    'foerderstelle.name': st.name, 'foerderstelle.abteilung': leer(st.abteilung) ?? '', 'foerderstelle.zhd': zhd,
    'foerderstelle.strasse': leer(st.strasse), 'foerderstelle.plz_ort': leer(st.plz_ort),
    'foerderstelle.empfaenger': leer(st.strasse) ? { absaetze: [st.name, leer(st.abteilung), zhd, st.strasse].filter(Boolean) as string[] } : null,
    'foerderstelle.anschrift': leer(st.strasse) && leer(st.plz_ort) ? { absaetze: [st.name, leer(st.abteilung), zhd, st.strasse, st.plz_ort].filter(Boolean) as string[] } : null,
    'foerderung.anrede': st.anrede === 'HERR' && leer(st.ansprechpartner) ? `Sehr geehrter Herr ${st.ansprechpartner},`
      : st.anrede === 'FRAU' && leer(st.ansprechpartner) ? `Sehr geehrte Frau ${st.ansprechpartner},` : 'Sehr geehrte Damen und Herren,',
    'foerderung.programm': f.programm, 'foerderung.aktenzeichen': f.aktenzeichen,
    'foerderung.bezug': [f.aktenzeichen ? `Ihr Aktenzeichen: ${f.aktenzeichen}` : '', f.bescheid_am ? `Bescheid vom ${dat(f.bescheid_am)}` : ''].filter(Boolean).join(' · '),
    'foerderung.beantragt': f.beantragt == null ? null : eur(f.beantragt), 'foerderung.bewilligt': f.bewilligt == null ? null : eur(f.bewilligt),
    'foerderung.ausgezahlt': f.ausgezahlt == null ? null : eur(f.ausgezahlt), 'foerderung.beantragt_am': f.beantragt_am ? dat(f.beantragt_am) : null,
    'foerderung.bescheid_am': f.bescheid_am ? dat(f.bescheid_am) : null, 'foerderung.frist_nachweis': f.frist_nachweis ? dat(f.frist_nachweis) : null,
    'foerderung.vorzeitig_satz': f.vorzeitig === 'BEANTRAGEN' ? 'Im selben Zuge bitten wir Sie zu prüfen, ob ein „vorzeitiger Maßnahmenbeginn“ für unser Vorhaben gewährt werden kann.'
      : f.vorzeitig === 'BEANTRAGT' ? 'Einen vorzeitigen Maßnahmenbeginn haben wir bereits gesondert beantragt.'
        : f.vorzeitig === 'GENEHMIGT' && f.vorzeitig_am ? `Der vorzeitige Maßnahmenbeginn wurde am ${dat(f.vorzeitig_am)} genehmigt.` : '',
    'foerderung.auszahlung_satz': f.bewilligt != null && v.iban
      ? `Wir bitten um Auszahlung des bewilligten Zuschusses von ${eur(f.bewilligt)} auf unser Konto${leer(v.bank) ? ` bei der ${v.bank}` : ''}, IBAN ${ibanFormat(v.iban)}${leer(v.bic) ? `, BIC ${v.bic}` : ''}.`
      : null,
  });
  const vergabe = await auftragsbeginn(db, projektId);
  w['foerderung.vergabe_satz'] = f.vergabe_geplant ? `Eine Auftragsvergabe hat bislang noch nicht stattgefunden und ist für ${f.vergabe_geplant} geplant.`
    : vergabe ? `Die Aufträge wurden ab dem ${dat(vergabe.datum)} vergeben.` : null;

  // Projekt und Termine
  const vorgaenge = pl.vorgaenge.filter((x) => !fristIds.has(x.id));
  const tBeginn = vorgaenge.length ? vorgaenge.reduce((m, x) => (x.beginn < m ? x.beginn : m), vorgaenge[0].beginn) : p.beginn_tag;
  const tEnde = vorgaenge.length ? vorgaenge.reduce((m, x) => (x.ende > m ? x.ende : m), vorgaenge[0].ende) : p.ende_tag;
  const [fertig] = await db`
    select bool_and(status in ('ERLEDIGT', 'ENTFAELLT')) as alle, max(erledigt_am)::date::text as am, count(*)::int as n
      from tco.vs_schritte where projekt_id = ${projektId} and not (id = any(${[...fristIds]}::int[]))`;
  const fertigAm = p.status === 'ABGESCHLOSSEN' ? (fertig?.am ?? p.status_am?.slice(0, 10) ?? null) : fertig?.n && fertig.alle ? fertig.am : null;
  Object.assign(w, {
    'projekt.bezeichnung': p.bezeichnung, 'projekt.nummer': p.projektnr, 'projekt.beschreibung': p.beschreibung, 'projekt.verantwortlich': p.verantwortlich,
    'projekt.zeitraum': `${monat(p.beginn)} – ${monat(p.ende)}`, 'projekt.termin_beginn': dat(tBeginn), 'projekt.termin_ende': dat(tEnde),
    'projekt.fertigstellung': fertigAm ? dat(fertigAm) : null,
    'tabelle.terminplan': vorgaenge.length ? {
      tabelle: {
        spalten: [{ titel: 'Nr.', breite: 0.6 }, { titel: 'Vorgang', breite: 5 }, { titel: 'Beginn', breite: 1.4 }, { titel: 'Ende', breite: 1.4 }],
        zeilen: vorgaenge.map((x, i) => ({ zellen: [String(i + 1), x.bezeichnung, dat(x.beginn), dat(x.ende)] })),
      },
    } : null,
  });

  // Kosten Plan
  const matPos = pl.material.length > 0;
  const kostenPos = p.positionen.filter((x) => x.art === 'KOSTEN' && !(matPos && x.bezeichnung === MATERIAL_POSITION));
  const summePos = (x: { betrag: number; verteilung: string; monate?: Record<string, number> }) => (x.verteilung === 'HAND' ? Object.values(x.monate ?? {}).reduce((s, b) => s + b, 0) : x.betrag);
  const handwerk = runden(kostenPos.reduce((s, x) => s + summePos(x), 0));
  const material = matPos ? pl.summen.material : runden(p.positionen.filter((x) => x.art === 'KOSTEN' && x.bezeichnung === MATERIAL_POSITION).reduce((s, x) => s + summePos(x), 0));
  const elStd = pl.summen.stunden, elWert = pl.summen.eigenleistung;
  const ausgaben = runden(handwerk + (matPos ? material : 0));
  const gesamt = runden(ausgaben + elWert);
  const kz: DocxTabelle['zeilen'] = [];
  const gruppen = [...vorgaenge.map((x) => ({ id: x.id as number | null, text: x.bezeichnung })), { id: null, text: 'Weitere Eigenleistung und Material' }];
  for (const g of gruppen) {
    const ar = pl.arbeit.filter((a) => (g.id === null ? a.vorgang_id === null || fristIds.has(a.vorgang_id) : a.vorgang_id === g.id));
    const ma = pl.material.filter((m) => (g.id === null ? m.vorgang_id === null || fristIds.has(m.vorgang_id) : m.vorgang_id === g.id));
    if (!ar.length && !ma.length) continue;
    const s = ar.reduce((x, a) => x + a.personen * a.stunden, 0), sm = ma.reduce((x, m) => x + m.summe, 0);
    kz.push({ zellen: [`Eigenleistung: ${g.text}`, s ? std(s) : '', sm ? eur(sm) : '', ''], art: 'gruppe' });
    for (const a of ar) kz.push({ zellen: [a.taetigkeit || a.name, std(a.personen * a.stunden), '', ''], art: 'einzug' });
    for (const m of ma) kz.push({ zellen: [`${m.bezeichnung}${m.lieferant ? ` (${m.lieferant})` : ''}`, '', eur(m.summe), ''], art: 'einzug' });
  }
  for (const x of kostenPos) kz.push({ zellen: [x.bezeichnung || 'Kosten', '', '', eur(summePos(x))], art: 'gruppe' });
  const satz = pl.stundensatz;
  const kostenTabelle: DocxTabelle | null = kz.length ? {
    spalten: [{ titel: 'Position', breite: 4.6 }, { titel: 'Eigenleistung in Std.', rechts: true, breite: 1.4 }, { titel: 'Materialkosten', rechts: true, breite: 1.4 }, { titel: 'Angebotswert', rechts: true, breite: 1.5 }],
    zeilen: [...kz,
      { zellen: ['Gesamtplanung', std(elStd), eur(material), eur(handwerk)], art: 'summe' },
      { zellen: ['Summe Handwerker- und Sachleistungen', '', '', eur(handwerk)] },
      { zellen: [`+ Eigenleistung (je ${eur(satz)} pro Stunde)`, '', '', eur(elWert)] },
      { zellen: ['+ Materialkosten', '', '', eur(material)] },
      { zellen: [`Gesamtkosten ${nb}`, '', '', eur(gesamt)], art: 'summe' }],
  } : null;

  // Finanzierung
  const fin = p.positionen.filter((x) => ['ZUSCHUSS', 'SPENDE', 'DARLEHEN', 'EIGENMITTEL'].includes(x.art));
  const extra = !f.zuschuss_position && f.status !== 'ABGELEHNT' ? (f.bewilligt ?? f.beantragt ?? 0) : 0;
  const fz: DocxTabelle['zeilen'] = fin.map((x) => ({ zellen: [x.bezeichnung || x.art_text, eur(summePos(x))] }));
  if (extra) fz.unshift({ zellen: [`Zuschuss ${f.stelle} (${f.bewilligt != null ? 'bewilligt' : 'beantragt'})`, eur(extra)] });
  const fremd = runden(fin.filter((x) => x.art !== 'EIGENMITTEL').reduce((s, x) => s + summePos(x), 0) + extra);
  const mitEigen = fin.some((x) => x.art === 'EIGENMITTEL');
  const eigen = mitEigen ? runden(fin.filter((x) => x.art === 'EIGENMITTEL').reduce((s, x) => s + summePos(x), 0)) : Math.max(0, runden(ausgaben - fremd));
  if (!mitEigen && eigen > 0) fz.push({ zellen: ['Eigenmittel des Vereins', eur(eigen)] });
  if (elWert) fz.push({ zellen: [`Eigenleistung der Mitglieder (${std(elStd)} Std., unbar)`, eur(elWert)] });
  if (fz.length) fz.push({ zellen: ['Gesamt', eur(runden(fremd + eigen + elWert))], art: 'summe' });
  const folge = runden(p.positionen.filter((x) => x.art === 'FOLGEKOSTEN').reduce((s, x) => s + x.betrag, 0));
  const spar = runden(p.positionen.filter((x) => x.art === 'EINSPARUNG').reduce((s, x) => s + x.betrag, 0));
  const netto = runden(spar - folge);
  const amort = netto > 0 && ausgaben > 0 ? Math.round((ausgaben / netto) * 10) / 10 : null;
  Object.assign(w, {
    'kosten.handwerk': eur(handwerk), 'kosten.material': eur(material), 'kosten.ausgaben': eur(ausgaben), 'kosten.gesamt': eur(gesamt),
    'eigenleistung.stunden': std(elStd), 'eigenleistung.stundensatz': eur(satz), 'eigenleistung.wert': eur(elWert),
    'eigenleistung.satz': elStd ? `Um den reibungslosen Ablauf zu gewährleisten, erbringen unsere Mitglieder Vor- und Nacharbeiten im Umfang von etwa ${std(elStd)} Stunden in Eigenleistung.` : '',
    'finanzierung.eigenmittel': eur(eigen), 'finanzierung.amortisation': amort === null ? '' : `${zahl(amort, 1)} Jahre`,
    'finanzierung.folge_satz': !folge && !spar ? 'Durch die Maßnahme entstehen keine Folgekosten.'
      : [folge ? `Durch die Maßnahme entstehen jährliche Folgekosten von etwa ${eur(folge)}.` : 'Durch die Maßnahme entstehen keine Folgekosten.',
        spar ? `Sie spart jährlich etwa ${eur(spar)} ein${amort !== null ? `; bei Ausgaben von ${eur(ausgaben)} amortisiert sie sich nach etwa ${zahl(amort, 1)} Jahren` : ''}.` : ''].filter(Boolean).join(' '),
    'tabelle.kosten': kostenTabelle ? { tabelle: kostenTabelle } : null, 'tabelle.finanzierung': fz.length ? { tabelle: { spalten: [{ titel: 'Finanzierung', breite: 5 }, { titel: 'Betrag', rechts: true, breite: 1.5 }], zeilen: fz } } : null,
  });

  // Ist: Buchhaltung und bestätigte Stunden
  const buchungen = await istBuchungen(db, p.projektnr);
  const ist = p.projektnr ? p.ist.kosten : null;
  const istStd = pl.ist.stunden, istWert = pl.ist.wert;
  const abw = (a: number, b: number) => { const d = runden(b - a); return `${d > 0 ? '+' : ''}${eur(d)}`; };
  Object.assign(w, {
    'kosten.ist': ist === null ? null : eur(ist), 'kosten.ist_gesamt': ist === null ? null : eur(runden(ist + istWert)),
    'eigenleistung.ist_stunden': std(istStd), 'eigenleistung.ist_wert': eur(istWert),
    'tabelle.kosten_ist': ist === null ? null : {
      tabelle: {
        spalten: [{ titel: 'Position', breite: 4.4 }, { titel: 'Plan', rechts: true, breite: 1.4 }, { titel: 'Ist', rechts: true, breite: 1.4 }, { titel: 'Abweichung', rechts: true, breite: 1.4 }],
        zeilen: [
          { zellen: ['Handwerker- und Sachleistungen', eur(handwerk), '', ''] },
          { zellen: ['Materialkosten', eur(material), '', ''] },
          { zellen: ['Ausgaben laut Buchhaltung (Rechnungen und Material)', eur(ausgaben), eur(ist), abw(ausgaben, ist)], art: 'fett' },
          { zellen: [`Eigenleistung (Plan ${std(elStd)} Std., Ist ${std(istStd)} Std., je ${eur(satz)})`, eur(elWert), eur(istWert), abw(elWert, istWert)] },
          { zellen: [`Gesamtkosten ${nb}`, eur(gesamt), eur(runden(ist + istWert)), abw(gesamt, runden(ist + istWert))], art: 'summe' },
        ],
      },
    },
    'tabelle.ist_buchungen': buchungen.length ? {
      tabelle: {
        spalten: [{ titel: 'Datum', breite: 1.2 }, { titel: 'Beleg', breite: 1.4 }, { titel: 'Buchungstext', breite: 4.6 }, { titel: 'Betrag', rechts: true, breite: 1.4 }],
        zeilen: [...buchungen.map((b) => ({ zellen: [dat(b.datum), b.beleg, b.text, eur(b.betrag)] })),
          { zellen: ['Summe', '', '', eur(runden(buchungen.reduce((s, b) => s + b.betrag, 0)))], art: 'summe' as const }],
      },
    } : null,
  });
  const helfer = pl.ist.personen.filter((x) => x.bestaetigt > 0).sort((a, b) => b.bestaetigt - a.bestaetigt || a.name.localeCompare(b.name, 'de'));
  w['tabelle.helfer'] = helfer.length ? {
    tabelle: {
      spalten: [{ titel: 'Mitglied', breite: 5 }, { titel: 'Stunden', rechts: true, breite: 1.4 }],
      zeilen: [...(f.helfer_namen ? helfer.map((x) => ({ zellen: [x.name, std(x.bestaetigt)] })) : [{ zellen: [`${helfer.length} Mitglieder und Helfer`, std(istStd)] }]),
        { zellen: ['Summe', std(istStd)], art: 'summe' as const }],
    },
  } : null;
  const ab: string[] = [];
  if (ist !== null && Math.abs(ist - ausgaben) >= 0.01) ab.push(`Ausgaben: geplant ${eur(ausgaben)}, tatsächlich ${eur(ist)} (${abw(ausgaben, ist)}).`);
  if (Math.abs(istStd - elStd) >= 0.05) ab.push(`Eigenleistung: geplant ${std(elStd)} Stunden, erbracht ${std(istStd)} Stunden.`);
  w['liste.abweichungen'] = { liste: ab.length ? ab : ['Keine Abweichungen zwischen Plan und Ist.'] };

  // Mitglieder und Mannschaften
  const mg = await db`select geburtsdatum::text as geburtsdatum, geschlecht, eintritt::text as eintritt, austritt::text as austritt from tco.mitglieder where eintritt is not null`;
  const zahlM = mitgliederZaehlen(mg as never, datum);
  const ms = await db`select konkurrenz, count(*)::int as n from tco.sb_mannschaften group by konkurrenz order by konkurrenz`;
  Object.assign(w, {
    'mitglieder.gesamt': String(zahlM.summe.gesamt), 'mitglieder.stichtag': dat(datum),
    'tabelle.mitglieder': zahlM.summe.gesamt ? { tabelle: mitgliederTabelle(zahlM) } : null,
    'mannschaften.gesamt': ms.length ? String(ms.reduce((s, x) => s + Number(x.n), 0)) : null,
    'tabelle.mannschaften': ms.length ? {
      tabelle: {
        spalten: [{ titel: 'Mannschaft nach Altersklasse', breite: 4 }, { titel: 'Anzahl', rechts: true, breite: 1 }],
        zeilen: [...ms.map((x) => ({ zellen: [x.konkurrenz as string, String(x.n)] })), { zellen: ['Summe der Mannschaften', String(ms.reduce((s, x) => s + Number(x.n), 0))], art: 'summe' as const }],
      },
    } : null,
  });
  if (zahlM.ohne) hinweise.push({ art: 'Critical', text: `${zahlM.ohne} Mitglied${zahlM.ohne === 1 ? '' : 'er'} ohne Geburtsdatum oder Geschlecht – in der Mitgliedertabelle in einer eigenen Zeile.` });

  // Gemeinnützigkeit: Bescheid aus den Zuwendungsbestätigungen; die Datei dazu liegt im Register der Vereinsunterlagen
  const unterlagen = await unterlagenZurAuswahl(db, datum);
  const bescheid = unterlagen.find((u) => u.art === 'FREISTELLUNG' || u.art === 'FESTSTELLUNG');
  const zc = await zuwCfgLesen(db);
  if (zc.bescheid_art && zc.bescheid_datum) {
    const art = BESCHEID[zc.bescheid_art].text.split(' bzw.')[0];
    const vz = leer(zc.veranlagungszeitraum);
    Object.assign(w, {
      'gemeinnuetzigkeit.kurz': `${art} vom ${dat(zc.bescheid_datum)}${vz ? ` (${vz})` : ''}`,
      'gemeinnuetzigkeit.finanzamt': leer(zc.finanzamt), 'gemeinnuetzigkeit.datum': dat(zc.bescheid_datum),
      'gemeinnuetzigkeit.satz': `Der ${art} des Finanzamts ${leer(zc.finanzamt) ?? ''} vom ${dat(zc.bescheid_datum)}${vz ? ` (Veranlagungszeitraum ${vz})` : ''} ist im Anhang enthalten.`.replace('Finanzamts  vom', 'Finanzamts vom'),
    });
    const b = bescheidPruefen(zc, datum);
    if (!b.ok) hinweise.push({ art: 'Negative', text: `Gemeinnützigkeit: ${b.text} Bitte den aktuellen Bescheid unter Einstellungen → Finanzen → Zuwendungsbestätigungen eintragen.` });
  } else if (bescheid?.datum) {
    // kein Bescheid in den Zuwendungsbestätigungen, aber einer im Register der Vereinsunterlagen: dessen Angaben (ohne Finanzamt)
    const art = bescheid.art_text.split(' (')[0];
    Object.assign(w, {
      'gemeinnuetzigkeit.kurz': `${art} vom ${dat(bescheid.datum)}`, 'gemeinnuetzigkeit.finanzamt': null, 'gemeinnuetzigkeit.datum': dat(bescheid.datum),
      'gemeinnuetzigkeit.satz': `Der ${art} vom ${dat(bescheid.datum)} ist im Anhang enthalten.`,
    });
  } else {
    Object.assign(w, { 'gemeinnuetzigkeit.kurz': null, 'gemeinnuetzigkeit.finanzamt': null, 'gemeinnuetzigkeit.datum': null, 'gemeinnuetzigkeit.satz': null });
  }

  // Beschluss
  const [bs] = await db`
    select e.nr_jahr, e.nr_lfd, t.titel as top, coalesce((ev.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum
      from tco.vs_eintraege e join tco.vs_tops t on t.id = e.top_id join tco.vs_sitzungen s on s.id = t.sitzung_id
      left join tco.kal_events ev on ev.id = s.event_id join tco.vs_themen th on th.top_id = t.id
     where th.projekt_id = ${projektId} and e.art = 'BESCHLUSS' and coalesce(e.ergebnis, 'ANGENOMMEN') = 'ANGENOMMEN'
     order by 4 desc nulls last, e.id desc limit 1`;
  const [um] = bs ? [] : await db`
    select u.nr_jahr, u.nr_lfd, u.titel, (u.abgeschlossen_am at time zone 'Europe/Berlin')::date::text as datum
      from tco.vs_umlauf u join tco.vs_themen th on th.id = u.thema_id where th.projekt_id = ${projektId} and u.status = 'ANGENOMMEN' order by u.abgeschlossen_am desc limit 1`;
  const gen = p.verlauf.filter((x) => x.status === 'GENEHMIGT').at(-1);
  const nr = (x: Record<string, unknown>) => (x.nr_jahr && x.nr_lfd ? `, Beschluss Nr. ${x.nr_jahr}/${x.nr_lfd}` : '');
  if (bs) {
    w['beschluss.datum'] = dat(bs.datum as string);
    w['beschluss.satz'] = `Der Vorstand hat die Maßnahme in seiner Sitzung vom ${dat(bs.datum as string)} beschlossen (Tagesordnungspunkt „${bs.top}“${nr(bs)}). Das Protokoll ist im Anhang enthalten.`;
  } else if (um) {
    w['beschluss.datum'] = dat(um.datum as string);
    w['beschluss.satz'] = `Der Vorstand hat die Maßnahme am ${dat(um.datum as string)} im Umlaufverfahren beschlossen („${um.titel}“${nr(um)}).`;
  } else if (gen) {
    w['beschluss.datum'] = dat(gen.am.slice(0, 10));
    w['beschluss.satz'] = `Der Vorstand hat die Maßnahme am ${dat(gen.am.slice(0, 10))} genehmigt (Projektantrag im Vereinsportal).`;
  } else { w['beschluss.datum'] = null; w['beschluss.satz'] = null; }

  // Unterzeichner: gewähltes Mitglied, sonst der Projektverantwortliche (wenn er eindeutig ein Mitglied ist)
  let m = f.unterzeichner_adrnr ? (await db`select * from tco.mitglieder where adrnr = ${f.unterzeichner_adrnr}`)[0] : undefined;
  if (!m && leer(p.verantwortlich)) {
    const t = await db`select * from tco.mitglieder where lower(btrim(concat_ws(' ', vorname, nachname))) = lower(btrim(${p.verantwortlich})) and (austritt is null or austritt >= current_date)`;
    if (t.length === 1) m = t[0];
  }
  const name = m ? `${leer(m.vorname) ?? ''} ${leer(m.nachname) ?? ''}`.trim() : leer(p.verantwortlich);
  const anschrift = m && leer(m.strasse) && (leer(m.plz) || leer(m.ort)) ? `${m.strasse}, ${[leer(m.plz), leer(m.ort)].filter(Boolean).join(' ')}` : null;
  const kontakt = m ? [leer(m.telefon6) ? `Mobil ${m.telefon6}` : '', leer(m.telefon) ? `Telefon ${m.telefon}` : '', leer(m.email) ?? ''].filter(Boolean).join(' · ') : '';
  const ressorts = m ? (await db`select name from tco.vs_ressorts where aktiv and adrnr = ${m.adrnr} order by position, name`).map((r) => r.name as string) : [];
  Object.assign(w, {
    'unterzeichner.name': name, 'unterzeichner.anschrift': anschrift, 'unterzeichner.kontakt': kontakt || null,
    'unterzeichner.funktion': ressorts.length ? `Vorstand, zuständig für ${ressorts.join(', ')}` : '',
    'unterzeichner.rueckantwort': !f.antwort_privat ? '' : name && anschrift
      ? { absaetze: ['P.S.: Bitte richten Sie die Rückantwort an meine Privatanschrift:', `${name}, ${anschrift}${m && leer(m.telefon6) ? `, Mobil ${m.telefon6}` : ''}`] } : null,
  });

  // Textbausteine
  // Textbausteine des Projekts: in Word-Vorlagen ohne Formatzeichen, in PDF/Word aus den Textbausteinen formatiert
  const anlass = texte.anlass.trim() ? texte.anlass : p.beschreibung ?? '';
  const schlicht = (t: string) => zeilen(schlichterText(t));
  Object.assign(w, {
    'text.anlass': schlicht(anlass) ? { absaetze: schlicht(anlass)! } : null,
    'text.baubeschreibung': schlicht(texte.baubeschreibung) ? { absaetze: schlicht(texte.baubeschreibung)! } : null,
    'text.finanzierung': schlicht(texte.finanzierung) ? { absaetze: schlicht(texte.finanzierung)! } : '',
    'text.kommentierung': schlicht(texte.kommentierung) ? { absaetze: schlicht(texte.kommentierung)! } : null,
  });
  const formatiert = { 'text.anlass': anlass, 'text.baubeschreibung': texte.baubeschreibung, 'text.finanzierung': texte.finanzierung, 'text.kommentierung': texte.kommentierung };

  // Anlagen: Vorschlag aus Beschluss, Bescheid und den Dokumenten des Projekts – im Dialog änderbar. Liegt der Bescheid als
  // Vereinsunterlage vor, steht er mit deren Bezeichnung in der Liste (und ist dort angekreuzt).
  const vorschlag = [
    bs ? `Protokoll der Vorstandssitzung vom ${dat(bs.datum as string)}` : '',
    bescheid ? bescheid.anlage : zc.bescheid_datum ? `${BESCHEID[zc.bescheid_art as keyof typeof BESCHEID]?.text.split(' bzw.')[0] ?? 'Bescheid'} vom ${dat(zc.bescheid_datum)}` : '',
    ...pl.dokumente.map((d) => d.dateiname.replace(/\.[a-z0-9]{2,5}$/i, '')),
  ].filter(Boolean);
  const anlagen = (o.anlagen ?? vorschlag).map((x) => x.trim()).filter(Boolean);
  // ausdrücklich geleerte Liste = gewollt ohne Anlagen (kein „bitte ergänzen“)
  w['liste.anlagen'] = anlagen.length ? { liste: anlagen } : o.anlagen ? '' : null;

  return { werte: w, f, anlagen: vorschlag, hinweise, formatiert, unterlagen };
}

/** Ausgaben des Projekts laut Buchhaltung (Ausgabekonten, Soll − Haben) */
async function istBuchungen(db: Db, projektnr: string | null): Promise<{ datum: string; beleg: string; text: string; betrag: number }[]> {
  if (!projektnr || !projektnr.trim()) return [];
  const stamm = await kontenStamm(db);
  const r = await db`select datum::text as datum, belnr, rgnr_txt, text, konto, coalesce(soll, 0)::float8 as soll, coalesce(haben, 0)::float8 as haben
                       from tco.fibuchungen where trim(projekt) = ${projektnr.trim()} order by datum, internenr, posnr`;
  return r.filter((x) => kontoart(String(x.konto).trim(), stamm.get(x.konto)?.kennzahl ?? null) === 'A')
    .map((x) => ({ datum: x.datum as string, beleg: (leer(x.rgnr_txt) ?? leer(x.belnr) ?? '') as string, text: (x.text as string) ?? '', betrag: runden(Number(x.soll) - Number(x.haben)) }))
    .filter((x) => x.betrag !== 0);
}

/** Prüfliste für eine Vorlage: welche ihrer Platzhalter das Portal füllen kann */
export function pruefliste(platzhalter: string[], werte: Record<string, DocxWert>): Pruefpunkt[] {
  const kat = new Map(PLATZHALTER.map((p) => [p.name, p]));
  return platzhalter.filter((n) => kat.has(n)).map((n) => {
    const w = werte[n];
    const ok = !(w === null || w === undefined || (typeof w === 'object' && (('absaetze' in w && !w.absaetze.length) || ('liste' in w && !w.liste.length))));
    return { name: n, text: kat.get(n)!.text, gruppe: kat.get(n)!.gruppe, ok };
  });
}
