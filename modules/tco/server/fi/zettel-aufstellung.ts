/**
 * Clubhausabrechnung als PDF im Vereinslayout (Aufbau von Torsten, 30.12.2026): Ergebnis, Einzelposten je Block, Kassenabgleich,
 * Unterpositionen, Prüfergebnisse, Buchungssätze, Kurzfazit (= Notiz am Beleg) und als Anhang alle Originalseiten auf A4 mit
 * „Beleg 1“, „Beleg 2“ …; bei Doppelabrechnung auch die Seite der früheren Abrechnung.
 *
 * Das PDF wird neue Version des ersten Paperless-Dokuments. In den Stichwörtern steht, wie viele Seiten Bericht und wie viele
 * eigene Belegseiten es hat; so ersetzt ein zweiter Durchlauf den Bericht, statt ihn zu stapeln, und die KI liest nur die Belege.
 */
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { dat } from '../format.js';
import { C, kuerzen, LEFT, RIGHT } from '../pdf/layout.js';
import { logoWeiss, paperless, plAktiv, type Db, type Verein } from '../verein.js';
import { centEur, rechnen, type Abrechnung, type Buchungssatz, type Eingaben, type Position } from './zettel-logik.js';

export interface AbrechnungKopf {
  konto: string; kontoName: string; benutzer: string; bankKonto: string; kontoNamen: Map<string, string>; notiz: string;
  saetze: (Buchungssatz & { internenr: string })[];
}
const nr = (n: string) => String(Number(n));
export const abrechnungTitel = (e: Pick<Eingaben, 'name' | 'datum'>) => `Clubhausabrechnung ${[e.name.trim(), dat(e.datum)].filter(Boolean).join(', ')}`;
const NACHWEIS: Record<Position['nachweis'], string> = { bon: 'Bon', zettel: 'Zettel', teilweise: 'teilweise', keiner: 'kein Beleg' };

/** Bericht ohne Anhang; lange Abschnitte laufen auf Folgeseiten weiter */
export async function abrechnungPdf(v: Verein, k: AbrechnungKopf, a: Abrechnung, e: Eingaben): Promise<Buffer> {
  const titel = abrechnungTitel(e);
  const r = rechnen(a, e);
  const p = new Pdf({ title: titel, author: v.name, creator: 'TCO Vereinsportal' });
  const grau = { size: 7, color: C.grau };
  const BREITE = RIGHT - LEFT;
  let y = 0, seite = 0;
  const neueSeite = () => {
    p.newPage(); seite++;
    if (seite === 1) {
      p.rect(0, 0, 210, 46, { fill: C.orange });
      p.text(LEFT, 31, 'CLUBHAUSABRECHNUNG', { size: 22, color: 'FFFFFF' });
      p.text(LEFT, 38.5, [e.name.trim(), `Konto ${k.konto} ${k.kontoName}`.trim()].filter(Boolean).join(' · '), { size: 10, color: 'FFFFFF' });
      p.image(logoWeiss(v), 137, 5.6, 57, 34.7);
      y = 58;
    } else {
      p.rect(0, 0, 210, 14, { fill: C.orange });
      p.text(LEFT, 9.5, `${titel} · Seite ${seite}`, { size: 9, color: 'FFFFFF' });
      y = 24;
    }
    p.rect(0, 282, 210, 15, { fill: C.fuss });
    p.rect(0, 281.2, 210, 1, { fill: C.orange });
    p.text(LEFT, 290.5, `${v.name} · ${titel}`, grau);
    p.text(RIGHT, 290.5, `gebucht am ${dat(e.datum)} von ${k.benutzer}`, { ...grau, align: 'R' });
  };
  const platz = (mm: number) => { if (y + mm > 274) neueSeite(); };
  const ueberschrift = (t: string) => { platz(20); y += 3; p.text(LEFT, y, t.toUpperCase(), { size: 8.5, bold: true, color: C.orangeDk }); y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 5; };
  const wert = (t: string, b: string, o: { fett?: boolean; leise?: boolean } = {}) => {
    platz(6);
    if (o.fett) p.rect(LEFT, y - 4.2, BREITE, 6, { fill: C.orangeSoft });
    p.text(LEFT + 1.5, y, kuerzen(p, t, 9, 140), { size: 9, bold: o.fett, color: o.leise ? C.grau : C.ink });
    p.text(RIGHT - 1.5, y, b, { size: 9, bold: o.fett, color: o.leise ? C.grau : C.ink, align: 'R' });
    y += 5.6;
  };
  /** umbrechender Absatz, zeilenweise, damit er über den Seitenrand laufen kann */
  const absatz = (t: string, x = LEFT, size = 9, farbe = C.ink) => {
    for (const z of t.split('\n')) {
      if (!z.trim()) { y += 2; continue; }
      const h = p.blockHeight(RIGHT - x, z, { size, lineGap: 0.4 });
      platz(h + 1);
      p.textBlock(x, y - size * 0.3, RIGHT - x, z, { size, color: farbe, lineGap: 0.4 });
      y += h + 1;
    }
  };

  neueSeite();
  ueberschrift('1. Ergebnis');
  for (const b of r.bloecke) wert(b.name, centEur(b.summe));
  wert('Ausgaben laut Belegen', centEur(r.lautBelegen), { fett: true });
  wert('davon doppelt, wird abgezogen', r.doppelt ? centEur(-r.doppelt) : centEur(0));
  wert(e.verrechnet ? 'Zu verrechnen' : e.erstattet ? 'Aus der Kasse erstattet' : 'Noch zu erstatten', centEur(r.zuVerrechnen), { fett: true });

  ueberschrift('2. Einzelposten');
  const S = { datum: LEFT + 1.5, text: LEFT + 20, konto: LEFT + 104, nachweis: LEFT + 116, beleg: LEFT + 136 };
  for (const b of r.bloecke) {
    platz(18);
    p.text(LEFT, y, b.name, { size: 9.5, bold: true, color: C.ink }); y += 4.5;
    for (const [x, t] of [[S.datum, 'DATUM'], [S.text, 'TEXT'], [S.konto, 'KONTO'], [S.nachweis, 'NACHWEIS'], [S.beleg, 'BELEG']] as const) p.text(x, y, t, grau);
    p.text(RIGHT - 1.5, y, 'BETRAG', { ...grau, align: 'R' }); y += 4.6;
    for (const x of a.positionen.filter((q) => q.block === b.name)) {
      const zusatz = [x.berechnung, x.pfand ? `davon Pfand ${centEur(x.pfand)}` : '', x.status === 'doppelt' ? `doppelt: ${x.fiBelegAlt || x.statusGrund || 'schon abgerechnet'}` : '', x.vermerk ? `Vermerk: „${x.vermerk}“` : ''].filter(Boolean).join(' · ');
      platz(zusatz ? 9 : 5);
      const farbe = x.status === 'doppelt' ? C.grau : C.ink;
      p.text(S.datum, y, x.datum ? dat(x.datum) : '–', { size: 8.5, color: farbe });
      p.text(S.text, y, kuerzen(p, x.text, 8.5, 82), { size: 8.5, color: farbe });
      p.text(S.konto, y, x.konto, { size: 8.5, color: farbe });
      p.text(S.nachweis, y, NACHWEIS[x.nachweis], { size: 8.5, color: farbe });
      p.text(S.beleg, y, kuerzen(p, x.seiten.join(', ') || '–', 8.5, 16), { size: 8.5, color: farbe });
      p.text(RIGHT - 1.5, y, centEur(x.betrag), { size: 8.5, color: farbe, align: 'R' });
      y += 3.8;
      if (zusatz) { p.text(S.text, y, kuerzen(p, zusatz, 7.5, RIGHT - S.text - 2), { size: 7.5, color: C.grau }); y += 3.8; }
      y += 0.8;
    }
    y += 1.4;
    wert(`Summe ${b.name}`, centEur(b.summe), { fett: true });
    y += 2;
  }

  ueberschrift('3. Einzahlung und Kassenabgleich');
  wert('Bar übergeben', centEur(e.bar ?? 0));
  if (e.verrechnet) wert('Verrechnete Ausgaben', centEur(r.zuVerrechnen));
  wert('Einnahme brutto', centEur(r.brutto), { fett: true });
  if (r.soll !== null && e.bestand !== null) {
    wert(`Gezählter Kassenbestand${e.stichtag ? ` vom ${dat(e.stichtag)}` : ''}`, centEur(e.bestand));
    if (r.weitere) wert('Weitere Kassenbuchungen seit der Zählung', centEur(r.weitere));
    wert('Bar übergeben', centEur(e.bar ?? 0));
    if (e.verrechnet === false && e.erstattet) wert('Erstattung aus der Kasse', centEur(-r.zuVerrechnen));
    if (e.bank) wert('Bankeinzahlung', centEur(-e.bank.betrag));
    wert('Sollbestand Kasse', centEur(r.soll), { fett: true });
  } else absatz('Kein gezählter Kassenbestand angegeben, deshalb kein Sollbestand.', LEFT, 8.5, C.grau);

  let n = 4;
  if (r.unterSummen.length) {
    ueberschrift(`${n++}. Unterpositionen im Vergleich mit den Bons`);
    for (const u of r.unterSummen) {
      const x = a.positionen.find((q) => q.id === u.position)!;
      wert(`${x.text}${x.datum ? ` ${dat(x.datum)}` : ''}`, centEur(x.betrag), { fett: true });
      for (const t of a.unterpositionen.filter((q) => q.position === u.position)) wert(`${t.datum ? `${dat(t.datum)} ` : ''}${t.nachweisText || 'ohne Angabe'}`, centEur(t.betrag));
      wert(u.differenz ? 'Differenz zur Position' : 'stimmt mit der Position überein', centEur(u.differenz), { leise: true });
    }
  }

  ueberschrift(`${n++}. Prüfergebnisse und offene Punkte`);
  const name = (id: string) => { const x = a.positionen.find((q) => q.id === id); return x ? `${x.text}: ` : ''; };
  const punkte = [
    ...r.pruefungen.map((s) => (s.fehler ? `Additionsfehler ${s.name}: notiert ${centEur(s.notiert)}, richtig ${centEur(s.gerechnet)}.` : `${s.name}: notierte Summe ${centEur(s.notiert)} stimmt.`)),
    ...a.positionen.filter((x) => x.status === 'doppelt').map((x) => `${x.text} ${centEur(x.betrag)}: nicht verrechnet${x.statusGrund ? `, ${x.statusGrund}` : ''}`),
    ...a.positionen.filter((x) => x.status !== 'doppelt' && (x.nachweis === 'keiner' || x.nachweis === 'teilweise')).map((x) => `${x.text} ${centEur(x.betrag)}: ${x.nachweisText || 'kein Beleg'}`),
    ...a.widersprueche.map((w) => `Widerspruch: ${name(w.position)}${w.text}`),
    ...a.rueckfragen.map((f) => `${f.erledigt ? 'Geklärt' : 'Offen'}: ${name(f.position)}${f.frage}${f.auswirkung ? ` (Auswirkung ${centEur(f.auswirkung)})` : ''}`),
  ];
  if (!punkte.length) absatz('Keine Auffälligkeiten.');
  for (const t of punkte) absatz(`• ${t}`);

  ueberschrift(`${n++}. Buchungssätze`);
  const konto = (x: string) => `${x} ${k.kontoNamen.get(x) ?? ''}`.trim();
  p.text(LEFT + 1.5, y, 'SOLL', grau); p.text(LEFT + 56, y, 'HABEN', grau); p.text(LEFT + 110, y, 'STATUS', grau); p.text(RIGHT - 1.5, y, 'BETRAG', { ...grau, align: 'R' }); y += 4.8;
  const satz = (soll: string, haben: string, status: string, b: number) => {
    platz(6);
    p.text(LEFT + 1.5, y, kuerzen(p, konto(soll), 8.5, 52), { size: 8.5, color: C.ink });
    p.text(LEFT + 56, y, kuerzen(p, konto(haben), 8.5, 52), { size: 8.5, color: C.ink });
    p.text(LEFT + 110, y, status, { size: 8.5, color: C.ink });
    p.text(RIGHT - 1.5, y, centEur(b), { size: 8.5, color: C.ink, align: 'R' }); y += 5;
  };
  for (const s of k.saetze) for (const q of s.positionen) satz(q.betrag > 0 ? k.konto : q.konto, q.betrag > 0 ? q.konto : k.konto, `gebucht, FI-Beleg ${nr(s.internenr)}`, Math.abs(q.betrag));
  if (r.zuErstatten) for (const q of r.konten) satz(q.konto, k.konto, 'offen (Erstattung)', q.betrag);
  if (e.bank?.nr) satz(k.bankKonto, k.konto, `war gebucht, FI-Beleg ${nr(e.bank.nr)}`, e.bank.betrag);

  ueberschrift(`${n++}. Kurzfazit`);
  absatz(k.notiz);
  return p.render();
}

const BERICHT = 'tco-zettel-aufstellung=', EIGEN = 'tco-zettel-eigen=';
const zahlAus = (s: string, marke: string) => { const m = new RegExp(`${marke}(\\d+)`).exec(s); return m ? Number(m[1]) : null; };
const A4 = { b: 595.28, h: 841.89 };
/** Kopfstreifen für „Beleg n“; darunter liegt die Originalseite – beim nächsten Durchlauf wird nur dieser Teil wieder übernommen */
const STREIFEN = 26;

/** Belegseiten eines Dokuments ohne einen früher vorangestellten Bericht; `streifen` = Seiten tragen schon eine Beschriftung */
function eigeneIndizes(doc: PDFDocument): { indizes: number[]; streifen: boolean; bericht: boolean } {
  const stichwoerter = doc.getKeywords() ?? '';
  const bericht = Math.min(zahlAus(stichwoerter, BERICHT) ?? 0, doc.getPageCount());
  const eigen = zahlAus(stichwoerter, EIGEN);
  return { indizes: doc.getPageIndices().slice(bericht, eigen === null ? undefined : bericht + eigen), streifen: eigen !== null, bericht: bericht > 0 };
}

/** nur die Belegseiten für die KI; ohne früheren Bericht bleibt das Dokument unverändert */
export async function eigeneSeiten(data: Buffer): Promise<{ data: Buffer; anzahl: number }> {
  try {
    const doc = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
    const { indizes, bericht } = eigeneIndizes(doc);
    if (!bericht) return { data, anzahl: Math.max(1, indizes.length) };
    const neu = await PDFDocument.create();
    (await neu.copyPages(doc, indizes)).forEach((s) => neu.addPage(s));
    return { data: Buffer.from(await neu.save()), anzahl: Math.max(1, indizes.length) };
  } catch {
    // unlesbar für pdf-lib heißt nicht unlesbar für die KI: dann als eine Seite zählen
    return { data, anzahl: 1 };
  }
}

function einpassen(seite: PDFPage, schrift: PDFFont, titel: string) {
  seite.drawRectangle({ x: 0, y: A4.h - STREIFEN, width: A4.b, height: STREIFEN, color: rgb(0.965, 0.957, 0.949) });
  seite.drawText(titel, { x: 28, y: A4.h - 18, size: 12, font: schrift, color: rgb(0.725, 0.337, 0.102) });
  return (b: number, h: number) => { const f = Math.min(A4.b / b, (A4.h - STREIFEN) / h); return { f, x: (A4.b - b * f) / 2, y: (A4.h - STREIFEN - h * f) / 2 }; };
}

/** Seite eines PDF gedreht wie angezeigt und auf A4 skaliert einzeichnen */
async function seiteEinzeichnen(ziel: PDFDocument, schrift: PDFFont, quelle: PDFPage, titel: string, streifen: boolean) {
  if (!quelle.node.Contents()) { // Leerseite (z. B. Rückseite im Scan): pdf-lib kann sie nicht einbetten
    einpassen(ziel.addPage([A4.b, A4.h]), schrift, titel);
    return;
  }
  const { x, y, width, height } = quelle.getCropBox();
  const [e] = await ziel.embedPages([quelle], [{ left: x, bottom: y, right: x + width, top: y + height - (streifen ? STREIFEN : 0) }]);
  const w = ((quelle.getRotation().angle % 360) + 360) % 360;
  const quer = w === 90 || w === 270;
  const blatt = ziel.addPage([A4.b, A4.h]);
  const p = einpassen(blatt, schrift, titel)(quer ? e.height : e.width, quer ? e.width : e.height);
  const b = e.width * p.f, h = e.height * p.f;
  // Drehung im Uhrzeigersinn um w Grad: Ankerpunkt so wählen, dass die gedrehte Seite unten links beginnt
  const anker = w === 90 ? { x: p.x, y: p.y + b } : w === 180 ? { x: p.x + b, y: p.y + h } : w === 270 ? { x: p.x + h, y: p.y } : { x: p.x, y: p.y };
  blatt.drawPage(e, { ...anker, xScale: p.f, yScale: p.f, rotate: degrees(-w) });
}

export interface AnhangDatei { data: Buffer; typ: string }
/**
 * Bericht, dann alle Belegseiten (fortlaufend „Beleg n“), dann genannte Seiten früherer Abrechnungen. Die Seiten des ersten
 * Dokuments werden gemerkt, denn an ihm wird das PDF als neue Version abgelegt.
 */
export async function abrechnungZusammensetzen(bericht: Buffer, belege: AnhangDatei[], frueher: (AnhangDatei & { seite: number; titel: string })[] = []): Promise<Buffer> {
  const kopf = await PDFDocument.load(bericht);
  const ziel = await PDFDocument.create();
  const schrift = await ziel.embedFont(StandardFonts.HelveticaBold);
  (await ziel.copyPages(kopf, kopf.getPageIndices())).forEach((s) => ziel.addPage(s));
  let n = 0, eigen = 0;
  for (const [i, d] of belege.entries()) {
    if (d.data.subarray(0, 5).toString('latin1') === '%PDF-') {
      const doc = await PDFDocument.load(d.data, { ignoreEncryption: true });
      const { indizes, streifen } = eigeneIndizes(doc);
      for (const x of indizes) await seiteEinzeichnen(ziel, schrift, doc.getPage(x), `Beleg ${++n}`, streifen);
    } else {
      const bild: PDFImage = /png/i.test(d.typ) ? await ziel.embedPng(d.data) : await ziel.embedJpg(d.data);
      const blatt = ziel.addPage([A4.b, A4.h]);
      const p = einpassen(blatt, schrift, `Beleg ${++n}`)(bild.width, bild.height);
      blatt.drawImage(bild, { x: p.x, y: p.y, width: bild.width * p.f, height: bild.height * p.f });
    }
    if (i === 0) eigen = n;
  }
  for (const d of frueher) {
    const doc = await PDFDocument.load(d.data, { ignoreEncryption: true }).catch(() => null);
    if (doc && d.seite <= doc.getPageCount()) await seiteEinzeichnen(ziel, schrift, doc.getPage(d.seite - 1), d.titel, false);
  }
  ziel.setKeywords([`${BERICHT}${kopf.getPageCount()}`, `${EIGEN}${eigen}`]);
  ziel.setTitle(kopf.getTitle() ?? 'Clubhausabrechnung');
  ziel.setProducer('TCO Vereinsportal');
  return Buffer.from(await ziel.save());
}

/** „Frühere Abrechnung 1, Seite 3“ aus den Angaben der KI zu doppelten Positionen */
export function fruehereSeiten(a: Abrechnung, anzahl: number): { index: number; seite: number }[] {
  const aus = new Map<string, { index: number; seite: number }>();
  for (const p of a.positionen) {
    if (p.status !== 'doppelt') continue;
    for (const t of [p.fiBelegAlt, p.statusGrund]) {
      for (const m of t.matchAll(/(?:Abrechnung\s*(\d+)\D{0,12})?Seite\s*(\d+)/gi)) {
        const index = m[1] ? Number(m[1]) - 1 : anzahl === 1 ? 0 : -1;
        const seite = Number(m[2]);
        if (index >= 0 && index < anzahl && seite >= 1) aus.set(`${index}|${seite}`, { index, seite });
      }
    }
  }
  return [...aus.values()].sort((x, y) => x.index - y.index || x.seite - y.seite).slice(0, 20);
}

/**
 * Nach dem Buchen: PDF erzeugen und als neue Version an das erste Dokument hängen. Gebucht ist bereits –
 * geht hier etwas schief, kommt eine Warnung zurück, kein Fehler.
 */
export async function abrechnungAblegen(db: Db, v: Verein, d: {
  konto: string; benutzer: string; bankKonto: string; doks: number[]; fruehere: number[]; abrechnung: Abrechnung; eingaben: Eingaben; notiz: string; saetze: AbrechnungKopf['saetze'];
}): Promise<{ text: string; warnungen: string[] }> {
  const [dok] = d.doks;
  if (!dok) return { text: '', warnungen: [] };
  if (!plAktiv(v)) return { text: '', warnungen: ['Paperless ist nicht eingerichtet – das PDF der Abrechnung wurde nicht abgelegt.'] };
  try {
    const kontoNamen = new Map((await db`select konto, coalesce(name, '') as name from tco.fikonten`).map((r) => [String(r.konto), String(r.name)]));
    const bericht = await abrechnungPdf(v, { ...d, kontoName: kontoNamen.get(d.konto) ?? '', kontoNamen }, d.abrechnung, d.eingaben);
    const pl = paperless(v);
    const belege: AnhangDatei[] = [];
    let datei = `Dokument_${dok}`;
    for (const id of d.doks) {
      const o = await pl.download(id, true);
      const typ = o.contentType.split(';')[0].trim().toLowerCase();
      if (id === dok && o.filename) datei = o.filename;
      if (o.data.subarray(0, 5).toString('latin1') !== '%PDF-' && !['image/jpeg', 'image/png'].includes(typ)) return { text: '', warnungen: [`PDF der Abrechnung nicht angehängt: Dokument ${id} ist weder PDF noch JPEG/PNG.`] };
      belege.push({ data: o.data, typ });
    }
    const frueher: (AnhangDatei & { seite: number; titel: string })[] = [];
    const geladen = new Map<number, AnhangDatei>();
    for (const s of fruehereSeiten(d.abrechnung, d.fruehere.length)) {
      const id = d.fruehere[s.index];
      if (!geladen.has(id)) { const o = await pl.download(id, true); geladen.set(id, { data: o.data, typ: o.contentType }); }
      frueher.push({ ...geladen.get(id)!, seite: s.seite, titel: `Frühere Abrechnung (Paperless ${id}), Seite ${s.seite}` });
    }
    const pdf = await abrechnungZusammensetzen(bericht, belege, frueher);
    const nrn = d.saetze.map((s) => Number(s.internenr));
    const task = await pl.uploadVersion(dok, pdf, `${datei.replace(/\.[A-Za-z0-9]{2,5}$/, '')}.pdf`, `Clubhausabrechnung zu FI-Beleg ${nrn[0]}${nrn.length > 1 ? ` bis ${nrn[nrn.length - 1]}` : ''}`);
    await pl.warteAufDokument(task, 15).catch(() => null);
    return { text: `PDF an Dokument ${dok} angehängt (neue Version)`, warnungen: [] };
  } catch (e) {
    return { text: '', warnungen: [`Gebucht ist, aber das PDF der Abrechnung konnte nicht an Dokument ${dok} angehängt werden: ${(e as Error).message}`] };
  }
}
