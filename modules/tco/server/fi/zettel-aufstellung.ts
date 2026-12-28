/**
 * Kassenaufstellung nach „Aus Zetteln übernehmen“ (28.12.2026, Torsten: „Am Ende muss eine Auflistung wie auf Seite 1 des
 * Paperless-Dokumentes im TCO-Layout rauskommen … als neue Version des Dokumentes mit der zusätzlichen Seite“).
 *
 * Bei jedem Buchen von Zeilen aus der Zettel-Übernahme entsteht ein Deckblatt im Vereinslayout: oben die Einnahmen
 * (Clubhauseinnahme), darunter die Ausgaben – je Anlass eine Zeile je Gegenkonto, Einzelanschaffungen mit ihrem Zweck.
 * Zettel, die eine Zwischenaufstellung zusammenrechnet, stehen gemeinsam in einer Zeile. Das Deckblatt wird als Seite 1 vor das
 * Paperless-Dokument gesetzt und als neue Version abgelegt; ein Deckblatt aus einem früheren Durchlauf wird ersetzt.
 *
 * Grundlage sind die gebuchten Zeilen, nicht der Vorschlag der KI: Was im Dialog „Manuelle Buchung“ geändert wurde, steht so drin.
 */
import { PDFDocument } from 'pdf-lib';
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { runden } from '../../../../server/src/zahlen.js';
import { dat } from '../format.js';
import { betragText, C, kuerzen, LEFT, RIGHT } from '../pdf/layout.js';
import { logoWeiss, paperless, plAktiv, type Db, type Verein } from '../verein.js';

export interface AufstellungBuchung {
  internenr: string; text: string; betrag: number;
  /** Zwischenaufstellung des Zettels, '' = keine */
  gruppe: string;
  positionen: { gkonto: string; betrag: number }[];
}
export interface AufstellungZeile { text: string; konto: string; betrag: number }
export interface Aufstellung { einnahmen: AufstellungZeile[]; ausgaben: AufstellungZeile[]; summeEinnahmen: number; summeAusgaben: number }

const anlass = (text: string) => text.replace(/^Auslagen\s+/i, '').trim() || text;

/**
 * Gebuchte Zeilen zur Aufstellung ordnen: Einnahmen einzeln; Ausgaben eines Anlasses (Buchung mit mehreren Positionen) oder
 * einer Zwischenaufstellung je Gegenkonto in einer Zeile; Einzelanschaffungen mit ihrem Buchungstext.
 */
export function aufstellungBilden(buchungen: AufstellungBuchung[]): Aufstellung {
  const einnahmen: AufstellungZeile[] = [];
  const ausgaben: (AufstellungZeile & { schluessel: string | null })[] = [];
  const zettelJeGruppe = new Map<string, number>();
  for (const b of buchungen) if (b.gruppe && b.betrag < 0) zettelJeGruppe.set(b.gruppe, (zettelJeGruppe.get(b.gruppe) ?? 0) + 1);
  for (const b of buchungen) {
    const pos = b.positionen.length === 1 ? [{ gkonto: b.positionen[0].gkonto, betrag: b.betrag }] : b.positionen;
    if (b.betrag > 0) { for (const p of pos) einnahmen.push({ text: b.text, konto: p.gkonto, betrag: runden(p.betrag) }); continue; }
    const n = zettelJeGruppe.get(b.gruppe) ?? 0;
    const sammeln = !!b.gruppe || pos.length > 1;
    const text = b.gruppe ? `${b.gruppe}${n > 1 ? ` (${n} Zettel)` : ''}` : pos.length > 1 ? anlass(b.text) : b.text;
    for (const p of pos) {
      const schluessel = sammeln ? `${b.gruppe ? `g:${b.gruppe}` : `b:${b.internenr}`}|${p.gkonto}` : null;
      const da = schluessel ? ausgaben.find((a) => a.schluessel === schluessel) : null;
      if (da) da.betrag = runden(da.betrag - p.betrag);
      else ausgaben.push({ text, konto: p.gkonto, betrag: runden(-p.betrag), schluessel });
    }
  }
  const summe = (l: AufstellungZeile[]) => runden(l.reduce((s, z) => s + z.betrag, 0));
  return { einnahmen, ausgaben: ausgaben.map(({ text, konto, betrag }) => ({ text, konto, betrag })), summeEinnahmen: summe(einnahmen), summeAusgaben: summe(ausgaben) };
}

export interface AufstellungKopf { konto: string; kontoName: string; datum: string; benutzer: string; dok: number; nummern: string[]; kontoNamen: Map<string, string> }
const nummernText = (n: string[]) => (n.length > 1 ? `${Number(n[0])} bis ${Number(n[n.length - 1])}` : String(Number(n[0])));
export const aufstellungTitel = (k: Pick<AufstellungKopf, 'konto' | 'datum'>) => `Kassenaufstellung ${k.konto} ${dat(k.datum)}`;

/** Deckblatt im Vereinslayout (wie das Kassensturz-Protokoll); lange Aufstellungen laufen auf Folgeseiten weiter */
export async function aufstellungPdf(v: Verein, k: AufstellungKopf, a: Aufstellung): Promise<Buffer> {
  const p = new Pdf({ title: aufstellungTitel(k), author: v.name, creator: 'TCO Vereinsportal' });
  const grau = { size: 7, color: C.grau };
  const BETRAG = RIGHT, KONTO = LEFT + 84;
  let y = 0, seite = 0;
  const fuss = () => {
    p.rect(0, 282, 210, 15, { fill: C.fuss });
    p.rect(0, 281.2, 210, 1, { fill: C.orange });
    p.text(LEFT, 290.5, `${v.name} · ${aufstellungTitel(k)} · Buchung ${nummernText(k.nummern)}`, grau);
    p.text(RIGHT, 290.5, `Paperless-Dokument ${k.dok} · gebucht von ${k.benutzer}`, { ...grau, align: 'R' });
  };
  const neueSeite = () => {
    p.newPage(); seite++;
    if (seite === 1) {
      p.rect(0, 0, 210, 46, { fill: C.orange });
      p.text(LEFT, 31, 'KASSENAUFSTELLUNG', { size: 24, color: 'FFFFFF' });
      p.text(LEFT, 38.5, `Konto ${k.konto} ${k.kontoName}`.trim(), { size: 10, color: 'FFFFFF' });
      p.image(logoWeiss(v), 137, 5.6, 57, 34.7);
      const kopf: [string, string][] = [['BUCHUNGSDATUM', dat(k.datum)], ['GEBUCHT VON', k.benutzer], ['BUCHUNGEN (INTERN)', nummernText(k.nummern)], ['BELEG', `Paperless ${k.dok}`]];
      kopf.forEach(([l, w], i) => { p.text(LEFT + i * 44, 58, l, grau); p.text(LEFT + i * 44, 63, kuerzen(p, w, 9.5, 42), { size: 9.5, bold: true, color: C.ink }); });
      y = 78;
    } else {
      p.rect(0, 0, 210, 14, { fill: C.orange });
      p.text(LEFT, 9.5, `KASSENAUFSTELLUNG · Fortsetzung Seite ${seite}`, { size: 9, color: 'FFFFFF' });
      y = 26;
    }
    fuss();
  };
  const platz = (mm: number) => { if (y + mm > 272) neueSeite(); };
  const spalten = () => {
    p.text(LEFT, y, 'FÜR', grau); p.text(KONTO, y, 'GEGENKONTO', grau); p.text(BETRAG, y, 'BETRAG', { ...grau, align: 'R' });
    y += 2; p.line(LEFT, y, RIGHT, y, C.linie, 0.3); y += 4.8;
  };
  const block = (titel: string, zeilen: AufstellungZeile[], summenText: string, summe: number) => {
    platz(24);
    p.text(LEFT, y, titel, { size: 8, bold: true, color: C.orangeDk }); y += 6;
    spalten();
    if (!zeilen.length) { p.text(LEFT, y, 'keine', { size: 9, color: C.grau }); y += 4.8; }
    for (const z of zeilen) {
      if (y > 268) { neueSeite(); spalten(); }
      const name = k.kontoNamen.get(z.konto) ?? '';
      p.text(LEFT, y, kuerzen(p, z.text, 9, KONTO - LEFT - 4), { size: 9, color: C.ink });
      p.text(KONTO, y, kuerzen(p, `${z.konto} ${name}`.trim(), 9, 62), { size: 9, color: C.ink });
      p.text(BETRAG, y, betragText(z.betrag), { size: 9, color: C.ink, align: 'R' });
      y += 4.8;
    }
    platz(10);
    p.line(LEFT, y - 2, RIGHT, y - 2, C.linie, 0.3); y += 2.4;
    p.text(LEFT, y, summenText, { size: 9.5, bold: true, color: C.ink });
    p.text(BETRAG, y, betragText(summe), { size: 9.5, bold: true, color: C.ink, align: 'R' });
    y += 11;
  };
  neueSeite();
  block('EINNAHMEN', a.einnahmen, 'Summe Einnahmen', a.summeEinnahmen);
  block('AUSGABEN', a.ausgaben, 'Summe Ausgaben', a.summeAusgaben);
  platz(16);
  const saldo = runden(a.summeEinnahmen - a.summeAusgaben);
  p.rect(LEFT, y - 5, RIGHT - LEFT, 9, { fill: C.orangeSoft });
  p.text(LEFT + 2, y + 0.8, 'Veränderung der Kasse (Einnahmen abzüglich Ausgaben)', { size: 9.5, bold: true, color: C.ink });
  p.text(BETRAG - 2, y + 0.8, saldo === 0 ? `${betragText(0)} – Kasse unverändert` : `${saldo > 0 ? '+' : ''}${betragText(saldo)}`, { size: 9.5, bold: true, color: C.ink, align: 'R' });
  y += 12;
  platz(8);
  p.text(LEFT, y, 'Erstellt vom Vereinsportal aus den gebuchten Zeilen. Die Zettel folgen auf den nächsten Seiten.', { size: 7.5, color: C.grau });
  return p.render();
}

const MARKE = 'tco-zettel-aufstellung=';

/**
 * Deckblatt vor das Dokument setzen. Ein Deckblatt aus einem früheren Durchlauf (Kennzeichen in den PDF-Stichwörtern) wird ersetzt.
 * Ist das Original ein Foto, wird es als Seite hinter das Deckblatt gelegt.
 */
export async function deckblattVoranstellen(deckblatt: Buffer, original: Buffer, typ: string): Promise<Buffer> {
  const neu = await PDFDocument.load(deckblatt);
  const ziel = await PDFDocument.create();
  const blatt = await ziel.copyPages(neu, neu.getPageIndices());
  blatt.forEach((s) => ziel.addPage(s));
  if (original.subarray(0, 5).toString('latin1') === '%PDF-') {
    const alt = await PDFDocument.load(original, { ignoreEncryption: true });
    const schon = Number(new RegExp(`${MARKE}(\\d+)`).exec(alt.getKeywords() ?? '')?.[1] ?? 0);
    const rest = alt.getPageIndices().slice(Math.min(schon, alt.getPageCount()));
    (await ziel.copyPages(alt, rest)).forEach((s) => ziel.addPage(s));
  } else {
    const bild = /png/i.test(typ) ? await ziel.embedPng(original) : await ziel.embedJpg(original);
    // A4 hoch (595 × 842 pt), Bild eingepasst
    const f = Math.min(595 / bild.width, 842 / bild.height);
    const s = ziel.addPage([595, 842]);
    s.drawImage(bild, { x: (595 - bild.width * f) / 2, y: (842 - bild.height * f) / 2, width: bild.width * f, height: bild.height * f });
  }
  ziel.setKeywords([`${MARKE}${blatt.length}`]);
  ziel.setTitle(neu.getTitle() ?? 'Kassenaufstellung');
  ziel.setProducer('TCO Vereinsportal');
  return Buffer.from(await ziel.save());
}

export interface AufstellungEintrag { text: string; datum: string; betrag: number; gruppe: string; positionen: { gkonto: string; betrag: number }[]; internenr: string; belege: number[] }

/**
 * Nach dem Buchen: Aufstellung erzeugen und als neue Version an das erste Zettel-Dokument hängen. Gebucht ist bereits –
 * geht hier etwas schief, kommt eine Warnung zurück, kein Fehler.
 */
export async function zettelAufstellungAblegen(db: Db, v: Verein, d: { konto: string; benutzer: string; eintraege: AufstellungEintrag[] }): Promise<{ text: string; warnungen: string[] }> {
  const dok = d.eintraege.flatMap((e) => e.belege)[0];
  if (!d.eintraege.length || !dok) return { text: '', warnungen: [] };
  if (!plAktiv(v)) return { text: '', warnungen: ['Paperless ist nicht eingerichtet – die Kassenaufstellung wurde nicht abgelegt.'] };
  try {
    const eintraege = d.eintraege.filter((e) => e.belege.includes(dok));
    const konten = await db`select konto, coalesce(name, '') as name from tco.fikonten`;
    const kontoNamen = new Map(konten.map((r) => [String(r.konto), String(r.name)]));
    const kopf: AufstellungKopf = {
      konto: d.konto, kontoName: kontoNamen.get(d.konto) ?? '', benutzer: d.benutzer, dok, kontoNamen,
      datum: eintraege.map((e) => e.datum).sort().at(-1)!, nummern: eintraege.map((e) => e.internenr).sort((a, b) => Number(a) - Number(b)),
    };
    const blatt = await aufstellungPdf(v, kopf, aufstellungBilden(eintraege));
    const pl = paperless(v);
    const original = await pl.download(dok, true);
    const typ = original.contentType.split(';')[0].trim().toLowerCase();
    const istPdf = original.data.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!istPdf && !['image/jpeg', 'image/png'].includes(typ)) return { text: '', warnungen: [`Kassenaufstellung nicht angehängt: Dokument ${dok} ist weder PDF noch JPEG/PNG.`] };
    const pdf = await deckblattVoranstellen(blatt, original.data, typ);
    const datei = `${(original.filename || `Dokument_${dok}`).replace(/\.[A-Za-z0-9]{2,5}$/, '')}.pdf`;
    const task = await pl.uploadVersion(dok, pdf, datei, `Kassenaufstellung zu Buchung ${nummernText(kopf.nummern)}`.slice(0, 120));
    await pl.warteAufDokument(task, 15).catch(() => null);
    return { text: `Kassenaufstellung als Seite 1 an Dokument ${dok} angehängt (neue Version)`, warnungen: [] };
  } catch (e) {
    return { text: '', warnungen: [`Gebucht ist, aber die Kassenaufstellung konnte nicht an Dokument ${dok} angehängt werden: ${(e as Error).message}`] };
  }
}
