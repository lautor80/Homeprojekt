import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { logoWeiss, type Verein } from '../verein.js';
import { addTage, condense, dat } from '../format.js';
import type { Kontakt } from '../kommunikation.js';
import { alleFusszeilen, betragText, C, girocode, kuerzen, LEFT, umbruch } from '../pdf/layout.js';
import type { DruckPosition } from './daten.js';
import { ibanMaske, type RechnungLastschrift } from './lastschrift.js';

/** Rechnung online bezahlt (Online-Zahlung, vollständig): erscheint statt Zahlungsziel und GiroCode */
export interface RechnungBezahlt { datum: string; weg: string; referenz: string }
import { heute } from '../../../../server/src/datum.js';
import { zahlText } from '../../../../server/src/zahlen.js';
import { KEY_ABO, KEY_EINZEL } from './preis.js';

const HALLENMIETE_KEYS = [...KEY_ABO, ...KEY_EINZEL];

/**
 * Hallenrechnung als PDF (Port von ZCL_TCO_RECHNUNG_PDF, Layout „Modern, Logo weiß“):
 * orangefarbenes Kopfband mit Logo, Positionstabelle, Zahlkarte mit GiroCode.
 * „ZU ZAHLEN“ ist der volle Rechnungsbetrag (Anzahlungen stehen nicht auf der Rechnung).
 * Lastschrift (`ls`): Die Rechnung ist die Vorabankündigung – frühester Einzug, Mandatsreferenz, Gläubiger-ID und
 * maskierte IBAN statt Zahlungsziel und GiroCode.
 */
/**
 * Enthält die Rechnung Hallenmiete? Positionen aus einer Hallenbuchung (EP3) oder mit einem Hallenpreis-Produkt (Abo, Einzelbuchung
 * Winter/Sommer). Manuelle Positionen mit sonstigen Produkten (z. B. Geräteverkauf, Schlüssel, Winterhallenrunde) zählen nicht.
 */
export const hatHallenmiete = (pos: Pick<DruckPosition, 'bid' | 'prod_key'>[]) =>
  pos.some((p) => !!p.bid || HALLENMIETE_KEYS.includes(p.prod_key ?? ''));

/** Zeilen unter „RECHNUNG AN“: [Firma,] Name, Straße, PLZ Ort – leere Zeilen entfallen (höchstens 4) */
export function anschriftZeilen(kunde: Kontakt, nameMitAnrede: string): string[] {
  const firma = condense(kunde.firma ?? '');
  const person = firma ? condense(`${kunde.vorname} ${kunde.nachname}`) : nameMitAnrede;
  return [firma, person, condense(kunde.strasse), condense(`${kunde.plz} ${kunde.ort}`)].filter(Boolean);
}

export async function rechnungPdf(v: Verein, k: { rgnr_txt: string; angelegt_am: string | null; betrag: number }, kunde: Kontakt, pos: DruckPosition[],
  ls: RechnungLastschrift | null = null, bezahlt: RechnungBezahlt | null = null): Promise<Buffer> {
  // online bezahlt (Vorkasse, „Jetzt bezahlen“): Zahlungsdatum, Weg und Referenz statt Zahlungsziel/GiroCode bzw. Lastschrift
  // 0 € (Trainingskinder in den Ferien, durch Gutschein ausgeglichen): nichts zu zahlen – kein Zahlungsziel, kein Einzug, kein GiroCode
  const nichts = !bezahlt && Math.abs(k.betrag) < 0.005;
  if (bezahlt || nichts) ls = null;
  const p = new Pdf({ title: `Rechnung ${k.rgnr_txt}`, author: v.name, creator: 'TCO Vereinsportal' });
  p.newPage();
  const datum = k.angelegt_am ?? heute();
  const ziel = addTage(datum, v.zahlungsziel_tage);
  const zweck = `Rechnung ${k.rgnr_txt}`;
  const g = (kunde.geschlecht ?? '').toUpperCase();
  const anrede = ['M', '1'].includes(g) ? 'Herr' : ['W', 'F', '2'].includes(g) ? 'Frau' : '';
  const name = condense(`${anrede} ${kunde.vorname} ${kunde.nachname}`);

  // Kopfband mit weißem Logo
  p.rect(0, 0, 210, 46, { fill: C.orange });
  p.text(LEFT, 31, 'RECHNUNG', { size: 24, color: 'FFFFFF' });
  p.text(LEFT, 38.5, `Nr. ${k.rgnr_txt} · ${dat(datum)}`, { size: 10, color: 'FFFFFF' });
  p.image(logoWeiss(v), 137, 5.6, 57, 34.7);

  // Kopfdaten
  const grau = { size: 7, color: C.grau };
  const fett = { size: 9.5, bold: true, color: C.ink };
  p.text(LEFT, 58, 'RECHNUNG AN', grau);
  p.text(66, 58, bezahlt ? 'BEZAHLT AM' : ls ? 'EINZUG AB' : 'ZAHLUNGSZIEL', grau);
  p.text(104, 58, 'ANSPRECHPARTNER', grau);
  p.text(144, 58, 'STEUERNUMMER', grau);
  // Anschrift: mit Verein/Firma (Einmalkunde) eine Zeile mehr – Firma fett, darunter der Ansprechpartner ohne Anrede
  const zeilen = anschriftZeilen(kunde, name);
  zeilen.forEach((z, i) => p.text(LEFT, 63 + i * 4.5, kuerzen(p, z, i === 0 ? 9.5 : 9, 46), i === 0 ? fett : { size: 9, color: C.ink }));
  p.text(66, 63, nichts ? '–' : dat(bezahlt ? bezahlt.datum : ls ? ls.einzugAb : ziel), fett);
  p.text(66, 69.5, 'ZAHLUNGSART', grau);
  p.text(66, 74, bezahlt ? `${bezahlt.weg} (online)` : nichts ? 'nichts zu zahlen' : ls ? 'SEPA-Lastschrift' : 'Rechnung', fett);
  p.text(104, 63, v.ansprechpartner ?? '', fett);
  p.text(144, 63, v.steuernr ?? '', fett);

  // Positionen
  let top = 84;
  let y = tabellenkopf(p, top);
  const menge = (n: number) => zahlText(n);
  for (const ps of pos) {
    const teile = ps.teile ?? [];
    if (y + (teile.length + (ps.hinweis ? 1 : 0)) * 4.6 > 262) {
      p.rect(LEFT, top, 174, y - 4.4 - top, { stroke: C.rand, lw: 0.3, radius: 3 });
      p.newPage();
      top = 18;
      y = tabellenkopf(p, top);
    }
    const t = { size: 9, color: C.ink };
    p.text(23, y, String(ps.rgpos), t);
    if (ps.beschreibung.includes('\t')) {
      const [art, tag, datumT, uhr] = ps.beschreibung.split('\t');
      p.text(34, y, art, t);
      p.text(57, y, tag, t);
      p.text(76, y, datumT, t);
      p.text(95, y, uhr, t);
    } else p.text(34, y, kuerzen(p, ps.beschreibung, 9, 94), t);
    // über mehrere Preisklassen: kein Durchschnittspreis, sondern die Aufteilung als Unterzeilen
    if (!teile.length) p.text(146, y, betragText(ps.ep), { ...t, align: 'R' });
    p.text(164, y, menge(ps.anzahl), { ...t, align: 'R' });
    p.text(187, y, betragText(ps.betrag), { ...t, align: 'R' });
    for (const tl of teile) {
      y += 4.6;
      const u = { size: 8, color: C.grau };
      p.text(57, y, kuerzen(p, tl.text, 8, 36), u);
      p.text(95, y, `${tl.von} - ${tl.bis} Uhr`, u);
      p.text(146, y, betragText(tl.stundenpreis), { ...u, align: 'R' });
      p.text(164, y, menge(tl.stunden), { ...u, align: 'R' });
      p.text(187, y, betragText(tl.betrag), { ...u, align: 'R' });
    }
    if (ps.hinweis) {
      y += 4.6;
      p.text(34, y, kuerzen(p, ps.hinweis, 8, 150), { size: 8, color: C.grau });
    }
    p.line(22, y + 2.7, 188, y + 2.7, C.linie, 0.25);
    y += 7;
  }
  y += 1.5;
  p.text(23, y, 'Rechnungsbetrag', { size: 11, bold: true, color: C.ink });
  p.text(187, y, betragText(k.betrag), { size: 11, bold: true, color: C.ink, align: 'R' });
  const h = y + 5 - top;
  p.rect(LEFT, top, 174, h, { stroke: C.rand, lw: 0.3, radius: 3 });

  // Hinweistext links, Zahlkarte rechts
  y = top + h + 9;
  if (y + 66 > 278) {
    p.newPage();
    y = 18;
  }
  // Dank für die Hallenbuchung nur, wenn die Rechnung Hallenmiete enthält (nicht z. B. bei einem Geräteverkauf an einen Einmalkunden)
  const dank = hatHallenmiete(pos) ? ['Vielen Dank für deine Buchung in unserer Tennishalle.'] : [];
  const absaetze = bezahlt ? [
    ...dank,
    `Der Rechnungsbetrag wurde am ${dat(bezahlt.datum)} über ${bezahlt.weg} bezahlt (Referenz ${bezahlt.referenz}). Du musst nichts weiter tun.`,
  ] : nichts ? [
    ...dank,
    'Auf dieser Rechnung ist nichts zu zahlen. Sie dient nur deiner Information. Du musst nichts weiter tun.',
  ] : ls ? [
    ...dank,
    `Den Rechnungsbetrag ziehen wir frühestens am ${dat(ls.einzugAb)} per SEPA-Lastschrift von deinem Konto ${ibanMaske(ls.iban)} ein `
      + `(Mandatsreferenz ${ls.mandatsref}, Gläubiger-ID ${ls.glaeubigerId}). Du musst nichts weiter tun.`,
    'Bitte sorge für ausreichende Deckung des Kontos. Kosten einer Rücklastschrift werden der Rechnung hinzugefügt.',
  ] : [
    ...dank,
    `Wir bitten um Überweisung des Rechnungsbetrages bis zum ${dat(ziel)}. Am einfachsten geht es mit dem QR-Code rechts – einfach in der Banking-App scannen.`,
    'Bitte gib bei der Überweisung die Rechnungsnummer an.',
  ];
  let ty = y + 4;
  for (const a of absaetze) {
    for (const z of umbruch(p, a, 9, 80)) {
      p.text(LEFT, ty, z, { size: 9, color: C.grau });
      ty += 4.3;
    }
    ty += 1.8;
  }
  ty += 3;
  p.text(LEFT, ty, 'Mit freundlichen Grüßen', { size: 9, color: C.ink });
  p.text(LEFT, ty + 4.3, v.ansprechpartner ?? '', { size: 9, color: C.ink });

  p.rect(104, y, 88, 64, { fill: 'FFFFFF', radius: 3 });
  p.rect(104, y, 88, 13, { fill: C.orangeSoft, radius: 3 });
  p.rect(104, y + 7, 88, 6, { fill: C.orangeSoft });
  p.rect(104, y, 88, 64, { stroke: C.orange, lw: 0.45, radius: 3 });
  p.text(109, y + 8.6, bezahlt ? 'BEZAHLT' : ls ? 'WIRD EINGEZOGEN' : 'ZU ZAHLEN', { size: 8, bold: true, color: C.orangeDk });
  p.text(187, y + 9.3, betragText(k.betrag), { size: 15, bold: true, color: C.orangeDk, align: 'R' });
  if (bezahlt) {
    const zeilen: [string, string][] = [[dat(bezahlt.datum), 'Bezahlt am'], [`${bezahlt.weg} (online)`, 'Zahlungsweg'], [bezahlt.referenz, 'Referenz']];
    zeilen.forEach(([w, l], i) => {
      p.text(109, y + 21 + i * 8.2, w, { size: 9, bold: true, color: C.ink });
      p.text(109, y + 24.6 + i * 8.2, l, { size: 7.5, color: C.grau });
    });
    p.text(109, y + 52, 'BEZAHLT – du musst nichts weiter tun.', { size: 9, bold: true, color: C.orangeDk });
    alleFusszeilen(p, v);
    return p.render();
  }
  if (ls) {
    const zeilen: [string, string][] = [
      [kuerzen(p, ls.kontoinhaber, 9, 78), 'Kontoinhaber'], [ibanMaske(ls.iban), 'IBAN'], [dat(ls.einzugAb), 'Einzug frühestens am'],
      [ls.mandatsref, 'Mandatsreferenz'], [ls.glaeubigerId, 'Gläubiger-ID des Vereins'],
    ];
    zeilen.forEach(([w, l], i) => {
      p.text(109, y + 21 + i * 8.2, w, { size: 9, bold: true, color: C.ink });
      p.text(109, y + 24.6 + i * 8.2, l, { size: 7.5, color: C.grau });
    });
    alleFusszeilen(p, v);
    return p.render();
  }
  if (nichts) {
    p.text(109, y + 24, 'NICHTS ZU ZAHLEN', { size: 9, bold: true, color: C.orangeDk });
    p.text(109, y + 29, 'Du musst nichts überweisen.', { size: 9, color: C.ink });
    alleFusszeilen(p, v);
    return p.render();
  }
  if (k.betrag > 0) p.qr(girocode(v, k.betrag, zweck), 109, y + 18, 31);
  p.text(146, y + 22, kuerzen(p, v.name, 9, 44), { size: 9, bold: true, color: C.ink });
  p.text(146, y + 25.8, v.bank ?? '', { size: 7.5, color: C.grau });
  p.text(146, y + 32, (v.iban ?? '').replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim(), { size: 8, bold: true, color: C.ink });
  p.text(146, y + 35.8, 'IBAN', { size: 7.5, color: C.grau });
  p.text(146, y + 42, zweck, { size: 9, bold: true, color: C.ink });
  p.text(146, y + 45.8, 'Verwendungszweck', { size: 7.5, color: C.grau });
  p.text(109, y + 58.5, 'GiroCode – funktioniert mit allen gängigen Banking-Apps', { size: 7, color: C.grau });

  alleFusszeilen(p, v);
  return p.render();
}

function tabellenkopf(p: Pdf, y0: number): number {
  const y = y0 + 7;
  const g = { size: 7, color: C.grau };
  p.text(23, y, 'POS', g);
  p.text(34, y, 'BESCHREIBUNG', g);
  p.text(146, y, 'PREIS', { ...g, align: 'R' });
  p.text(164, y, 'ANZAHL', { ...g, align: 'R' });
  p.text(187, y, 'SUMME', { ...g, align: 'R' });
  p.line(22, y0 + 9.6, 188, y0 + 9.6, C.linie, 0.3);
  return y0 + 15.5;
}
